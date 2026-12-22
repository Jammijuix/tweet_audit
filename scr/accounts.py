"""Sign up, log in and profile. Passwords are hashed and login tokens are stored only as hashes."""
import hashlib
import hmac
import re
import secrets
import threading
import time
from collections import defaultdict
from datetime import timedelta

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError

from scr.config import settings
from scr.db import LoginSession, User, session, utcnow

COOKIE_NAME = "tweetaudit_session"
SESSION_DAYS = 30
MAX_FAILED_LOGINS = 10
FAILED_LOGIN_WINDOW_SECONDS = 15 * 60

router = APIRouter(prefix="/api")

_failed_logins: dict[str, list[float]] = defaultdict(list)
_failed_lock = threading.Lock()


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=5)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}${_scrypt(password, salt).hex()}"


def check_password(password: str, stored: str) -> bool:
    salt, _, expected = stored.partition("$")
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)).hex(), expected)


# Checked when an email is unknown, so timing does not reveal who has an account.
_DUMMY_HASH = hash_password(secrets.token_hex(8))


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Login(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        return value.strip().lower()


class Profile(BaseModel):
    about: str = Field(default="", max_length=200)

    @field_validator("about")
    @classmethod
    def one_line(cls, value: str) -> str:
        return " ".join(value.split())


class SignUp(Login, Profile):
    invite_code: str = Field(default="", max_length=100)


def user_payload(user: User) -> dict:
    limit = settings.user_tweet_limit
    unlimited = user.is_admin or limit <= 0
    return {
        "email": user.email,
        "about": user.about,
        "is_admin": user.is_admin,
        "tweets_left": None if unlimited else max(0, limit - user.tweets_used),
    }


def _start_session(user: User, response: Response) -> dict:
    token = secrets.token_urlsafe(32)
    with session() as db:
        db.execute(delete(LoginSession).where(LoginSession.expires_at < utcnow()))
        db.add(
            LoginSession(
                token_hash=_token_hash(token),
                user_id=user.id,
                expires_at=utcnow() + timedelta(days=SESSION_DAYS),
            )
        )
        db.commit()
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=SESSION_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=settings.is_production,
    )
    return user_payload(user)


def current_user(tweetaudit_session: str | None = Cookie(default=None)) -> User:
    if tweetaudit_session:
        with session() as db:
            user = db.scalar(
                select(User)
                .join(LoginSession, LoginSession.user_id == User.id)
                .where(
                    LoginSession.token_hash == _token_hash(tweetaudit_session),
                    LoginSession.expires_at > utcnow(),
                )
            )
            if user:
                stale = utcnow() - timedelta(minutes=5)
                db.execute(
                    update(User)
                    .where(User.id == user.id, User.last_seen_at < stale)
                    .values(last_seen_at=utcnow())
                    .execution_options(synchronize_session=False)
                )
                db.commit()
                return user
    raise HTTPException(status_code=401, detail="Please log in.")


def admin_user(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Only an admin can see this.")
    return user


@router.get("/auth/options")
def auth_options():
    return {"invite_required": bool(settings.invite_code)}


@router.post("/auth/signup")
def sign_up(form: SignUp, response: Response):
    if settings.invite_code and not hmac.compare_digest(
        form.invite_code.strip().encode(), settings.invite_code.encode()
    ):
        raise HTTPException(status_code=403, detail="That invite code is not right.")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", form.email):
        raise HTTPException(status_code=400, detail="Enter a valid email address.")
    if len(form.password) < 8:
        raise HTTPException(status_code=400, detail="Use a password with at least 8 characters.")
    user = User(email=form.email, password_hash=hash_password(form.password), about=form.about)
    with session() as db:
        db.add(user)
        try:
            db.commit()
        except IntegrityError:
            raise HTTPException(status_code=409, detail="That email already has an account. Log in instead.")
    return _start_session(user, response)


@router.post("/auth/login")
def log_in(form: Login, response: Response):
    now = time.monotonic()
    with _failed_lock:
        recent = [t for t in _failed_logins.pop(form.email, []) if now - t < FAILED_LOGIN_WINDOW_SECONDS]
        if recent:
            _failed_logins[form.email] = recent
    if len(recent) >= MAX_FAILED_LOGINS:
        raise HTTPException(status_code=429, detail="Too many wrong passwords. Try again in 15 minutes.")
    with session() as db:
        user = db.scalar(select(User).where(User.email == form.email))
    if not check_password(form.password, user.password_hash if user else _DUMMY_HASH) or not user:
        with _failed_lock:
            _failed_logins[form.email].append(now)
        raise HTTPException(status_code=401, detail="Wrong email or password.")
    with _failed_lock:
        _failed_logins.pop(form.email, None)
    return _start_session(user, response)


@router.post("/auth/logout")
def log_out(response: Response, tweetaudit_session: str | None = Cookie(default=None)):
    if tweetaudit_session:
        with session() as db:
            db.execute(delete(LoginSession).where(LoginSession.token_hash == _token_hash(tweetaudit_session)))
            db.commit()
    response.delete_cookie(COOKIE_NAME)
    return {"status": "ok"}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return user_payload(user)


@router.patch("/me")
def update_profile(form: Profile, user: User = Depends(current_user)):
    with session() as db:
        saved = db.get(User, user.id)
        saved.about = form.about
        db.commit()
    return user_payload(saved)
