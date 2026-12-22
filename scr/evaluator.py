import json
import logging
import re
import time
from typing import Sequence

import requests
from google import genai
from google.genai import types
from google.genai.errors import APIError
from pydantic import ValidationError

from scr.config import settings
from scr.models import (
    AuditResult,
    BatchAuditResponse,
    BatchTweetInput,
    Tweet,
)
from scr.persona import AUDIT_PERSONAS
from scr.throttle import AuditCancelled, RunControl


logger = logging.getLogger(__name__)

#System Prompt defing your audit standards
SYSTEM_INSTRUCTION = """ 
You are an objective content auditor evaluating past social media posts.
Assess whether the tweet aligns with a constructive, professional, and mature personal brand.

FLAG (flagged=True) if the tweet contains:
- Hostile arguments, insults, or harassment.
- Cynical, non-constructive rants or negative hot-takes.
- Inappropriate, overly defensive, or unprofessional language.
- Sensitive or obsolete personal disclosures.

PASS (flagged=False) if the tweet contains:
- Constructive technical, coding, or learning discussions.
- Friendly banter, polite humor, or casual positive interactions.
- Industry insights, milestones, and neutral updates.
- Polite inquiries or factual statements.

Return a structured JSON evaluation matching the requested schema.
""" 

# Lazy-initialized Gemini client so importing the module does not require an API key immediately.
_client: genai.Client | None = None

# Reused connections avoid a new TLS handshake for every batch.
_session = requests.Session()
_session.mount("https://", requests.adapters.HTTPAdapter(pool_connections=8, pool_maxsize=64))

ERROR_CATEGORIES = {"api_error", "validation_error", "unexpected_error", "max_retries_exceeded"}
MAX_OUTPUT_TOKENS = 2000
RETRYABLE_STATUS = {408, 500, 502, 503, 504, 529}

# Providers without speed settings send one 20-tweet request at a time.
PROVIDER_DEFAULTS: dict[str, dict[str, str | bool | int]] = {
    "gemini": {
        "label": "Google Gemini",
        "base_url": "",
        "default_model": "gemini-3.5-flash",
        "requires_key": True,
    },
    "groq": {
        "label": "Groq (Fast Free Tier)",
        "base_url": "https://api.groq.com/openai/v1",
        "default_model": "openai/gpt-oss-120b",
        "requires_key": True,
    },
    "grok": {
        "label": "xAI Grok",
        "base_url": "https://api.x.ai/v1",
        "default_model": "grok-3-mini",
        "requires_key": True,
    },
    "openrouter": {
        "label": "OpenRouter (Free & Paid Models)",
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "meta-llama/llama-3.3-70b-instruct",
        "requires_key": True,
    },
    "openai": {
        "label": "OpenAI",
        "base_url": "https://api.openai.com/v1",
        "default_model": "gpt-6-luna",
        "requires_key": True,
        # OpenAI's $5 tier allows Luna 2M tokens/min; stay a little under it.
        "concurrency": 40,
        "batch_size": 50,
        "tokens_per_minute": 1_800_000,
    },
    "ollama": {
        "label": "Ollama (Local & Free)",
        "base_url": "http://127.0.0.1:11434/v1",
        "default_model": "llama3.2",
        "requires_key": False,
    },
}


def normalize_provider(provider: str | None = None) -> str:
    raw = (provider or settings.llm_provider or "gemini").strip().lower()
    if raw == "xai":
        return "grok"
    return raw


def resolve_api_key(provider: str | None = None, explicit_key: str | None = None) -> str:
    if explicit_key and explicit_key.strip():
        return explicit_key.strip()
    prov = normalize_provider(provider)
    key_map = {
        "gemini": settings.gemini_api_key,
        "groq": settings.groq_api_key,
        "grok": settings.xai_api_key,
        "openrouter": settings.openrouter_api_key,
        "openai": settings.openai_api_key,
        "ollama": "",
    }
    return (key_map.get(prov) or settings.llm_api_key or "").strip()


def resolve_model(provider: str | None = None, explicit_model: str | None = None) -> str:
    if explicit_model and explicit_model.strip():
        return explicit_model.strip()
    prov = normalize_provider(provider)
    if prov == "gemini":
        return (settings.llm_model or settings.gemini_model or "gemini-3.5-flash").strip()
    meta = PROVIDER_DEFAULTS.get(prov)
    default_model = str(meta["default_model"]) if meta else ""
    return (settings.llm_model or default_model).strip()


def resolve_run_limits(provider: str | None = None) -> tuple[int, int, int]:
    """Return (parallel requests, tweets per request, tokens per minute) for a provider."""
    meta = PROVIDER_DEFAULTS.get(normalize_provider(provider), {})
    concurrency = settings.llm_concurrency or int(meta.get("concurrency", 1))
    batch_size = settings.llm_batch_size or int(meta.get("batch_size", 20))
    tokens_per_minute = settings.llm_tokens_per_minute or int(meta.get("tokens_per_minute", 0))
    return max(1, min(concurrency, 64)), max(1, min(batch_size, 100)), max(0, tokens_per_minute)


def is_provider_configured(provider: str | None = None) -> bool:
    prov = normalize_provider(provider)
    meta = PROVIDER_DEFAULTS.get(prov)
    if not meta:
        return False
    if not bool(meta["requires_key"]):
        return True
    return bool(resolve_api_key(prov))


def _strip_code_fences(text: str) -> str:
    cleaned = text.strip()
    match = re.match(r"^```(?:json)?\s*(.*?)\s*```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    return match.group(1).strip() if match else cleaned


def _repair_json_text(raw_text: str) -> str:
    """Best-effort cleanup for common LLM JSON glitches (prose wrapper, trailing commas, unquoted keys)."""
    text = _strip_code_fences(raw_text)
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        text = text[start : end + 1]
    # Remove trailing commas before } or ]
    text = re.sub(r",\s*([}\]])", r"\1", text)
    # Quote simple unquoted object keys after { or ,
    text = re.sub(r'([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:', r'\1"\2":', text)
    return text


def _parse_retry_wait_seconds(resp: requests.Response, attempt: int) -> float:
    retry_after = resp.headers.get("retry-after")
    if retry_after:
        try:
            return max(1.0, min(float(retry_after) + 0.5, 60.0))
        except ValueError:
            pass
    # Groq often includes "Please try again in 4.23s" inside the JSON error message.
    match = re.search(r"try again in\s+(\d+(?:\.\d+)?)s", resp.text or "", flags=re.IGNORECASE)
    if match:
        return max(1.0, min(float(match.group(1)) + 0.5, 60.0))
    return float(min(10 * (attempt + 1), 45))


class OutputTruncated(Exception):
    """The model hit its output limit, so the JSON is incomplete."""


def _generation_params(provider: str, model: str) -> dict[str, object]:
    """OpenAI reasoning models reject `max_tokens`, and `temperature` unless reasoning is off."""
    if provider == "openai" and re.match(r"(gpt-[5-9]|o\d)", model):
        effort = settings.llm_reasoning_effort or ("none" if model.startswith("gpt-6-luna") else "low")
        return {"max_completion_tokens": MAX_OUTPUT_TOKENS, "reasoning_effort": effort}
    return {"max_tokens": MAX_OUTPUT_TOKENS, "temperature": 0.1}


def _call_openai_compatible(
    provider: str,
    model: str,
    api_key: str,
    system_instruction: str,
    prompt: str,
    max_retries: int = 6,
    use_json_mode: bool = True,
    control: RunControl | None = None,
) -> str:
    meta = PROVIDER_DEFAULTS.get(provider)
    if not meta:
        raise ValueError(
            f"Unknown LLM provider '{provider}'. Valid options: {', '.join(PROVIDER_DEFAULTS)}"
        )
    if bool(meta["requires_key"]) and not api_key:
        raise ValueError(
            f"API key for '{provider}' is not configured. Add it to .env or enter one in the UI."
        )

    base_url = (settings.llm_base_url or str(meta["base_url"])).rstrip("/")
    endpoint = f"{base_url}/chat/completions"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    body: dict[str, object] = {
        "model": model,
        **_generation_params(provider, model),
        "messages": [
            {"role": "system", "content": system_instruction},
            {"role": "user", "content": prompt},
        ],
    }
    if use_json_mode:
        body["response_format"] = {"type": "json_object"}

    control = control or RunControl()
    estimated_tokens = (len(system_instruction) + len(prompt)) // 3 + 300

    for attempt in range(max_retries):
        can_retry = attempt < max_retries - 1
        control.before_request(estimated_tokens)
        try:
            resp = _session.post(endpoint, headers=headers, json=body, timeout=60)
        except (requests.ConnectionError, requests.Timeout) as exc:
            if not can_retry:
                raise
            logger.warning(f"{provider} connection problem, retrying: {exc}")
            control.wait(min(2 ** attempt, 20))
            continue

        if not resp.ok and can_retry:
            text = resp.text or ""
            # OpenAI also uses 429 for "out of credit", which waiting cannot fix.
            rate_limited = resp.status_code == 429 and "insufficient_quota" not in text
            credit_hold = resp.status_code == 402 and "in_flight_budget_exhausted" in text
            if rate_limited or credit_hold:
                wait_time = _parse_retry_wait_seconds(resp, attempt)
                logger.warning(
                    f"{provider} asked us to slow down ({resp.status_code}). Waiting {wait_time:.1f}s..."
                )
                control.rate_limited(wait_time)
                continue
            if resp.status_code in RETRYABLE_STATUS:
                logger.warning(f"{provider} server error ({resp.status_code}), retrying...")
                control.wait(min(2 ** attempt, 20))
                continue
        if not resp.ok:
            raise RuntimeError(f"{provider} API error ({resp.status_code}): {resp.text[:300]}")

        choice = resp.json()["choices"][0]
        if choice.get("finish_reason") == "length":
            raise OutputTruncated(f"{provider} response was cut off at {MAX_OUTPUT_TOKENS} tokens.")
        content = choice["message"]["content"]
        if not content:
            raise RuntimeError(f"Empty response from {provider} API.")
        return _strip_code_fences(content)

    raise RuntimeError(f"Failed calling {provider} API.")


def get_client(api_key: str | None = None) -> genai.Client:
    """Return a Gemini client using an explicit key or configured settings."""
    global _client
    resolved_key = (api_key or "").strip() or settings.gemini_api_key.strip()
    if not resolved_key:
        raise ValueError("GEMINI_API_KEY is not configured. Add it to .env or enter one in the UI.")
    if api_key and api_key.strip() and api_key.strip() != settings.gemini_api_key.strip():
        return genai.Client(api_key=resolved_key)
    if _client is None:
        _client = genai.Client(api_key=resolved_key)
    return _client


def select_personal_brand_category() -> str:
    """Prompt the users in the terminal to select a personality brand category for the audit."""
    persona_keys = list(AUDIT_PERSONAS.keys())

    print("\n -- Choose a Personal Brand Category for the Audit --")
    for index, key in enumerate(persona_keys, start=1):
        label = AUDIT_PERSONAS[key].get("label", key)
        print(f"{index}. {label} ({key})")
    while True:
        try:
            raw_choice = input(f"\nEnter choice (1-{len(persona_keys)}) [Default: 1]: ").strip()
        except (EOFError, OSError):
            selected = persona_keys[0]
            print(f"Non-interactive input detected. Using default persona: {AUDIT_PERSONAS[selected]['label']} ({selected})")
            return selected

        if not raw_choice:
            selected = persona_keys[0]
            print(f"Selected Personal Brand Category: {AUDIT_PERSONAS[selected]['label']} ({selected})")
            return selected
        try:
            choice = int(raw_choice)
        except ValueError:
            print(f"Invalid choice. Please enter a number between 1 and {len(persona_keys)}.")
            continue

        if 1 <= choice <= len(persona_keys):
            selected = persona_keys[choice - 1]
            print(f"Selected Personal Brand Category: {AUDIT_PERSONAS[selected]['label']} ({selected})")
            return selected
        print(f"Invalid choice. Please enter a number between 1 and {len(persona_keys)}.")



    

def _is_rate_limit_error(exc: APIError) -> bool:
    msg = str(exc)
    return "429" in msg or "RESOURCE_EXHAUSTED" in msg


def _fallback_result(category: str, exc: Exception) -> AuditResult:
    return AuditResult(
        flagged=False,
        confidence=0.0,
        category=category,
        reason=str(exc),
    )


def evaluate_tweet(
    tweet: Tweet,
    persona: str = "corporate",
    max_retries: int = 3,
    api_key: str | None = None,
) -> AuditResult:
    """Evaluates a single tweet against the selected persona using Gemini Structured Outputs."""
    if persona not in AUDIT_PERSONAS:
        raise ValueError(f"Unknown audit persona '{persona}'. Valid options: {', '.join(AUDIT_PERSONAS)}")
    selected = AUDIT_PERSONAS[persona]
    system_instruction = selected["system_instruction"]
    client = get_client(api_key)

    prompt = f'Tweet Content: \n"""{tweet.full_text}"""'
    for attempt in range(max_retries):
        try:
            response = client.models.generate_content(
                model=settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=AuditResult,
                    temperature=0.1,
                ),
            )
            if not response.text:
                raise ValueError("Empty response from Gemini API.")
            return AuditResult.model_validate_json(response.text)
        except APIError as e:
            if _is_rate_limit_error(e) and attempt < max_retries - 1:
                wait_time = 25 * (attempt + 1)
                logger.warning(f"Rate limit hit. Waiting for {wait_time} seconds before retrying...")
                time.sleep(wait_time)
                continue
            logger.error(f"Error occurred while evaluating tweet: {e}")
            return _fallback_result("api_error", e)
        except ValidationError as ve:
            logger.error(f"Validation error while parsing Gemini response: {ve}")
            return _fallback_result("validation_error", ve)
        except Exception as e:
            logger.error(f"Unexpected error while evaluating tweet: {e}")
            return _fallback_result("unexpected_error", e)

    return AuditResult(
        flagged=False,
        confidence=0.0,
        category="max_retries_exceeded",
        reason="Maximum retry attempts exceeded without a successful evaluation.",
    )


def evaluate_tweet_batch(
    tweets: Sequence[Tweet | BatchTweetInput],
    persona: str = "corporate",
    max_retries: int = 3,
    api_key: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    control: RunControl | None = None,
) -> dict[str, AuditResult]:
    """Evaluate a batch of tweets in one structured-output call using the selected provider."""
    if persona not in AUDIT_PERSONAS:
        raise ValueError(f"Unknown audit persona '{persona}'. Valid options: {', '.join(AUDIT_PERSONAS)}")
    if not tweets:
        return {}

    prov = normalize_provider(provider)
    if prov not in PROVIDER_DEFAULTS:
        raise ValueError(
            f"Unknown LLM provider '{prov}'. Valid options: {', '.join(PROVIDER_DEFAULTS)}"
        )

    selected = AUDIT_PERSONAS[persona]
    resolved_model = resolve_model(prov, model)
    resolved_key = resolve_api_key(prov, api_key)
    compact_lines = [
        f"{t.id} | {t.full_text.replace(chr(10), ' ').strip()}" for t in tweets
    ]
    prompt = "Tweets (format: id | text):\n" + "\n".join(compact_lines)

    def _map_response(raw_json: str) -> dict[str, AuditResult]:
        cleaned_text = raw_json
        try:
            raw_obj = json.loads(cleaned_text)
        except json.JSONDecodeError:
            cleaned_text = _repair_json_text(raw_json)
            try:
                raw_obj = json.loads(cleaned_text)
            except json.JSONDecodeError:
                raw_obj = None

        # Fast flagged-only shape: {"flagged": [{id, confidence, category, reason}]}
        if isinstance(raw_obj, dict) and "flagged" in raw_obj and isinstance(raw_obj["flagged"], list):
            mapped: dict[str, AuditResult] = {}
            for entry in raw_obj["flagged"]:
                if not isinstance(entry, dict) or entry.get("id") is None:
                    continue
                tid = str(entry["id"])
                mapped[tid] = AuditResult(
                    flagged=True,
                    confidence=float(entry.get("confidence", 0.9)),
                    category=entry.get("category"),
                    reason=str(entry.get("reason", "")),
                )
            for t in tweets:
                tid = str(t.id)
                if tid not in mapped:
                    mapped[tid] = AuditResult(
                        flagged=False,
                        confidence=1.0,
                        category=None,
                        reason="",
                    )
            return mapped

        # Backward-compatible full shape: {"items": [...]}
        try:
            parsed = BatchAuditResponse.model_validate_json(raw_json)
        except ValidationError:
            parsed = BatchAuditResponse.model_validate_json(_repair_json_text(raw_json))
        mapped = {
            str(item.id): AuditResult(
                flagged=item.flagged,
                confidence=item.confidence,
                category=item.category,
                reason=item.reason,
            )
            for item in parsed.items
        }
        for t in tweets:
            tid = str(t.id)
            if tid not in mapped:
                mapped[tid] = AuditResult(
                    flagged=False,
                    confidence=0.0,
                    category="missing_from_batch",
                    reason="Tweet omitted from batch response.",
                )
        return mapped

    if prov != "gemini":
        system_instruction = (
            f"{selected['system_instruction']}\n\n"
            "Evaluate EVERY tweet independently. To stay fast, return ONLY the FLAGGED tweets "
            "(omit clean tweets). Respond with valid JSON in this exact shape:\n"
            '{"flagged": [{"id": "<exact id>", "confidence": 0.9, '
            '"category": "<short_category>", "reason": "<brief reason>"}]}\n'
            'If NO tweets should be flagged, return {"flagged": []}.'
        )
        last_validation_err: ValidationError | None = None
        for parse_attempt in range(2):
            try:
                raw_text = _call_openai_compatible(
                    provider=prov,
                    model=resolved_model,
                    api_key=resolved_key,
                    system_instruction=system_instruction,
                    prompt=prompt,
                    max_retries=max(max_retries, 6),
                    use_json_mode=(parse_attempt == 0),
                    control=control,
                )
                return _map_response(raw_text)
            # ValidationError subclasses ValueError, so it must be caught first.
            except ValidationError as ve:
                last_validation_err = ve
                logger.warning(
                    f"Validation error parsing {prov} response (attempt {parse_attempt + 1}/2): {ve}"
                )
                if parse_attempt == 0:
                    continue
                fallback = _fallback_result("validation_error", ve)
                return {str(t.id): fallback for t in tweets}
            except (ValueError, AuditCancelled):
                raise
            except OutputTruncated as e:
                if len(tweets) == 1:
                    return {str(tweets[0].id): _fallback_result("api_error", e)}
                middle = len(tweets) // 2
                logger.warning(f"{e} Splitting the batch of {len(tweets)} in two.")
                halves: dict[str, AuditResult] = {}
                for part in (tweets[:middle], tweets[middle:]):
                    halves.update(
                        evaluate_tweet_batch(part, persona, max_retries, api_key, provider, model, control)
                    )
                return halves
            except Exception as e:
                logger.error(f"Error occurred while evaluating batch with {prov}: {e}")
                fallback = _fallback_result("api_error", e)
                return {str(t.id): fallback for t in tweets}
        fallback = _fallback_result("validation_error", last_validation_err or ValueError("Invalid batch JSON"))
        return {str(t.id): fallback for t in tweets}

    # Gemini path (google-genai SDK)
    client = get_client(api_key)
    system_instruction = (
        f"{selected['system_instruction']}\n\n"
        "You will receive a JSON array of tweets, each with an `id` and `text`. "
        "Evaluate EVERY tweet independently and return an item in `items` with its exact matching `id`."
    )

    for attempt in range(max_retries):
        try:
            response = client.models.generate_content(
                model=resolved_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=BatchAuditResponse,
                    temperature=0.1,
                ),
            )
            if not response.text:
                raise ValueError("Empty response from Gemini API.")
            return _map_response(response.text)
        except APIError as e:
            if _is_rate_limit_error(e) and attempt < max_retries - 1:
                wait_time = 25 * (attempt + 1)
                logger.warning(f"Rate limit hit on batch. Waiting for {wait_time}s before retry...")
                time.sleep(wait_time)
                continue
            logger.error(f"Error occurred while evaluating batch: {e}")
            fallback = _fallback_result("api_error", e)
            return {str(t.id): fallback for t in tweets}
        except ValidationError as ve:
            logger.error(f"Validation error while parsing batch Gemini response: {ve}")
            fallback = _fallback_result("validation_error", ve)
            return {str(t.id): fallback for t in tweets}
        except Exception as e:
            logger.error(f"Unexpected error while evaluating batch: {e}")
            fallback = _fallback_result("unexpected_error", e)
            return {str(t.id): fallback for t in tweets}

    timeout_res = AuditResult(
        flagged=False,
        confidence=0.0,
        category="max_retries_exceeded",
        reason="Maximum retry attempts exceeded without a successful batch evaluation.",
    )
    return {str(t.id): timeout_res for t in tweets}