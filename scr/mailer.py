"""Sends email through Brevo's web API. Render's free plan blocks normal email (SMTP) ports."""
import logging

import requests

from scr.config import settings

logger = logging.getLogger(__name__)


def is_configured() -> bool:
    return bool(settings.brevo_api_key and settings.email_from)


def send_email(to: str, subject: str, text: str) -> None:
    """Send one plain-text email. Failures are logged without the content, which may hold a secret link."""
    try:
        reply = requests.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={"api-key": settings.brevo_api_key, "accept": "application/json"},
            json={
                "sender": {"name": "TweetAudit", "email": settings.email_from},
                "to": [{"email": to}],
                "subject": subject,
                "textContent": text,
            },
            timeout=20,
        )
    except requests.RequestException as exc:
        logger.error("Could not reach Brevo to send an email: %s", type(exc).__name__)
        return
    if not reply.ok:
        logger.error("Brevo refused an email (%s): %s", reply.status_code, reply.text[:200])
