"""Turns a short voice note into text. The recording is passed on once and never saved."""
import logging

import requests

from scr.config import settings

logger = logging.getLogger(__name__)

MAX_AUDIO_BYTES = 10 * 1024 * 1024  # a two-minute voice note is far smaller
# What browsers record: WebM on Chrome and Android, MP4 on iPhones, Ogg on Firefox.
EXTENSIONS = {"audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav"}


class VoiceError(Exception):
    """The transcription service could not be used."""


def _service() -> tuple[str, str, str] | None:
    """Return (address, key, model). Groq comes first because it has a free allowance."""
    if settings.groq_api_key:
        return "https://api.groq.com/openai/v1", settings.groq_api_key, "whisper-large-v3-turbo"
    if settings.openai_api_key:
        return "https://api.openai.com/v1", settings.openai_api_key, "gpt-4o-mini-transcribe"
    return None


def is_available() -> bool:
    return _service() is not None


def transcribe(audio: bytes, content_type: str) -> str:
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
            data={"model": model, "response_format": "json"},
            timeout=60,
        )
    except requests.RequestException as exc:
        raise VoiceError(f"Could not reach the transcription service: {type(exc).__name__}") from exc
    if not reply.ok:
        raise VoiceError(f"Transcription failed ({reply.status_code}): {reply.text[:200]}")
    return str(reply.json().get("text") or "").strip()
