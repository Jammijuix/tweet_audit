"""Chooses which AI checks each batch, so a busy, broken or unpaid one does not stop a scan.

LLM_PROVIDER is the main AI and LLM_BACKUPS lists the others in order. Work goes to the first one that
can start soon. Every AI gets the same instructions, and people are never told which one did the work.
"""
import logging
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field

from scr.config import settings
from scr.evaluator import (
    ERROR_CATEGORIES,
    PROVIDER_DEFAULTS,
    complete_json as ask_for_json,
    evaluate_tweet_batch,
    is_provider_configured,
    normalize_provider,
    resolve_model,
    resolve_run_limits,
)
from scr.throttle import AuditCancelled, BatchControl, ProviderBusy, RateGate, RunControl

logger = logging.getLogger(__name__)

MAX_QUEUE_SECONDS = 5  # a longer wait for one AI sends the batch to the next
FIRST_REST_SECONDS = 30  # doubles with every failure in a row
LONGEST_REST_SECONDS = 600
MAX_BUSY_REPLIES = 4  # after this many, stay with one AI and wait
TOKENS_PER_PARALLEL_CALL = 30_000  # per minute, used to size a backup with its own limit


@dataclass(eq=False)
class Route:
    """One AI and how it is coping right now, shared by everyone's scans."""

    provider: str
    model: str
    most: int  # parallel requests
    gate: RateGate
    limit: int = field(init=False)  # shrinks when the AI is busy, then grows back
    active: int = 0
    failures: int = 0
    rest_until: float = 0.0
    problem: str = ""  # why it is resting, for the admin page

    def __post_init__(self):
        self.limit = self.most


_lock = threading.Lock()
_routes: list[Route] = []
_built_from: tuple | None = None


def _parse_backups(text: str) -> Iterator[tuple[str, str, int]]:
    """Read "anthropic, openrouter:qwen/qwen3.8-27b@500000" as (provider, model, tokens per minute)."""
    for entry in filter(None, (part.strip() for part in text.split(","))):
        name, _, limit = entry.partition("@")
        provider, _, model = name.partition(":")
        provider = normalize_provider(provider)
        if provider not in PROVIDER_DEFAULTS:
            logger.warning("LLM_BACKUPS: unknown provider '%s' was skipped.", provider)
        elif not is_provider_configured(provider):
            logger.warning("LLM_BACKUPS: %s has no API key, so it was skipped.", provider)
        elif limit and not limit.strip().isdigit():
            logger.warning("LLM_BACKUPS: '%s' was skipped. The part after @ must be a number.", entry)
        else:
            yield provider, model.strip(), int(limit or 0)


def routes() -> list[Route]:
    """Every AI that is ready to use, in order of preference."""
    global _routes, _built_from
    main = normalize_provider()
    wanted = (main, resolve_model(main), is_provider_configured(main), resolve_run_limits(main), settings.llm_backups)
    with _lock:
        if wanted != _built_from:
            found: dict[tuple[str, str], Route] = {}
            if is_provider_configured(main):
                most, _, per_minute = resolve_run_limits(main)
                found[main, resolve_model(main)] = Route(main, resolve_model(main), most, RateGate(per_minute))
            for provider, model, own_limit in _parse_backups(settings.llm_backups):
                model = resolve_model(provider, model)
                most, _, per_minute = resolve_run_limits(provider)
                if own_limit:
                    most, per_minute = max(1, min(own_limit // TOKENS_PER_PARALLEL_CALL, 60)), own_limit
                found.setdefault((provider, model), Route(provider, model, most, RateGate(per_minute)))
            _routes, _built_from = list(found.values()), wanted
        return _routes


def _is_resting(route: Route) -> bool:
    # After a failure, one request at a time checks whether the AI is back.
    return route.failures > 0 and (time.monotonic() < route.rest_until or route.active > 0)


@contextmanager
def _borrow(tried: set[Route], control: RunControl) -> Iterator[tuple[Route, bool]]:
    """Take a place with the best AI not tried yet. Also says whether another one could step in."""
    options = [r for r in routes() if r not in tried]
    while True:
        with _lock:
            ready = [r for r in options if not _is_resting(r)]
            # When every AI is resting, try the one due back first instead of giving up.
            usable = ready or [min(options, key=lambda r: r.rest_until)]
            free = [r for r in usable if r.active < r.limit]
            if free:
                soon = (r for r in free if r.gate.delay() <= MAX_QUEUE_SECONDS)
                route = next(soon, None) or min(free, key=lambda r: r.gate.delay())
                route.active += 1
                break
        control.wait(0.1)
    try:
        yield route, any(r is not route for r in ready)
    finally:
        with _lock:
            route.active -= 1


def _worked(route: Route) -> None:
    with _lock:
        route.failures = 0
        route.problem = ""
        route.limit = min(route.limit + 1, route.most)


def _was_busy(route: Route) -> None:
    with _lock:
        route.limit = max(1, route.limit // 2)
    logger.warning("%s is busy, so the next AI is helping.", route.model)


def wake(provider: str) -> None:
    """Use an AI again at once, because credit was just added."""
    with _lock:
        for route in _routes:
            if route.provider == provider:
                route.failures, route.rest_until, route.problem = 0, 0.0, ""


def _problem(reason: str) -> str:
    text = reason.lower()
    if any(sign in text for sign in ("insufficient_quota", "spend_limit", "(402)", "credit balance", "more credits")):
        return "Out of credit"
    if "(401)" in text or "(403)" in text:
        return "Key refused"
    return "Not answering"


def _failed(route: Route, reason: str) -> None:
    with _lock:
        if time.monotonic() >= route.rest_until:  # calls that fail together count once
            rest = min(FIRST_REST_SECONDS * 2 ** min(route.failures, 10), LONGEST_REST_SECONDS)
            route.failures += 1
            route.problem = _problem(reason)
            route.rest_until = time.monotonic() + rest
    logger.error("%s failed: %s", route.model, reason)


def check_batch(tweets, persona: str, control: RunControl, about: str = "", custom=None) -> dict:
    """Check a batch, handing whatever one AI could not do to the next."""
    results: dict = {}
    left = list(tweets)
    tried: set[Route] = set()
    busy_replies = 0
    while left and len(tried) < len(routes()):
        with _borrow(tried, control) as (route, has_backup):
            quick = has_backup and busy_replies < MAX_BUSY_REPLIES
            try:
                found = evaluate_tweet_batch(
                    left, persona, provider=route.provider, model=route.model,
                    control=BatchControl(control, route.gate, quick), about=about, custom=custom,
                )
            except ProviderBusy:
                _was_busy(route)
                busy_replies += 1
                continue
        results |= found
        failed = [t for t in left if found[str(t.id)].category in ERROR_CATEGORIES]
        if len(failed) == len(left) and found[str(left[0].id)].category != "validation_error":
            _failed(route, found[str(left[0].id)].reason)
        else:
            _worked(route)
        left = failed
        tried.add(route)
    return results


def complete_json(system_instruction: str, prompt: str, control: RunControl) -> str:
    """Ask for one JSON reply, moving to the next AI if one cannot answer."""
    tried: set[Route] = set()
    busy_replies = 0
    while True:
        with _borrow(tried, control) as (route, has_backup):
            quick = has_backup and busy_replies < MAX_BUSY_REPLIES
            try:
                reply = ask_for_json(
                    system_instruction, prompt, BatchControl(control, route.gate, quick), route.provider, route.model
                )
                _worked(route)
                return reply
            except ProviderBusy:
                _was_busy(route)
                busy_replies += 1
                continue
            except AuditCancelled:
                raise
            except Exception as exc:
                _failed(route, str(exc)[:300])
                tried.add(route)
                if len(tried) >= len(routes()):
                    raise
