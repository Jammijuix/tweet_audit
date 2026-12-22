import asyncio
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from scr.config import settings
from scr.parser import parse_archive_bytes
from scr.evaluator import (
    ERROR_CATEGORIES,
    PROVIDER_DEFAULTS,
    evaluate_tweet,
    evaluate_tweet_batch,
    is_provider_configured,
    normalize_provider,
    resolve_model,
    resolve_run_limits,
)
from scr.models import BatchAuditRequest
from scr.persona import AUDIT_PERSONAS
from scr.throttle import RunControl

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="TweetAudit App")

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

@app.get("/")
async def root():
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


@app.get("/api/providers")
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
                    "reason": res.reason,
                    "tweet_url": f"https://x.com/{username}/status/{tweet.id}",
                }
            )
    return flagged


def _batch_event(tweets, results_by_id, username: str) -> dict:
    failed = {tid: r for tid, r in results_by_id.items() if r.category in ERROR_CATEGORIES}
    event = {
        "type": "batch",
        "audited_ids": [str(t.id) for t in tweets if str(t.id) not in failed],
        "failed_count": len(failed),
        "flagged_tweets": _flagged_payload(tweets, results_by_id, username),
    }
    if failed:
        event["error"] = next(iter(failed.values())).reason
    return event


@app.post("/api/audit/stream")
async def audit_tweets_stream(payload: BatchAuditRequest):
    """Audit many tweets in parallel, streaming one JSON line per finished batch.

    Lines are {"type": "batch"}, then one final {"type": "done"} or {"type": "fatal"}.
    Failed tweets are counted but never listed as audited, so the client can retry them.
    """
    if payload.persona not in AUDIT_PERSONAS:
        raise HTTPException(status_code=400, detail=f"Unknown audit persona '{payload.persona}'.")
    if len(payload.tweets) > MAX_STREAM_TWEETS:
        raise HTTPException(
            status_code=400,
            detail=f"{len(payload.tweets)} tweets exceeds the maximum of {MAX_STREAM_TWEETS} per request.",
        )
    provider = normalize_provider()
    if not is_provider_configured(provider):
        raise HTTPException(
            status_code=400,
            detail=f"LLM provider '{provider}' is not configured. Add its API key to .env.",
        )

    username = payload.username.lstrip("@").strip() or "i/web"
    concurrency, batch_size, tokens_per_minute = resolve_run_limits(provider)
    tweets = payload.tweets
    batches = iter([tweets[i : i + batch_size] for i in range(0, len(tweets), batch_size)])

    async def events():
        loop = asyncio.get_running_loop()
        control = RunControl(tokens_per_minute)
        # asyncio.to_thread shares a small pool, which would cap how many calls run at once.
        pool = ThreadPoolExecutor(max_workers=concurrency, thread_name_prefix="audit")
        running: dict[asyncio.Future, list] = {}
        allowed = min(INITIAL_CONCURRENCY, concurrency)
        failures_in_a_row = 0

        def start_batches():
            while len(running) < allowed and (batch := next(batches, None)) is not None:
                future = loop.run_in_executor(
                    pool,
                    lambda b=batch: evaluate_tweet_batch(b, payload.persona, control=control),
                )
                running[future] = batch

        try:
            start_batches()
            while running:
                done, _ = await asyncio.wait(running, return_when=asyncio.FIRST_COMPLETED)
                for future in done:
                    batch = running.pop(future)
                    try:
                        event = _batch_event(batch, future.result(), username)
                    except Exception as exc:
                        logger.error(f"Audit batch failed: {exc}")
                        event = {
                            "type": "batch",
                            "audited_ids": [],
                            "failed_count": len(batch),
                            "flagged_tweets": [],
                            "error": str(exc),
                        }
                    yield json.dumps(event) + "\n"

                    if event["audited_ids"]:
                        failures_in_a_row = 0
                        allowed = min(allowed + 1, concurrency)  # ramp up gradually
                    else:
                        failures_in_a_row += 1
                    if failures_in_a_row >= MAX_CONSECUTIVE_FAILURES:
                        yield json.dumps({"type": "fatal", "error": event["error"]}) + "\n"
                        return
                start_batches()
            yield json.dumps({"type": "done"}) + "\n"
        finally:
            # Also runs when the browser disconnects, so no further calls are paid for.
            control.cancelled.set()
            pool.shutdown(wait=False, cancel_futures=True)

    return StreamingResponse(events(), media_type="application/x-ndjson")


@app.post("/api/audit/batch")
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


@app.post("/api/audit")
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

if __name__ == "__main__":
    pass