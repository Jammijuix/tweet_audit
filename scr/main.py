import asyncio
import logging
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from scr.config import settings
from scr.parser import parse_archive_bytes
from scr.evaluator import (
    PROVIDER_DEFAULTS,
    evaluate_tweet,
    evaluate_tweet_batch,
    is_provider_configured,
    normalize_provider,
    resolve_model,
)
from scr.models import BatchAuditRequest
from scr.persona import AUDIT_PERSONAS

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
        error_categories = {"api_error", "validation_error", "unexpected_error", "max_retries_exceeded"}
        if results_by_id and all((r.category in error_categories) for r in results_by_id.values()):
            first_error = next(iter(results_by_id.values()))
            raise HTTPException(
                status_code=502,
                detail=f"LLM audit failed ({first_error.category}): {first_error.reason}",
            )

        flagged_tweets = []
        for tweet in payload.tweets:
            res = results_by_id.get(str(tweet.id))
            if res and res.flagged:
                flagged_tweets.append(
                    {
                        "id": str(tweet.id),
                        "text": tweet.full_text,
                        "created_at": tweet.created_at,
                        "category": res.category,
                        "confidence": res.confidence,
                        "reason": res.reason,
                        "tweet_url": f"https://x.com/{clean_username}/status/{tweet.id}",
                    }
                )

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