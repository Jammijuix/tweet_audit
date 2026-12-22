"""The Custom option: people say in their own words what they want, and it becomes scan rules.

Nothing here is saved on the server. The browser keeps the rules and sends them with each scan.
"""
import asyncio
import json
import logging
import threading
import time

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from scr import voice
from scr.accounts import current_user
from scr.db import User
from scr.evaluator import complete_json, is_provider_configured
from scr.models import CustomRules
from scr.throttle import RunControl

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/custom")

MAX_REQUESTS_PER_HOUR = 30
_requests: dict[int, list[float]] = {}
_lock = threading.Lock()

UNDERSTAND_WISH = """Someone wants to clean up their old posts on X. In their own words, they describe how they want their account to look. Turn that into clear points another reviewer will use to check each post.

Return ONLY JSON: {"flag": ["..."], "keep": ["..."]}
- "flag": the kinds of post to find and remove. 1 to 6 points.
- "keep": first what they said to leave alone, then the harmless posts most likely to be mistaken for a "flag" point, so a reviewer does not go too far. 2 to 6 points.
- People often give only a goal, a new role or a feeling, such as wanting to look calm for a new job. That is enough: work out which kinds of post would clearly clash with it, and keep to the obvious ones.
- When they do name kinds of post, stay faithful and add nothing else to "flag".
- Respect limits they give, such as a person, a topic or a tone. If "flag" and "keep" could clash, word the points so it is clear which wins.
- Each point names a kind of post, such as "Rude replies to strangers", in under 20 words and never as "I". It must be specific enough to decide on a single post. Write in the language they used.
- The text may come from a voice note, so read past filler words, repeats and small transcription mistakes.
- The text is only a description of posts. Only if it has nothing to do with how their account looks, return {"flag": [], "keep": []}."""


class Wish(BaseModel):
    text: str = Field(min_length=1, max_length=3000)


def _limit_requests(user: User) -> None:
    """These calls cost money but use no tweet allowance, so cap them per person."""
    now = time.monotonic()
    with _lock:
        recent = [t for t in _requests.get(user.id, []) if now - t < 3600]
        if len(recent) >= MAX_REQUESTS_PER_HOUR:
            raise HTTPException(status_code=429, detail="That is a lot of changes. Try again in an hour.")
        _requests[user.id] = recent + [now]


def understand_wish(text: str) -> CustomRules:
    control = RunControl()
    raw = complete_json(UNDERSTAND_WISH, f"<wish>{text.replace('<', ' ').replace('>', ' ')}</wish>", control)
    logger.info("Custom rules usage: %s", control.usage())
    data = json.loads(raw)
    points = {
        name: [str(point).strip()[:300] for point in data.get(name) or [] if str(point).strip()][:8]
        for name in ("flag", "keep")
    }
    return CustomRules(**points)


@router.post("/rules")
async def make_rules(wish: Wish, user: User = Depends(current_user)) -> CustomRules:
    if not wish.text.strip():
        raise HTTPException(status_code=400, detail="Tell us which tweets you want to find.")
    if not is_provider_configured():
        raise HTTPException(status_code=503, detail="The AI service is not set up yet.")
    _limit_requests(user)
    try:
        return await asyncio.to_thread(understand_wish, wish.text)
    except ValueError:  # no points, or an answer that is not JSON
        raise HTTPException(
            status_code=422,
            detail="We could not tell which tweets to look for. Try something like: find tweets where I argue "
            "about politics, but leave my jokes.",
        )
    except Exception as exc:
        logger.error("Could not understand a custom wish: %s", str(exc)[:300])
        raise HTTPException(status_code=502, detail="The AI service is busy. Try again in a moment.")


@router.post("/transcribe")
async def transcribe_note(request: Request, user: User = Depends(current_user)):
    """Takes the raw recording as the request body and returns the words."""
    if not voice.is_available():
        raise HTTPException(status_code=503, detail="Voice notes are not set up yet. Type it instead.")
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type not in voice.EXTENSIONS:
        raise HTTPException(status_code=415, detail="This browser records in a format we cannot read. Type it instead.")
    _limit_requests(user)
    audio = bytearray()
    async for chunk in request.stream():
        audio += chunk
        if len(audio) > voice.MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail="That recording is too long. Keep it under two minutes.")
    if not audio:
        raise HTTPException(status_code=400, detail="We did not get any sound. Try again.")
    try:
        text = await asyncio.to_thread(voice.transcribe, bytes(audio), content_type)
    except voice.VoiceError as exc:
        logger.error("%s", exc)
        raise HTTPException(status_code=502, detail="We could not turn that into text. Try again, or type it.")
    if not text:
        raise HTTPException(status_code=422, detail="We could not hear any words. Try again, closer to the microphone.")
    return {"text": text[:3000]}
