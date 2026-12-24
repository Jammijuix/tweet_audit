"""Scan history, allowances and the admin overview. Only totals are saved, never tweets."""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update

from scr import gateway, usage
from scr.accounts import admin_user, current_user
from scr.config import settings
from scr.db import Scan, User, iso, session, utcnow
from scr.evaluator import PROVIDER_DEFAULTS
from scr.persona import PERSONA_LABELS

router = APIRouter(prefix="/api")
COMPANY = {"openai": "OpenAI", "anthropic": "Claude", "openrouter": "OpenRouter", "grok": "Grok"}


class NewScan(BaseModel):
    persona: str = Field(max_length=40)
    planned: int = Field(ge=0, le=5_000_000)
    range_start: str = Field(default="", max_length=10)
    range_end: str = Field(default="", max_length=10)


def create_scan(user: User, form: NewScan) -> Scan:
    scan = Scan(user_id=user.id, about=user.about, **form.model_dump())
    with session() as db:
        db.add(scan)
        db.commit()
    return scan


def find_scan(user: User, scan_id: int) -> Scan:
    with session() as db:
        scan = db.get(Scan, scan_id)
    if not scan or scan.user_id != user.id:
        raise HTTPException(status_code=404, detail="That scan was not found.")
    return scan


def reserve_tweets(user: User, count: int) -> None:
    """Take tweets from the user's allowance in one step, so parallel requests cannot overspend it."""
    query = update(User).where(User.id == user.id).values(tweets_used=User.tweets_used + count)
    if settings.user_tweet_limit > 0 and not user.is_admin:
        query = query.where(User.tweets_used + count <= settings.user_tweet_limit)
    with session() as db:
        allowed = db.execute(query.execution_options(synchronize_session=False)).rowcount
        db.commit()
    if not allowed:
        left = max(0, settings.user_tweet_limit - user.tweets_used)
        raise HTTPException(
            status_code=403,
            detail=f"You have {left:,} tweets left in your test allowance. Choose a smaller number of tweets.",
        )


def _add_to_scan(db, scan: Scan, amounts: dict[str, float], **values) -> None:
    db.execute(
        update(Scan)
        .where(Scan.id == scan.id)
        .values({name: getattr(Scan, name) + amount for name, amount in amounts.items()} | values)
        .execution_options(synchronize_session=False)
    )


def record_results(scan: Scan, reserved: int, counts: dict[str, int]) -> None:
    """Add one request's results to its scan and give back allowance that was not used."""
    with session() as db:
        _add_to_scan(db, scan, counts)
        db.execute(
            update(User)
            .where(User.id == scan.user_id)
            .values(tweets_used=User.tweets_used - (reserved - counts["audited"]))
            .execution_options(synchronize_session=False)
        )
        db.commit()


def record_usage(scan: Scan, model: str, usage: dict) -> None:
    with session() as db:
        _add_to_scan(db, scan, {**usage, "cost_usd": usage["cost_usd"] or 0}, model=model)
        db.commit()


def _scan_payload(scan: Scan) -> dict:
    return {
        "id": scan.id,
        "persona": scan.persona,
        "persona_label": PERSONA_LABELS.get(scan.persona, scan.persona),
        "about": scan.about,
        "range_start": scan.range_start,
        "range_end": scan.range_end,
        "planned": scan.planned,
        "audited": scan.audited,
        "flagged": scan.flagged,
        "delete_first": scan.delete_first,
        "created_at": iso(scan.created_at),
    }


@router.post("/scans")
def start_scan(form: NewScan, user: User = Depends(current_user)):
    if form.persona not in PERSONA_LABELS:
        raise HTTPException(status_code=400, detail=f"Unknown audit persona '{form.persona}'.")
    return _scan_payload(create_scan(user, form))


@router.get("/scans")
def list_scans(user: User = Depends(current_user)):
    with session() as db:
        scans = db.scalars(
            select(Scan)
            .where(Scan.user_id == user.id, Scan.deleted_at.is_(None))
            .order_by(Scan.id.desc())
            .limit(50)
        ).all()
    return {"scans": [_scan_payload(s) for s in scans]}


def _delete_scans(user: User, *conditions) -> dict:
    """Hide scans from the user's history and wipe their details, keeping only the usage totals."""
    with session() as db:
        ids = db.scalars(
            update(Scan)
            .where(Scan.user_id == user.id, Scan.deleted_at.is_(None), *conditions)
            .values(deleted_at=utcnow(), about="", range_start="", range_end="")
            .returning(Scan.id)
            .execution_options(synchronize_session=False)
        ).all()
        db.commit()
    return {"deleted": sorted(ids)}


@router.delete("/scans/{scan_id}")
def delete_scan(scan_id: int, user: User = Depends(current_user)):
    result = _delete_scans(user, Scan.id == scan_id)
    if not result["deleted"]:
        raise HTTPException(status_code=404, detail="That scan was not found.")
    return result


@router.delete("/scans")
def delete_all_scans(user: User = Depends(current_user)):
    return _delete_scans(user)


_TOTALS = {
    "tweets": Scan.audited,
    "flagged": Scan.flagged,
    "failed": Scan.failed,
    "api_calls": Scan.api_calls,
    "input_tokens": Scan.input_tokens,
    "output_tokens": Scan.output_tokens,
    "cost_usd": Scan.cost_usd,
}


def _sums() -> list:
    return [func.coalesce(func.sum(column), 0).label(name) for name, column in _TOTALS.items()]


class Credit(BaseModel):
    provider: str
    amount_usd: float | None = Field(ge=0, le=1_000_000, allow_inf_nan=False)


@router.put("/admin/credit")
def set_credit(form: Credit, _: User = Depends(admin_user)):
    """Save the balance shown on an AI company's billing page. Null removes it."""
    if form.provider not in PROVIDER_DEFAULTS:
        raise HTTPException(status_code=400, detail="Unknown AI.")
    usage.set_credit(form.provider, form.amount_usd)
    if form.amount_usd:
        gateway.wake(form.provider)
    return {"ais": _ai_overview()}


def _ai_overview() -> list[dict]:
    """The AIs in the order they are used, then any others that have cost something."""
    spending = usage.by_provider()
    routes = gateway.routes()
    names = list(dict.fromkeys([r.provider for r in routes] + sorted(spending)))
    nothing = {
        "models": [], "calls": 0, "input_tokens": 0, "output_tokens": 0, "cost_usd": 0, "unpriced_calls": 0,
        "week_cost_usd": 0, "kinds": {}, "credit_left_usd": None, "credit_set_at": None, "days_left": None,
        "credit_level": "unknown",
    }
    ais = []
    for name in names:
        own = [r for r in routes if r.provider == name]
        details = spending.get(name, nothing)
        ais.append(
            {
                **details,
                "provider": name,
                "label": COMPANY.get(name, name.title()),
                "models": list(dict.fromkeys([r.model for r in own] + details["models"])),
                "in_use": bool(own),
                "problem": next((r.problem for r in own if r.problem), ""),
                "credit_set_at": iso(details["credit_set_at"]),
            }
        )
    return ais


@router.get("/admin/overview")
def admin_overview(_: User = Depends(admin_user)):
    usage.save()
    now = utcnow()
    day = func.date(Scan.created_at)
    with session() as db:
        totals = db.execute(select(func.count(Scan.id).label("scans"), *_sums())).one()
        users = db.scalar(select(func.count(User.id)))
        new_users = db.scalar(select(func.count(User.id)).where(User.created_at > now - timedelta(days=7)))
        active = db.scalar(select(func.count(User.id)).where(User.last_seen_at > now - timedelta(days=7)))
        days = db.execute(
            select(day.label("day"), func.count(Scan.id).label("scans"), *_sums())
            .where(Scan.created_at > now - timedelta(days=30))
            .group_by(day)
            .order_by(day)
        ).all()
        people = db.execute(
            select(
                User.email, User.about, User.is_admin, User.created_at, User.last_seen_at,
                func.count(Scan.id).label("scans"), *_sums(),
            )
            .outerjoin(Scan, Scan.user_id == User.id)
            .group_by(User.id)
            .order_by(User.last_seen_at.desc())
            .limit(200)
        ).all()
        recent = db.execute(
            select(Scan, User.email).join(User, User.id == Scan.user_id).order_by(Scan.id.desc()).limit(30)
        ).all()
    ais = _ai_overview()
    # Scans are only part of the bill, so the totals come from every AI call.
    spent = {
        "api_calls": sum(ai["calls"] for ai in ais),
        **{name: sum(ai[name] for ai in ais) for name in ("input_tokens", "output_tokens", "cost_usd", "week_cost_usd")},
        "scan_cost_usd": totals.cost_usd,
    }
    return {
        "totals": {"users": users, "new_users": new_users, "active_users": active, **totals._mapping, **spent},
        "ais": ais,
        "days": [{**row._mapping, "day": str(row.day)} for row in days],
        "users": [
            {**row._mapping, "created_at": iso(row.created_at), "last_seen_at": iso(row.last_seen_at)}
            for row in people
        ],
        "recent": [
            {
                **_scan_payload(scan),
                "email": email,
                "model": scan.model,
                "api_calls": scan.api_calls,
                "tokens": scan.input_tokens + scan.output_tokens,
                "cost_usd": scan.cost_usd,
            }
            for scan, email in recent
        ],
    }
