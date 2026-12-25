"""Turns a short voice note into text. The recording is passed on once and never saved."""
import logging

import requests

from scr import usage
from scr.config import settings
from scr.pricing import VOICE_PRICES

logger = logging.getLogger(__name__)

MAX_SECONDS = 130  # the browser stops recording after two minutes
MAX_AUDIO_BYTES = 10 * 1024 * 1024  # a two-minute voice note is far smaller
# What browsers record: WebM on Chrome and Android, MP4 on iPhones, Ogg on Firefox.
EXTENSIONS = {"audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav"}

LIVE_MODEL = "gpt-live-transcribe"
HINT = (
    "Someone describes which of their old tweets to find and which to keep. They may have any accent, "
    "mix languages, or speak a dialect such as Nigerian Pidgin."
)


class VoiceError(Exception):
    """The transcription service could not be used."""


def _service() -> tuple[str, str, str] | None:
    """Return (address, key, model). OpenAI comes first because it understands accents better."""
    if settings.openai_api_key:
        return "https://api.openai.com/v1", settings.openai_api_key, "gpt-transcribe"
    if settings.groq_api_key:
        return "https://api.groq.com/openai/v1", settings.groq_api_key, "whisper-large-v3"
    return None


def is_available() -> bool:
    return _service() is not None


def live_pass() -> dict:
    """Return a short-lived pass that lets one browser stream speech to OpenAI and see the words as they come."""
    if not settings.openai_api_key:
        raise VoiceError("Live words need an OpenAI key.")
    try:
        reply = requests.post(
            "https://api.openai.com/v1/realtime/client_secrets",
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
            json={
                "expires_after": {"anchor": "created_at", "seconds": 60},  # time to connect, not to talk
                "session": {
                    "type": "transcription",
                    "audio": {
                        "input": {
                            "format": {"type": "audio/pcm", "rate": 24000},
                            "transcription": {"model": LIVE_MODEL, "prompt": HINT, "delay": "medium"},
                            "turn_detection": None,
                        }
                    },
                },
            },
            timeout=10,
        )
    except requests.RequestException as exc:
        raise VoiceError(f"Could not reach the live service: {type(exc).__name__}") from exc
    if not reply.ok:
        raise VoiceError(f"No live pass ({reply.status_code}): {reply.text[:200]}")
    return {"token": reply.json()["value"]}


def _record_cost(provider: str, model: str, seconds: float) -> None:
    minutes = max(0.0, min(seconds, MAX_SECONDS)) / 60  # false for NaN, so odd numbers count as 0
    usage.record("voice", provider, model, 0, 0, minutes * VOICE_PRICES[model])


def transcribe(audio: bytes, content_type: str, seconds: float = 0, live: bool = False) -> str:
    """Return the words spoken, in the language they were spoken in."""
    service = _service()
    if not service:
        raise VoiceError("No transcription key is set.")
    address, key, model = service
    try:
        reply = requests.post(
            f"{address}/audio/transcriptions",
            headers={"Authorization": f"Bearer {key}"},
            files={"file": (f"note.{EXTENSIONS[content_type]}", audio, content_type)},
            data={"model": model, "response_format": "json", "prompt": HINT},
            timeout=25,  # hosts give up on a request after 30 seconds
        )
    except requests.RequestException as exc:
        raise VoiceError(f"Could not reach the transcription service: {type(exc).__name__}") from exc
    if not reply.ok:
        raise VoiceError(f"Transcription failed ({reply.status_code}): {reply.text[:200]}")
    provider = "openai" if "openai.com" in address else "groq"
    if live and settings.openai_api_key:
        _record_cost("openai", LIVE_MODEL, seconds)
    _record_cost(provider, model, seconds)
    return str(reply.json().get("text") or "").strip()
