import asyncio
import json
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from scr import accounts, activity, custom, db, gateway, usage as ai_usage
from scr.accounts import admin_user, current_user
from scr.config import settings
from scr.parser import parse_archive_bytes
from scr.evaluator import (
    ERROR_CATEGORIES,
    MAX_CONCURRENCY,
    PROVIDER_DEFAULTS,
    evaluate_tweet,
    evaluate_tweet_batch,
    is_provider_configured,
    normalize_provider,
    resolve_model,
    resolve_run_limits,
)
from scr.models import BatchAuditRequest
from scr.persona import AUDIT_PERSONAS, CUSTOM
from scr.throttle import RunControl, SharedLimits
from scr.tweet_text import compact_text
from scr.web_address import OneAddress

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# The built website, served by this same app when hosted so login cookies work on every phone.
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend" / "out"
SERVE_FRONTEND = settings.is_production and FRONTEND_DIR.is_dir()
SHUTDOWN_SECONDS = 10  # on top of the 15 in the Dockerfile, and under the 30 hosts allow
_open_scans: set[int] = set()  # scans whose results and costs are not saved yet


@asynccontextmanager
async def lifespan(_: FastAPI):
    await asyncio.to_thread(db.connect)
    yield
    # The host is restarting us: let scans that were cut off save their results first.
    give_up = time.monotonic() + SHUTDOWN_SECONDS
    while _open_scans and time.monotonic() < give_up:
        await asyncio.sleep(0.1)
    await asyncio.to_thread(ai_usage.save)


# The automatic /docs pages describe the whole backend, so they stay off when hosted.
app = FastAPI(
    title="TweetAudit App", lifespan=lifespan, openapi_url=None if settings.is_production else "/openapi.json"
)
app.include_router(accounts.router)
app.include_router(activity.router)
app.include_router(custom.router)
shared_limits = SharedLimits()

#allowed Next.js to communicate with backend

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)

app.add_middleware(OneAddress)

@app.get("/")
async def root():
    if SERVE_FRONTEND:
        return FileResponse(FRONTEND_DIR / "index.html")
    default_provider = normalize_provider()
    configured_providers = [
        key for key in PROVIDER_DEFAULTS if is_provider_configured(key)
    ]
    return {
        "status": "online",
        "message": "TweetAudit API is ready",
        "default_provider": default_provider,
        "default_model": resolve_model(default_provider),
        "configured_providers": configured_providers,
        "gemini_configured": is_provider_configured("gemini"),
    }


@app.get("/api/health")
async def health():
    return {"status": "online"}


@app.get("/api/providers", dependencies=[Depends(admin_user)])
async def list_providers():
    return {
        "default_provider": normalize_provider(),
        "providers": [
            {
                "id": key,
                "label": str(meta["label"]),
                "default_model": resolve_model(key),
                "requires_key": bool(meta["requires_key"]),
                "configured": is_provider_configured(key),
            }
            for key, meta in PROVIDER_DEFAULTS.items()
        ],
    }


@app.get("/api/personas")
async def list_personas():
    return {
        "personas": [
            {"id": key, "label": info["label"]}
            for key, info in AUDIT_PERSONAS.items()
        ]
    }


MAX_BATCH_SIZE = 50
MAX_STREAM_TWEETS = 25_000
MAX_CONSECUTIVE_FAILURES = 3
INITIAL_CONCURRENCY = 8
HEARTBEAT_SECONDS = 15  # hosts cut connections that stay silent for 30 seconds


def _flagged_payload(tweets, results_by_id, username: str) -> list[dict]:
    flagged = []
    for tweet in tweets:
        res = results_by_id.get(str(tweet.id))
        if res and res.flagged:
            flagged.append(
                {
                    "id": str(tweet.id),
                    "text": tweet.full_text,
                    "created_at": tweet.created_at,
                    "category": res.category,
                    "confidence": res.confidence,
                    "priority": res.priority,
                    "reason": res.reason,
                    "tweet_url": f"https://x.com/{username}/status/{tweet.id}",
                }
            )
    return flagged


def _batch_event(batch, results_by_id, groups, username: str) -> dict:
    """Build one stream line, copying each result to every tweet with the same text."""
    audited_ids, flagged, failed_count, error = [], [], 0, None
    for tweet in batch:
        same_text = groups[str(tweet.id)]
        result = results_by_id[str(tweet.id)]
        if result.category in ERROR_CATEGORIES:
            failed_count += len(same_text)
            error = result.reason
            continue
        audited_ids += [str(t.id) for t in same_text]
        flagged += _flagged_payload(same_text, {str(t.id): result for t in same_text}, username)
    event = {
        "type": "batch",
        "audited_ids": audited_ids,
        "failed_count": failed_count,
        "flagged_tweets": flagged,
    }
    if error:
        event["error"] = error
    return event


def _group_same_text(tweets) -> tuple[list[str], dict[str, list]]:
    """Return (IDs with nothing to judge, {first tweet's ID: all tweets with that text})."""
    nothing_to_judge = []
    by_text: dict[tuple[str, str], list] = {}
    for tweet in tweets:
        text = compact_text(tweet.full_text, tweet.context)
        if text:
            by_text.setdefault((tweet.context, text), []).append(tweet)
        else:
            nothing_to_judge.append(str(tweet.id))
    return nothing_to_judge, {str(group[0].id): group for group in by_text.values()}


@app.post("/api/audit/stream")
async def audit_tweets_stream(payload: BatchAuditRequest, user: db.User = Depends(current_user)):
    """Audit many tweets in parallel, streaming one JSON line per finished batch.

    Lines are {"type": "batch"}, then one final {"type": "done"} or {"type": "fatal"}.
    Failed tweets are counted but never listed as audited, so the client can retry them.
    """
    if payload.persona == CUSTOM:
        if not payload.custom:
            raise HTTPException(status_code=400, detail="Tell us which tweets you want to find first.")
    elif payload.persona not in AUDIT_PERSONAS:
        raise HTTPException(status_code=400, detail=f"Unknown audit persona '{payload.persona}'.")
    if len(payload.tweets) > MAX_STREAM_TWEETS:
        raise HTTPException(
            status_code=400,
            detail=f"{len(payload.tweets)} tweets exceeds the maximum of {MAX_STREAM_TWEETS} per request.",
        )
    ais = gateway.routes()
    if not ais:
        raise HTTPException(
            status_code=400,
            detail=f"LLM provider '{normalize_provider()}' is not configured. Add its API key to .env.",
        )

    if payload.scan_id is None:
        new_scan = activity.NewScan(persona=payload.persona, planned=len(payload.tweets))
        scan = await asyncio.to_thread(activity.create_scan, user, new_scan)
    else:
        scan = await asyncio.to_thread(activity.find_scan, user, payload.scan_id)
    reserved = len(payload.tweets)
    await asyncio.to_thread(activity.reserve_tweets, user, reserved)

    username = payload.username.lstrip("@").strip() or "i/web"
    concurrency, batch_size, _ = resolve_run_limits(ais[0].provider)
    # One scan never runs wider than its first AI allows. Backups add room when several scans run together.
    shared_concurrency = min(MAX_CONCURRENCY, sum(ai.most for ai in ais))
    nothing_to_judge, groups = _group_same_text(payload.tweets)
    unique = [group[0] for group in groups.values()]
    batches = iter([unique[i : i + batch_size] for i in range(0, len(unique), batch_size)])

    async def events():
        loop = asyncio.get_running_loop()
        control = RunControl()
        shared_limits.join()
        counts = {"audited": 0, "flagged": 0, "delete_first": 0, "failed": 0}
        finished = False
        # asyncio.to_thread shares a small pool, which would cap how many calls run at once.
        pool = ThreadPoolExecutor(max_workers=concurrency, thread_name_prefix="audit")
        running: dict[asyncio.Future, list] = {}
        allowed = min(INITIAL_CONCURRENCY, concurrency)
        failures_in_a_row = 0
        slowdowns_seen = 0

        def finish_run():
            """Save the results at once, then the usage when calls already paid for have ended."""
            try:
                activity.record_results(scan, reserved, counts)
            except Exception:
                logger.exception("Could not save the results of scan %s", scan.id)
            pool.shutdown(wait=True, cancel_futures=True)
            shared_limits.leave()
            usage = control.usage()
            models = " + ".join(control.models) or ais[0].model
            logger.info("Audit usage: model=%s %s", models, usage)
            try:
                activity.record_usage(scan, models[:100], usage)
            except Exception:
                logger.exception("Could not save the usage of scan %s", scan.id)
            ai_usage.save()
            _open_scans.discard(id(control))

        def start_batches():
            limit = min(allowed, shared_limits.fair_share(shared_concurrency))
            while len(running) < limit and (batch := next(batches, None)) is not None:
                future = loop.run_in_executor(
                    pool,
                    lambda b=batch: gateway.check_batch(b, payload.persona, control, user.about, payload.custom),
                )
                running[future] = batch

        _open_scans.add(id(control))
        try:
            if nothing_to_judge:
                counts["audited"] += len(nothing_to_judge)
                yield json.dumps(
                    {"type": "batch", "audited_ids": nothing_to_judge, "failed_count": 0, "flagged_tweets": []}
                ) + "\n"
            start_batches()
            while running:
                done, _ = await asyncio.wait(
                    running, timeout=HEARTBEAT_SECONDS, return_when=asyncio.FIRST_COMPLETED
                )
                if not done:
                    yield "\n"  # the browser skips blank lines
                for future in done:
                    batch = running.pop(future)
                    try:
                        event = _batch_event(batch, future.result(), groups, username)
                    except Exception as exc:
                        logger.error(f"Audit batch failed: {exc}")
                        event = {
                            "type": "batch",
                            "audited_ids": [],
                            "failed_count": sum(len(groups[str(t.id)]) for t in batch),
                            "flagged_tweets": [],
                            "error": str(exc),
                        }
                    counts["audited"] += len(event["audited_ids"])
                    counts["failed"] += event["failed_count"]
                    counts["flagged"] += len(event["flagged_tweets"])
                    counts["delete_first"] += sum(t["priority"] == "high" for t in event["flagged_tweets"])
                    if "error" in event and not user.is_admin:
                        event["error"] = "The AI service is busy or unavailable. Try again in a few minutes."
                    yield json.dumps(event) + "\n"

                    if event["audited_ids"]:
                        failures_in_a_row = 0
                        allowed = min(allowed + 1, concurrency)  # speed up gradually
                    else:
                        failures_in_a_row += 1
                    if failures_in_a_row >= MAX_CONSECUTIVE_FAILURES:
                        yield json.dumps({"type": "fatal", "error": event["error"]}) + "\n"
                        return
                if control.slowdowns > slowdowns_seen:
                    slowdowns_seen = control.slowdowns
                    allowed = max(1, len(running) // 2)  # the provider pushed back
                start_batches()
            finished = True
            await asyncio.to_thread(finish_run)
            yield json.dumps({"type": "done"}) + "\n"
        finally:
            # Also runs when the browser disconnects, so no further calls are paid for.
            control.cancelled.set()
            if not finished:
                threading.Thread(target=finish_run, daemon=True).start()

    return StreamingResponse(events(), media_type="application/x-ndjson")


@app.post("/api/audit/batch", dependencies=[Depends(admin_user)])
async def audit_tweets_batch(payload: BatchAuditRequest):
    """Stateless batch audit endpoint: processes up to 50 tweets in memory and returns ONLY flagged tweets."""
    if payload.persona not in AUDIT_PERSONAS:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown audit persona '{payload.persona}'.",
        )
    if len(payload.tweets) > MAX_BATCH_SIZE:
        raise HTTPException(
            status_code=400,
            detail=f"Batch size {len(payload.tweets)} exceeds maximum of {MAX_BATCH_SIZE} tweets.",
        )

    clean_username = payload.username.lstrip("@").strip() or "i/web"
    if not payload.tweets:
        return {
            "status": "success",
            "audited_count": 0,
            "flagged_count": 0,
            "flagged_tweets": [],
        }

    try:
        results_by_id = await asyncio.to_thread(
            evaluate_tweet_batch,
            payload.tweets,
            payload.persona,
        )
        if results_by_id and all((r.category in ERROR_CATEGORIES) for r in results_by_id.values()):
            first_error = next(iter(results_by_id.values()))
            raise HTTPException(
                status_code=502,
                detail=f"LLM audit failed ({first_error.category}): {first_error.reason}",
            )

        flagged_tweets = _flagged_payload(payload.tweets, results_by_id, clean_username)
        return {
            "status": "success",
            "audited_count": len(payload.tweets),
            "flagged_count": len(flagged_tweets),
            "flagged_tweets": flagged_tweets,
        }
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error during batch audit run: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"An error occurred during the batch audit process. {str(e)}",
        )


@app.post("/api/audit", dependencies=[Depends(admin_user)])
async def audit_tweets(
        file: UploadFile = File(...),
        persona: str = Form("corporate"),
        limit: int = Form(10),
        username: str = Form("i/web"),
):
    if not file.filename or not file.filename.endswith((".js", ".json")):
        raise HTTPException(
            status_code=400,
            detail="Invalid file format. Please upload your extracted tweets.js file.",
        )
    if persona not in AUDIT_PERSONAS:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown audit persona '{persona}'.",
        )
    clean_username = (username if isinstance(username, str) else "i/web").lstrip("@").strip() or "i/web"
    try:
        file_byte = await file.read()
        flagged_tweets = []
        audit_count = 0
        skipped_retweets = 0

        for tweet in parse_archive_bytes(file_byte):
            if tweet.is_retweet:
                skipped_retweets += 1
                continue
            if limit > 0 and audit_count >= limit:
                break
            result = evaluate_tweet(tweet, persona=persona)
            audit_count += 1

            if result.flagged:
                flagged_tweets.append(
                    {
                        "id": tweet.id,
                        "text": tweet.full_text,
                        "created_at": tweet.created_at.isoformat(),
                        "category": result.category,
                        "confidence": result.confidence,
                        "reason": result.reason,
                        "tweet_url": f"https://x.com/{clean_username}/status/{tweet.id}",
                    }
                )

        logger.info(
            f"Audit finished: {audit_count} scanned, {len(flagged_tweets)} flagged using '{persona}' persona."
        )
        return {
            "status": "success",
            "total_audited": audit_count,
            "total_scanned": audit_count,
            "skipped_retweets": skipped_retweets,
            "total_flagged": len(flagged_tweets),
            "flagged_tweets": flagged_tweets,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error during audit run: {e}")
        raise HTTPException(
            status_code=500,
            detail= f"An error occurred during the audit process. {str(e)}",
        )

if SERVE_FRONTEND:
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True))
