"""Shrinks tweets before they are sent to an LLM, so fewer tokens are paid for."""
import re

_LINK = re.compile(r"https?://t\.co/\S+")
MAX_TWEET_CHARS = 4_000  # caps the cost of very long posts
_LEADING_MENTIONS = re.compile(r"^(?:@\w+\s*)+")


def compact_text(text: str, context: str = "") -> str:
    """Drop shortened links, extra whitespace and reply handles that carry no meaning.

    Returns "" when nothing is left to judge (only links or handles).
    """
    cleaned = " ".join(_LINK.sub(" ", text).split())[:MAX_TWEET_CHARS]
    body = _LEADING_MENTIONS.sub("", cleaned)
    if not body or context == "friend":
        return body
    mentions = cleaned[: len(cleaned) - len(body)].split()
    # Keep who is being addressed: it can matter for strangers and public figures.
    return f"{mentions[0]} {body}" if mentions else body


def prompt_line(number: int, text: str, context: str = "") -> str:
    """Short numbers replace 19-digit tweet IDs, which cost several tokens each way."""
    tag = f" [{context}]" if context else ""
    return f"{number}{tag}| {compact_text(text, context)}"
