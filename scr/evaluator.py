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
    FlaggedOnlyResponse,
    Tweet,
    CustomRules,
)
from scr.persona import AUDIT_PERSONAS, CATEGORIES, CUSTOM, CUSTOM_OUTPUT_RULES, about_author, categories_for, custom_instruction
from scr.throttle import AuditCancelled, BatchControl, ProviderBusy, RunControl
from scr.tweet_text import compact_text, prompt_line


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

MAX_CONCURRENCY = 200

# Reused connections avoid a new TLS handshake for every batch.
_session = requests.Session()
_session.mount("https://", requests.adapters.HTTPAdapter(pool_connections=8, pool_maxsize=MAX_CONCURRENCY))

ERROR_CATEGORIES = {"api_error", "validation_error", "unexpected_error", "max_retries_exceeded"}
MAX_OUTPUT_TOKENS = 2000
MAX_RETRY_WAIT_SECONDS = 90
RETRYABLE_STATUS = {408, 500, 502, 503, 504, 529}

# `concurrency` is a ceiling: runs start lower, speed up while replies succeed, and back off
# when a provider says to slow down. `tokens_per_minute` 0 means only react to those replies.
PROVIDER_DEFAULTS: dict[str, dict[str, str | bool | int]] = {
    "gemini": {
        "label": "Google Gemini",
        "base_url": "",
        "default_model": "gemini-3.5-flash-lite",
        "requires_key": True,
        "concurrency": 16,
    },
    "groq": {
        "label": "Groq (Fast Free Tier)",
        "base_url": "https://api.groq.com/openai/v1",
        "default_model": "openai/gpt-oss-120b",
        "requires_key": True,
        # The free plan allows 8K tokens/min.
        "concurrency": 2,
        "tokens_per_minute": 7_500,
    },
    "grok": {
        "label": "xAI Grok",
        "base_url": "https://api.x.ai/v1",
        "default_model": "grok-4.20-0309-non-reasoning",
        "requires_key": True,
        "concurrency": 16,
    },
    "openrouter": {
        "label": "OpenRouter (Free & Paid Models)",
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "meta-llama/llama-3.3-70b-instruct",
        "requires_key": True,
        "concurrency": 16,
    },
    "openai": {
        "label": "OpenAI",
        "base_url": "https://api.openai.com/v1",
        "default_model": "gpt-6-luna",
        "requires_key": True,
        # OpenAI's $5 tier allows Luna 2M tokens/min; stay a little under it.
        "concurrency": 60,
        "tokens_per_minute": 1_800_000,
    },
    "anthropic": {
        "label": "Claude (Anthropic)",
        "base_url": "https://api.anthropic.com/v1",
        "default_model": "claude-haiku-5-5",
        "requires_key": True,
        # The Start tier allows Haiku 2M input tokens/min.
        "concurrency": 60,
        "tokens_per_minute": 1_800_000,
    },
    "ollama": {
        "label": "Ollama (Local & Free)",
        "base_url": "http://127.0.0.1:11434/v1",
        "default_model": "llama3.2",
        "requires_key": False,
        "concurrency": 1,
        "batch_size": 10,
    },
}


def normalize_provider(provider: str | None = None) -> str:
    raw = (provider or settings.llm_provider or "gemini").strip().lower()
    if raw == "xai":
        return "grok"
    if raw == "claude":
        return "anthropic"
    return raw


def _main_only(provider: str, value):
    """LLM_* overrides describe the main AI, so they must not leak into its backups."""
    return value if provider == normalize_provider() else type(value)()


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
        "anthropic": settings.anthropic_api_key,
        "ollama": "",
    }
    return (key_map.get(prov) or _main_only(prov, settings.llm_api_key)).strip()


def resolve_model(provider: str | None = None, explicit_model: str | None = None) -> str:
    if explicit_model and explicit_model.strip():
        return explicit_model.strip()
    prov = normalize_provider(provider)
    if prov == "gemini":
        return (_main_only(prov, settings.llm_model) or settings.gemini_model or "gemini-3.5-flash-lite").strip()
    meta = PROVIDER_DEFAULTS.get(prov)
    default_model = str(meta["default_model"]) if meta else ""
    return (_main_only(prov, settings.llm_model) or default_model).strip()


def resolve_run_limits(provider: str | None = None) -> tuple[int, int, int]:
    """Return (parallel requests, tweets per request, tokens per minute) for a provider."""
    prov = normalize_provider(provider)
    meta = PROVIDER_DEFAULTS.get(prov, {})
    concurrency = _main_only(prov, settings.llm_concurrency) or int(meta.get("concurrency", 1))
    batch_size = _main_only(prov, settings.llm_batch_size) or int(meta.get("batch_size", 50))
    tokens_per_minute = _main_only(prov, settings.llm_tokens_per_minute) or int(meta.get("tokens_per_minute", 0))
    return max(1, min(concurrency, MAX_CONCURRENCY)), max(1, min(batch_size, 100)), max(0, tokens_per_minute)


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


class BatchNeedsSplitting(Exception):
    """The reply was cut off or declined, so smaller batches are needed."""


def _generation_params(provider: str, model: str) -> dict[str, object]:
    """Pick the cheapest settings each model accepts for simple classification."""
    effort = _main_only(provider, settings.llm_reasoning_effort)
    base_model = model.split("/")[-1]
    is_openai_reasoning = re.match(r"(gpt-[5-9]|o\d)", base_model) is not None
    is_qwen = base_model.startswith("qwen")
    default_effort = "none" if is_qwen or base_model.startswith("gpt-6-luna") else "low"

    if provider == "openai" and is_openai_reasoning:
        params: dict[str, object] = {
            "max_completion_tokens": MAX_OUTPUT_TOKENS,
            "reasoning_effort": effort or default_effort,
        }
        if base_model.startswith("gpt-6"):
            # The default mode bills every prompt as a cache write (+25%), but tweets are sent once.
            params["prompt_cache_options"] = {"mode": "explicit"}
        return params

    params = {"max_tokens": MAX_OUTPUT_TOKENS, "temperature": 0.1}
    if provider == "groq" and is_qwen:
        params["reasoning_effort"] = effort or default_effort
    elif provider == "groq" and base_model.startswith("gpt-oss"):
        params["reasoning_effort"] = effort or "low"
        params["max_tokens"] = MAX_OUTPUT_TOKENS + 1000  # leaves room for reasoning
    elif provider == "openrouter":
        params["usage"] = {"include": True}
        if is_qwen or is_openai_reasoning or base_model.startswith("gpt-oss"):
            params["reasoning"] = {"effort": effort or default_effort}
    return params


def _endpoint_for(provider: str, api_key: str) -> str:
    """Return the provider's base URL after checking it can be called."""
    meta = PROVIDER_DEFAULTS.get(provider)
    if not meta:
        raise ValueError(
            f"Unknown LLM provider '{provider}'. Valid options: {', '.join(PROVIDER_DEFAULTS)}"
        )
    if bool(meta["requires_key"]) and not api_key:
        raise ValueError(
            f"API key for '{provider}' is not configured. Add it to .env or enter one in the UI."
        )
    return (_main_only(provider, settings.llm_base_url) or str(meta["base_url"])).rstrip("/")


def _post_with_retries(
    provider: str, endpoint: str, headers: dict, body: dict, chars: int, max_retries: int,
    control: RunControl | BatchControl,
) -> dict:
    if control.quick:
        max_retries = min(max_retries, 2)
    for attempt in range(max_retries):
        can_retry = attempt < max_retries - 1
        control.before_request(control.estimate_tokens(chars))
        try:
            resp = _session.post(endpoint, headers=headers, json=body, timeout=30 if control.quick else 60)
        except (requests.ConnectionError, requests.Timeout) as exc:
            if not can_retry:
                raise
            logger.warning(f"{provider} connection problem, retrying: {exc}")
            control.wait(min(2 ** attempt, 20))
            continue
        if resp.ok:
            return resp.json()

        text = resp.text or ""
        # Out-of-credit replies also use 429, but waiting cannot fix those.
        out_of_credit = "insufficient_quota" in text or "spend_limit_reached" in text
        # A daily limit can ask for many minutes: stop and show the reason instead of hanging.
        try:
            long_wait = float(resp.headers.get("retry-after") or 0) > MAX_RETRY_WAIT_SECONDS
        except ValueError:
            long_wait = False
        rate_limited = resp.status_code == 429 and not out_of_credit and not long_wait
        credit_hold = resp.status_code == 402 and "in_flight_budget_exhausted" in text
        if can_retry and (rate_limited or credit_hold):
            wait_time = _parse_retry_wait_seconds(resp, attempt)
            logger.warning(f"{provider} asked us to slow down ({resp.status_code}). Waiting {wait_time:.1f}s...")
            control.rate_limited(wait_time)
            continue
        if can_retry and resp.status_code in RETRYABLE_STATUS:
            logger.warning(f"{provider} server error ({resp.status_code}), retrying...")
            control.wait(min(2 ** attempt, 20))
            continue
        raise RuntimeError(f"{provider} API error ({resp.status_code}): {text[:300]}")

    raise RuntimeError(f"Failed calling {provider} API.")


def _call_anthropic(
    model: str,
    api_key: str,
    system_instruction: str,
    prompt: str,
    max_retries: int = 6,
    control: RunControl | BatchControl | None = None,
) -> str:
    control = control or RunControl()
    body: dict[str, object] = {
        "model": model,
        "max_tokens": MAX_OUTPUT_TOKENS,
        # Cached instructions cost 10% and do not count towards the rate limit.
        "system": [{"type": "text", "text": system_instruction, "cache_control": {"type": "ephemeral"}}],
        "messages": [{"role": "user", "content": prompt}],
    }
    if effort := _main_only("anthropic", settings.llm_reasoning_effort):
        body["output_config"] = {"effort": effort}
    elif model.startswith("claude-haiku-5-5"):
        body["thinking"] = {"type": "disabled"}
    else:
        body["output_config"] = {"effort": "low"}

    chars = len(system_instruction) + len(prompt)
    data = _post_with_retries(
        "anthropic",
        f"{_endpoint_for('anthropic', api_key)}/messages",
        {"x-api-key": api_key, "anthropic-version": "2026-10-21", "Content-Type": "application/json"},
        body,
        chars,
        max_retries,
        control,
    )
    usage = data.get("usage") or {}
    control.record_usage(
        model,
        chars,
        fresh=usage.get("input_tokens") or 0,
        output=usage.get("output_tokens") or 0,
        cached=usage.get("cache_read_input_tokens") or 0,
        cache_write=usage.get("cache_creation_input_tokens") or 0,
        provider="anthropic",
    )
    if data.get("stop_reason") in {"max_tokens", "refusal"}:
        raise BatchNeedsSplitting(f"anthropic stopped early ({data['stop_reason']}).")
    text = "".join(block["text"] for block in data["content"] if block["type"] == "text")
    if not text:
        raise RuntimeError("Empty response from anthropic API.")
    return _strip_code_fences(text)


def _call_openai_compatible(
    provider: str,
    model: str,
    api_key: str,
    system_instruction: str,
    prompt: str,
    max_retries: int = 6,
    use_json_mode: bool = True,
    control: RunControl | BatchControl | None = None,
) -> str:
    endpoint = f"{_endpoint_for(provider, api_key)}/chat/completions"
    control = control or RunControl()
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

    chars = len(system_instruction) + len(prompt)
    data = _post_with_retries(provider, endpoint, headers, body, chars, max_retries, control)

    usage = data.get("usage") or {}
    details = usage.get("prompt_tokens_details") or {}
    cached = details.get("cached_tokens") or 0
    cache_write = details.get("cache_write_tokens") or 0
    control.record_usage(
        model,
        chars,
        fresh=max(0, (usage.get("prompt_tokens") or 0) - cached - cache_write),
        output=usage.get("completion_tokens") or 0,
        cached=cached,
        cache_write=cache_write,
        cost_usd=usage.get("cost") if provider == "openrouter" else None,
        provider=provider,
    )

    choice = data["choices"][0]
    if choice.get("finish_reason") in {"length", "content_filter"}:
        raise BatchNeedsSplitting(f"{provider} stopped early ({choice['finish_reason']}).")
    content = choice["message"]["content"]
    if not content:
        raise RuntimeError(f"Empty response from {provider} API.")
    return _strip_code_fences(content)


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


def _describe(exc: Exception) -> str:
    """Error text without the tweets that some libraries and providers copy into it."""
    if isinstance(exc, ValidationError):
        return f"unexpected reply format ({exc.error_count()} problems, first: {exc.errors(include_input=False)[0]['msg']})"
    return str(exc).split("failed_generation")[0][:400]


def _fallback_result(category: str, exc: Exception) -> AuditResult:
    return AuditResult(
        flagged=False,
        confidence=0.0,
        category=category,
        reason=_describe(exc),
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
            logger.error(f"Error occurred while evaluating tweet: {_describe(e)}")
            return _fallback_result("api_error", e)
        except ValidationError as ve:
            logger.error(f"Validation error while parsing Gemini response: {_describe(ve)}")
            return _fallback_result("validation_error", ve)
        except Exception as e:
            logger.error(f"Unexpected error while evaluating tweet: {_describe(e)}")
            return _fallback_result("unexpected_error", e)

    return AuditResult(
        flagged=False,
        confidence=0.0,
        category="max_retries_exceeded",
        reason="Maximum retry attempts exceeded without a successful evaluation.",
    )


def _words(text: str) -> str:
    """Lowercase words only, so quotes, emoji and punctuation do not affect matching."""
    return " ".join(re.findall(r"\w+", text.lower()))


def complete_json(
    system_instruction: str, prompt: str, control: RunControl | BatchControl, provider: str, model: str
) -> str:
    """Ask one model for a JSON reply."""
    key = resolve_api_key(provider)
    if provider == "gemini":
        reply = get_client().models.generate_content(
            model=model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction, response_mime_type="application/json", temperature=0.1
            ),
        )
        text = reply.text or ""
    elif provider == "anthropic":
        text = _call_anthropic(model, key, system_instruction, prompt, 3, control)
    else:
        try:
            text = _call_openai_compatible(provider, model, key, system_instruction, prompt, 3, control=control)
        except RuntimeError as exc:
            if "json_validate_failed" not in str(exc):
                raise
            # Groq rejects its own malformed JSON; ask once more without JSON mode.
            text = _call_openai_compatible(provider, model, key, system_instruction, prompt, 3, False, control)
    return _repair_json_text(text)


BATCH_OUTPUT_RULES = (
    "Input: one post per line as `number| text`, or `number [tag]| text`.\n"
    "Judge every post on its own. Return ONLY the posts to flag, as JSON:\n"
    '{"flagged": [{"id": "<number>", "starts": "<first 4 words of that post>", "confidence": 0.9, '
    '"category": "<category>", "priority": "<high|medium|low>", '
    '"reason": "<under 20 words: who or what it targets, and why it is harmful and not a joke>"}]}\n'
    'If none should be flagged, return {"flagged": []}.\n'
    "Categories only name a post you already flagged under the FLAG or \"Always flag\" list. They are never a reason "
    "to flag. Pick the closest: {categories}.\n"
    "Priority: high = could cost the author a job, get the account reported or seriously hurt someone. "
    "medium = makes the author look bad. low = minor, deleting it is optional. Use high sparingly. "
    "Low is not for posts you are unsure about: leave those out."
)


def _clean_label(value: object, allowed, default: str) -> str:
    label = str(value or "").strip().lower().replace(" ", "_").replace("-", "_")
    return label if label in allowed else default


def evaluate_tweet_batch(
    tweets: Sequence[Tweet | BatchTweetInput],
    persona: str = "corporate",
    max_retries: int = 3,
    api_key: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    control: RunControl | BatchControl | None = None,
    about: str = "",
    custom: CustomRules | None = None,
) -> dict[str, AuditResult]:
    """Evaluate a batch of tweets in one structured-output call using the selected provider."""
    if persona == CUSTOM:
        if not custom:
            raise ValueError("A custom audit needs its rules.")
    elif persona not in AUDIT_PERSONAS:
        raise ValueError(f"Unknown audit persona '{persona}'. Valid options: {', '.join(AUDIT_PERSONAS)}")
    if not tweets:
        return {}

    prov = normalize_provider(provider)
    if prov not in PROVIDER_DEFAULTS:
        raise ValueError(
            f"Unknown LLM provider '{prov}'. Valid options: {', '.join(PROVIDER_DEFAULTS)}"
        )

    rules = custom_instruction(custom) if persona == CUSTOM else AUDIT_PERSONAS[persona]["system_instruction"]
    resolved_model = resolve_model(prov, model)
    resolved_key = resolve_api_key(prov, api_key)
    prompt = "\n".join(
        prompt_line(number, t.full_text, getattr(t, "context", "")) for number, t in enumerate(tweets, start=1)
    )
    real_ids = {str(t.id) for t in tweets}
    ids_by_number = {str(number): str(t.id) for number, t in enumerate(tweets, start=1)}

    sent_texts = {str(t.id): _words(compact_text(t.full_text, getattr(t, "context", ""))) for t in tweets}

    def _real_id(value: object, starts: object = None) -> str:
        """Turn the model's line number into a tweet ID, correcting it if the quoted words disagree."""
        text = str(value)
        tid = text if text in real_ids else ids_by_number.get(text, text)
        quoted = _words(str(starts or ""))
        if quoted and not sent_texts.get(tid, "").startswith(quoted):
            matches = [other for other, sent in sent_texts.items() if sent.startswith(quoted)]
            if len(matches) == 1:
                return matches[0]
        return tid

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
                tid = _real_id(entry["id"], entry.get("starts"))
                mapped[tid] = AuditResult(
                    flagged=True,
                    confidence=float(entry.get("confidence", 0.9)),
                    category=_clean_label(entry.get("category"), CATEGORIES, "other"),
                    priority=_clean_label(entry.get("priority"), ("high", "medium", "low"), "medium"),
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
            _real_id(item.id): AuditResult(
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

    categories = "; ".join(f"{key} ({text})" for key, text in categories_for(persona).items())
    output_rules = BATCH_OUTPUT_RULES.replace("{categories}", categories)
    system_instruction = f"{rules}{about_author(about)}\n\n{output_rules}"
    if persona == CUSTOM:
        system_instruction += f"\n\n{CUSTOM_OUTPUT_RULES}"

    if prov != "gemini":
        last_validation_err: ValidationError | None = None
        for parse_attempt in range(2):
            try:
                if prov == "anthropic":
                    raw_text = _call_anthropic(
                        model=resolved_model,
                        api_key=resolved_key,
                        system_instruction=system_instruction,
                        prompt=prompt,
                        max_retries=max(max_retries, 6),
                        control=control,
                    )
                else:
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
                    f"Validation error parsing {prov} response (attempt {parse_attempt + 1}/2): {_describe(ve)}"
                )
                if parse_attempt == 0:
                    continue
                fallback = _fallback_result("validation_error", ve)
                return {str(t.id): fallback for t in tweets}
            except (ValueError, AuditCancelled, ProviderBusy):
                raise
            except BatchNeedsSplitting as e:
                if len(tweets) == 1:
                    # About this tweet, not the AI, so it must not look like an outage.
                    return {str(tweets[0].id): _fallback_result("validation_error", e)}
                middle = len(tweets) // 2
                logger.warning(f"{_describe(e)} Splitting the batch of {len(tweets)} in two.")
                halves: dict[str, AuditResult] = {}
                for part in (tweets[:middle], tweets[middle:]):
                    halves.update(
                        evaluate_tweet_batch(part, persona, max_retries, api_key, provider, model, control, about, custom)
                    )
                return halves
            except Exception as e:
                if parse_attempt == 0 and "json_validate_failed" in str(e):
                    continue  # Groq rejects its own malformed JSON; retry without JSON mode
                logger.error(f"Error occurred while evaluating batch with {prov}: {_describe(e)}")
                fallback = _fallback_result("api_error", e)
                return {str(t.id): fallback for t in tweets}
        fallback = _fallback_result("validation_error", last_validation_err or ValueError("Invalid batch JSON"))
        return {str(t.id): fallback for t in tweets}

    # Gemini path (google-genai SDK)
    client = get_client(api_key)
    control = control or RunControl()
    chars = len(system_instruction) + len(prompt)

    for attempt in range(max_retries):
        control.before_request(control.estimate_tokens(chars))
        try:
            response = client.models.generate_content(
                model=resolved_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=FlaggedOnlyResponse,
                    temperature=0.1,
                ),
            )
            if not response.text:
                raise ValueError("Empty response from Gemini API.")
            usage = getattr(response, "usage_metadata", None)
            if usage:
                cached = usage.cached_content_token_count or 0
                control.record_usage(
                    resolved_model,
                    chars,
                    fresh=(usage.prompt_token_count or 0) - cached,
                    output=(usage.candidates_token_count or 0) + (usage.thoughts_token_count or 0),
                    cached=cached,
                    provider="gemini",
                )
            return _map_response(response.text)
        except APIError as e:
            if _is_rate_limit_error(e) and attempt < max_retries - 1:
                wait_time = 25 * (attempt + 1)
                # Raises ProviderBusy instead of waiting when a backup is free.
                logger.warning(f"Rate limit hit on batch. Waiting for {wait_time}s before retry...")
                control.rate_limited(wait_time)
                continue
            logger.error(f"Error occurred while evaluating batch: {_describe(e)}")
            fallback = _fallback_result("api_error", e)
            return {str(t.id): fallback for t in tweets}
        except ValidationError as ve:
            logger.error(f"Validation error while parsing batch Gemini response: {_describe(ve)}")
            fallback = _fallback_result("validation_error", ve)
            return {str(t.id): fallback for t in tweets}
        except Exception as e:
            logger.error(f"Unexpected error while evaluating batch: {_describe(e)}")
            fallback = _fallback_result("unexpected_error", e)
            return {str(t.id): fallback for t in tweets}

    timeout_res = AuditResult(
        flagged=False,
        confidence=0.0,
        category="max_retries_exceeded",
        reason="Maximum retry attempts exceeded without a successful batch evaluation.",
    )
    return {str(t.id): timeout_res for t in tweets}