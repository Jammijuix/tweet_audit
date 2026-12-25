"""Sign up and log in with Google. Off until GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set.

The steps follow https://developers.google.com/identity/protocols/oauth2/openid-connect
"""
import base64
import hmac
import json
import logging
import secrets
import time
from urllib.parse import urlencode

import requests
from fastapi import APIRouter, Cookie, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from scr.accounts import Profile, check_invite, invite_is_right, start_session
from scr.config import settings
from scr.db import LoginSession, PasswordReset, User, session

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
CALLBACK = "/api/auth/google/callback"
TRIP_COOKIE = "tweetaudit_google"
TRIP_SECONDS = 600

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth/google")


class GoogleStart(Profile):
    invite_code: str = ""
    signing_up: bool = False


class Refused(Exception):
    """Carries the word the website turns into a message for the visitor."""


def is_configured() -> bool:
    return bool(settings.google_client_id and settings.google_client_secret)


def _callback_url(request: Request) -> str:
    # Must be exactly what is listed in the Google console. Locally the API has its own port.
    return (settings.site_url if settings.is_production else str(request.base_url).rstrip("/")) + CALLBACK


@router.post("/start")
def start(form: GoogleStart, request: Request, response: Response):
    if not is_configured():
        raise HTTPException(status_code=503, detail="Google sign-in is not set up yet.")
    if form.signing_up:
        check_invite(form.invite_code)
    # Kept in this browser only, to prove the visitor who comes back is the one who left.
    trip = {
        "state": secrets.token_urlsafe(24),
        "nonce": secrets.token_urlsafe(24),
        "invite_code": form.invite_code[:100],
        "about": form.about,
    }
    response.set_cookie(
        TRIP_COOKIE,
        base64.urlsafe_b64encode(json.dumps(trip).encode()).decode(),
        max_age=TRIP_SECONDS,
        path=CALLBACK,
        httponly=True,
        samesite="lax",
        secure=settings.is_production,
    )
    return {
        "url": f"{AUTHORIZE_URL}?"
        + urlencode(
            {
                "client_id": settings.google_client_id,
                "redirect_uri": _callback_url(request),
                "response_type": "code",
                "scope": "openid email",
                "state": trip["state"],
                "nonce": trip["nonce"],
                "prompt": "select_account",
            }
        )
    }


def _fetch_identity(code: str, redirect_uri: str, nonce: str) -> dict:
    """Swap Google's one-time code for who the person is."""
    try:
        reply = requests.post(
            TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            },
            timeout=15,
        )
        if not reply.ok:
            logger.error("Google refused a sign-in (%s): %s", reply.status_code, reply.text[:200])
            raise Refused("failed")
        # The token comes straight from Google over HTTPS, so its signature needs no separate check.
        body = reply.json()["id_token"].split(".")[1]
        identity = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        genuine = (
            identity["iss"] in ("https://accounts.google.com", "accounts.google.com")
            and identity["aud"] == settings.google_client_id
            and identity["exp"] > time.time()
            and hmac.compare_digest(identity["nonce"], nonce)
            and identity["sub"]
        )
    except (requests.RequestException, KeyError, IndexError, ValueError, TypeError) as exc:
        logger.error("Could not read Google's answer: %s", type(exc).__name__)
        raise Refused("failed") from exc
    if not genuine:
        raise Refused("failed")
    if str(identity.get("email_verified")).lower() != "true" or not identity.get("email"):
        raise Refused("email")
    return identity


def _find_or_create(identity: dict, trip: dict) -> User:
    email = identity["email"].strip().lower()
    with session() as db:
        user = db.scalar(select(User).where(User.google_id == identity["sub"]))
        if user:
            return user
        user = db.scalar(select(User).where(User.email == email))
        if user:
            # Google only vouches for addresses it runs itself.
            if user.google_id or not (email.endswith("@gmail.com") or identity.get("hd")):
                raise Refused("email")
            # We never checked who made this account, so whoever chose the old password is locked out.
            user.google_id = identity["sub"]
            user.password_hash = ""
            db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
            db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
        else:
            if not invite_is_right(trip["invite_code"]):
                raise Refused("invite")
            user = User(email=email, password_hash="", google_id=identity["sub"], about=trip["about"])
            db.add(user)
        try:
            db.commit()
        except IntegrityError as exc:  # two tabs at once
            raise Refused("failed") from exc
        return user


@router.get("/callback")
def callback(
    request: Request,
    code: str = "",
    state: str = "",
    error: str = "",
    tweetaudit_google: str | None = Cookie(default=None),
):
    try:
        try:
            trip = json.loads(base64.urlsafe_b64decode(tweetaudit_google or ""))
            same_visitor = bool(state) and hmac.compare_digest(trip["state"].encode(), state.encode())
            trip["about"] = Profile(about=trip["about"]).about
            trip["invite_code"] = str(trip["invite_code"])
        except (KeyError, ValueError, TypeError, AttributeError) as exc:
            raise Refused("failed") from exc
        if not same_visitor or not is_configured():
            raise Refused("failed")
        if error or not code:
            raise Refused("cancelled")
        user = _find_or_create(_fetch_identity(code, _callback_url(request), trip["nonce"]), trip)
        reply = RedirectResponse(settings.site_url + "/", status_code=303)
        start_session(user, reply)
    except Refused as refused:
        reply = RedirectResponse(f"{settings.site_url}/#google={refused}", status_code=303)
    reply.delete_cookie(TRIP_COOKIE, path=CALLBACK)
    return reply
