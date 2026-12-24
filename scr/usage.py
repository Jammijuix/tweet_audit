"""Adds up what every AI call costs, for the admin page. Holds totals only, never any text."""
import logging
import threading
import time
from datetime import timedelta

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from scr.db import AiCredit, AiUsage, session, utcnow

logger = logging.getLogger(__name__)

SAVE_EVERY_SECONDS = 10  # a restart loses at most this much
LOW_CREDIT_USD = 1.0
LOW_CREDIT_DAYS = 7

_AMOUNTS = ("calls", "input_tokens", "output_tokens", "cost_usd", "unpriced_calls")
_waiting: dict[tuple[str, str, str, str], list[float]] = {}
_lock = threading.Lock()
_save_lock = threading.Lock()
_saved_at = 0.0


def _today() -> str:
    return utcnow().date().isoformat()


def record(kind: str, provider: str, model: str, input_tokens: int, output_tokens: int, cost_usd: float | None) -> None:
    """Count one paid call. `kind` is scan, custom, voice or test."""
    amounts = (1, input_tokens, output_tokens, cost_usd or 0.0, int(cost_usd is None))
    with _lock:
        row = _waiting.setdefault((_today(), provider, model, kind), [0] * len(_AMOUNTS))
        for i, amount in enumerate(amounts):
            row[i] += amount
        due = time.monotonic() - _saved_at >= SAVE_EVERY_SECONDS
    if due:
        save()


def save() -> None:
    """Write the waiting totals. A database problem must never stop a scan, so they wait for the next try."""
    global _saved_at
    with _save_lock:
        with _lock:
            rows = dict(_waiting)
            _waiting.clear()
            _saved_at = time.monotonic()
        for key, amounts in rows.items():
            try:
                _add(key, amounts)
            except Exception:
                logger.exception("Could not save AI usage. Will try again.")
                with _lock:
                    row = _waiting.setdefault(key, [0] * len(_AMOUNTS))
                    for i, amount in enumerate(amounts):
                        row[i] += amount


def _add(key: tuple[str, str, str, str], amounts: list[float]) -> None:
    day, provider, model, kind = key
    names = {"day": day, "provider": provider, "model": model, "kind": kind}
    change = (
        update(AiUsage)
        .filter_by(**names)
        .values({name: getattr(AiUsage, name) + amount for name, amount in zip(_AMOUNTS, amounts)})
        .execution_options(synchronize_session=False)
    )
    with session() as db:
        if not db.execute(change).rowcount:
            try:
                with db.begin_nested():
                    db.add(AiUsage(**names, **dict(zip(_AMOUNTS, amounts))))
            except IntegrityError:  # another process made the row first
                db.execute(change)
        db.commit()


def _spent(db, provider: str) -> float:
    return db.scalar(select(func.coalesce(func.sum(AiUsage.cost_usd), 0)).where(AiUsage.provider == provider))


def set_credit(provider: str, amount: float | None) -> None:
    """Remember the balance shown on the AI's own billing page, and count down from it. None forgets it."""
    save()
    with session() as db:
        credit = db.get(AiCredit, provider)
        if amount is None:
            if credit:
                db.delete(credit)
        else:
            credit = credit or AiCredit(provider=provider)
            credit.amount_usd, credit.spent_before, credit.set_at = amount, _spent(db, provider), utcnow()
            db.add(credit)
        db.commit()


def by_provider() -> dict[str, dict]:
    """Totals, recent pace and credit left for each AI company."""
    week_ago = (utcnow() - timedelta(days=6)).date().isoformat()
    with session() as db:
        rows = db.scalars(select(AiUsage)).all()
        credits = {c.provider: c for c in db.scalars(select(AiCredit))}
    found: dict[str, dict] = {}
    for provider in {r.provider for r in rows} | set(credits):
        own = [r for r in rows if r.provider == provider]
        recent = [r for r in own if r.day >= week_ago]
        week_cost = sum(r.cost_usd for r in recent)
        # Someone who started two days ago should not look half as busy as they are.
        first = min((r.day for r in recent), default=_today())
        days = (utcnow().date() - type(utcnow().date()).fromisoformat(first)).days + 1
        per_day = week_cost / days
        credit = credits.get(provider)
        spent = sum(r.cost_usd for r in own)
        left = credit.amount_usd - (spent - credit.spent_before) if credit else None
        days_left = left / per_day if left is not None and left > 0 and per_day > 0 else None
        if left is None:
            level = "unknown"
        elif left <= 0:
            level = "empty"
        elif left < LOW_CREDIT_USD or (days_left is not None and days_left < LOW_CREDIT_DAYS):
            level = "low"
        else:
            level = "ok"
        found[provider] = {
            "models": sorted({r.model for r in own}),
            **{name: sum(getattr(r, name) for r in own) for name in _AMOUNTS},
            "week_cost_usd": week_cost,
            "kinds": {k: sum(r.cost_usd for r in own if r.kind == k) for k in sorted({r.kind for r in own})},
            "credit_left_usd": left,
            "credit_set_at": credit.set_at if credit else None,
            "days_left": days_left,
            "credit_level": level,
        }
    return found


def needs_credit() -> bool:
    """Whether any AI with a known balance is running low."""
    return any(ai["credit_level"] in ("low", "empty") for ai in by_provider().values())
