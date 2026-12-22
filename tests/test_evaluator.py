import asyncio
import io
from types import SimpleNamespace
import pytest
from fastapi import HTTPException, UploadFile
from google.genai.errors import APIError

from scr import evaluator, main
from scr.models import AuditResult, BatchAuditRequest, BatchTweetInput, Tweet


def _sample_tweet() -> Tweet:
    return Tweet(
        id="123",
        full_text="Testing tweet audit evaluation",
        created_at="Wed Oct 10 20:19:24 +0000 2018",
    )


def test_evaluate_tweet_success(mocker):
    """Verifies evaluate_tweet parses Gemini structured JSON output into AuditResult."""
    fake_response = SimpleNamespace(
        text='{"flagged": true, "confidence": 0.92, "category": "toxic_argument", "reason": "Hostile phrasing"}'
    )
    fake_client = mocker.MagicMock()
    fake_client.models.generate_content.return_value = fake_response
    mocker.patch("scr.evaluator.get_client", return_value=fake_client)

    result = evaluator.evaluate_tweet(_sample_tweet(), persona="corporate")

    assert result.flagged is True
    assert result.confidence == 0.92
    assert result.category == "toxic_argument"
    fake_client.models.generate_content.assert_called_once()


def test_evaluate_tweet_unknown_persona():
    """Verifies evaluate_tweet rejects unknown persona keys."""
    with pytest.raises(ValueError, match="Unknown audit persona"):
        evaluator.evaluate_tweet(_sample_tweet(), persona="nonexistent")


def test_evaluate_tweet_retries_on_429(mocker):
    """Verifies evaluate_tweet sleeps and retries on 429 rate-limit errors."""
    fake_success = SimpleNamespace(
        text='{"flagged": false, "confidence": 0.99, "category": null, "reason": "Clean post"}'
    )
    rate_limit_error = APIError(429, {"error": {"message": "RESOURCE_EXHAUSTED"}}, None)

    fake_client = mocker.MagicMock()
    fake_client.models.generate_content.side_effect = [rate_limit_error, fake_success]
    mocker.patch("scr.evaluator.get_client", return_value=fake_client)
    mock_sleep = mocker.patch("scr.evaluator.time.sleep")

    result = evaluator.evaluate_tweet(_sample_tweet(), persona="corporate", max_retries=3)

    assert result.flagged is False
    assert result.reason == "Clean post"
    assert fake_client.models.generate_content.call_count == 2
    mock_sleep.assert_called_once_with(25)


def test_select_personal_brand_category_default_and_choice(mocker):
    """Verifies empty input picks default persona and numeric choice picks matching persona."""
    mocker.patch("builtins.input", return_value="")
    assert evaluator.select_personal_brand_category() == "corporate"

    mocker.patch("builtins.input", return_value="3")
    assert evaluator.select_personal_brand_category() == "naija_street"


def test_api_audit_processes_all_non_retweets_up_to_limit(mocker):
    """Verifies /api/audit scans all non-retweets up to limit instead of returning after the first."""
    archive_bytes = (
        b'window.YTD.tweets.part0 = ['
        b'{"tweet": {"id": "1", "created_at": "Wed Oct 10 20:19:24 +0000 2018", "full_text": "First tweet"}}, '
        b'{"tweet": {"id": "2", "created_at": "Wed Oct 10 20:19:24 +0000 2018", "full_text": "RT @someone: Skip me"}}, '
        b'{"tweet": {"id": "3", "created_at": "Wed Oct 10 20:19:24 +0000 2018", "full_text": "Second tweet"}}'
        b']'
    )
    upload = UploadFile(filename="tweets.js", file=io.BytesIO(archive_bytes))

    mocker.patch(
        "scr.main.evaluate_tweet",
        side_effect=[
            AuditResult(flagged=False, confidence=0.95, reason="Fine"),
            AuditResult(flagged=True, confidence=0.88, category="cynical_rant", reason="Flagged post"),
        ],
    )

    response = asyncio.run(main.audit_tweets(file=upload, persona="corporate", limit=10, username="@kelvin"))

    assert response["status"] == "success"
    assert response["total_audited"] == 2
    assert response["total_scanned"] == 2
    assert response["skipped_retweets"] == 1
    assert response["total_flagged"] == 1
    assert response["flagged_tweets"][0]["id"] == "3"
    assert response["flagged_tweets"][0]["tweet_url"] == "https://x.com/kelvin/status/3"


def test_api_list_personas():
    """Verifies /api/personas exposes all configured personas."""
    response = asyncio.run(main.list_personas())
    ids = [p["id"] for p in response["personas"]]
    assert ids == ["corporate", "anti_cringe", "naija_street", "sfw", "clumsy_takes"]


def test_evaluate_tweet_batch_maps_ids_and_fills_missing(mocker):
    """Verifies evaluate_tweet_batch parses BatchAuditResponse and handles missing IDs safely."""
    tweets = [
        BatchTweetInput(id="10", full_text="Clean post", created_at="2020-01-01"),
        BatchTweetInput(id="20", full_text="Toxic insult", created_at="2020-01-02"),
        BatchTweetInput(id="30", full_text="Omitted by model", created_at="2020-01-03"),
    ]
    fake_response = SimpleNamespace(
        text='{"items": ['
        '{"id": "10", "flagged": false, "confidence": 0.99, "category": null, "reason": "Clean"},'
        '{"id": "20", "flagged": true, "confidence": 0.91, "category": "toxic_argument", "reason": "Insult"}'
        ']}'
    )
    fake_client = mocker.MagicMock()
    fake_client.models.generate_content.return_value = fake_response
    mocker.patch("scr.evaluator.get_client", return_value=fake_client)

    results = evaluator.evaluate_tweet_batch(tweets, persona="corporate")

    assert results["10"].flagged is False
    assert results["20"].flagged is True
    assert results["20"].category == "toxic_argument"
    assert results["30"].flagged is False
    assert results["30"].category == "missing_from_batch"


def test_api_audit_batch_returns_only_flagged_tweets(mocker):
    """Verifies /api/audit/batch returns only flagged tweets and validates batch limit."""
    req = BatchAuditRequest(
        persona="corporate",
        username="@jammie",
        tweets=[
            BatchTweetInput(id="101", full_text="Helpful tip", created_at="2014-05-01T10:00:00Z"),
            BatchTweetInput(id="102", full_text="Awful rant", created_at="2014-05-02T10:00:00Z"),
        ],
    )
    mocker.patch(
        "scr.main.evaluate_tweet_batch",
        return_value={
            "101": AuditResult(flagged=False, confidence=0.98, reason="Clean"),
            "102": AuditResult(flagged=True, confidence=0.93, category="cynical_rant", reason="Hostile rant"),
        },
    )

    res = asyncio.run(main.audit_tweets_batch(req))

    assert res["status"] == "success"
    assert res["audited_count"] == 2
    assert res["flagged_count"] == 1
    assert len(res["flagged_tweets"]) == 1
    assert res["flagged_tweets"][0]["id"] == "102"
    assert res["flagged_tweets"][0]["tweet_url"] == "https://x.com/jammie/status/102"


def test_api_audit_batch_rejects_oversized_batch():
    """Verifies /api/audit/batch rejects batches over MAX_BATCH_SIZE."""
    tweets = [BatchTweetInput(id=str(i), full_text=f"Tweet {i}") for i in range(51)]
    req = BatchAuditRequest(persona="corporate", tweets=tweets)
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(main.audit_tweets_batch(req))
    assert exc_info.value.status_code == 400


def test_api_audit_batch_requires_gemini_api_key(mocker):
    """Verifies /api/audit/batch returns HTTP 400 instead of silently passing when API key is missing."""
    mocker.patch("scr.evaluator.settings.gemini_api_key", "")
    mocker.patch("scr.evaluator._client", None)
    req = BatchAuditRequest(
        persona="corporate",
        tweets=[BatchTweetInput(id="1", full_text="Hello world")],
    )
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(main.audit_tweets_batch(req))
    assert exc_info.value.status_code == 400
    assert "GEMINI_API_KEY" in exc_info.value.detail


def test_api_audit_batch_surfaces_gemini_errors(mocker):
    """Verifies /api/audit/batch surfaces Gemini API errors as HTTP 502 instead of returning 0 flagged."""
    mocker.patch(
        "scr.main.evaluate_tweet_batch",
        return_value={
            "1": AuditResult(flagged=False, confidence=0.0, category="api_error", reason="Invalid API key")
        },
    )
    req = BatchAuditRequest(
        persona="corporate",
        tweets=[BatchTweetInput(id="1", full_text="Hello world")],
    )
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(main.audit_tweets_batch(req))
    assert exc_info.value.status_code == 502
    assert "Invalid API key" in exc_info.value.detail


def test_evaluate_tweet_batch_with_groq_provider(mocker):
    """Verifies OpenAI-compatible provider (e.g. Groq) parses JSON items cleanly including code fences."""
    mock_post = mocker.patch("scr.evaluator._session.post")
    mock_post.return_value = SimpleNamespace(
        ok=True,
        status_code=200,
        text="ok",
        json=lambda: {
            "choices": [
                {
                    "message": {
                        "content": '```json\n{"items": [{"id": "55", "flagged": true, "confidence": 0.9, "category": "cynical_rant", "reason": "Rant"}]}\n```'
                    }
                }
            ]
        },
    )

    tweets = [BatchTweetInput(id="55", full_text="Everything is terrible")]
    results = evaluator.evaluate_tweet_batch(
        tweets, persona="corporate", provider="groq", api_key="gsk_test"
    )

    assert results["55"].flagged is True
    assert results["55"].category == "cynical_rant"
    called_url = mock_post.call_args.args[0]
    assert called_url == "https://api.groq.com/openai/v1/chat/completions"


def _openai_compatible_response(content: str) -> SimpleNamespace:
    return SimpleNamespace(
        ok=True,
        status_code=200,
        text="ok",
        json=lambda: {"choices": [{"message": {"content": content}}]},
    )


def test_evaluate_tweet_batch_retries_without_json_mode_when_items_is_string(mocker):
    """Verifies a malformed `items` string triggers a retry without JSON mode instead of raising."""
    mock_post = mocker.patch("scr.evaluator._session.post")
    mock_post.side_effect = [
        _openai_compatible_response('{"items": ":[{"}'),
        _openai_compatible_response(
            '{"items": [{"id": "77", "flagged": true, "confidence": 0.8, "category": "toxic_argument", "reason": "Hostile"}]}'
        ),
    ]

    tweets = [BatchTweetInput(id="77", full_text="You are all idiots")]
    results = evaluator.evaluate_tweet_batch(
        tweets, persona="corporate", provider="openrouter", api_key="sk_test"
    )

    assert results["77"].flagged is True
    assert results["77"].category == "toxic_argument"
    assert mock_post.call_count == 2
    first_body = mock_post.call_args_list[0].kwargs["json"]
    second_body = mock_post.call_args_list[1].kwargs["json"]
    assert "response_format" in first_body
    assert "response_format" not in second_body


def test_evaluate_tweet_batch_falls_back_when_items_is_string_twice(mocker):
    """Verifies repeated malformed `items` returns validation_error fallbacks instead of raising."""
    mock_post = mocker.patch("scr.evaluator._session.post")
    mock_post.return_value = _openai_compatible_response('{"items": ":[{"}')

    tweets = [BatchTweetInput(id="88", full_text="Hello world")]
    results = evaluator.evaluate_tweet_batch(
        tweets, persona="corporate", provider="openrouter", api_key="sk_test"
    )

    assert mock_post.call_count == 2
    assert results["88"].flagged is False
    assert results["88"].category == "validation_error"


def test_api_list_providers():
    """Verifies /api/providers returns supported providers including groq, grok, openrouter, gemini, and ollama."""
    res = asyncio.run(main.list_providers())
    ids = {p["id"] for p in res["providers"]}
    assert {"gemini", "groq", "grok", "openrouter", "openai", "ollama"}.issubset(ids)


def test_evaluate_tweet_batch_repairs_trailing_commas_and_unquoted_keys(mocker):
    """Verifies minor LLM JSON glitches (trailing commas, unquoted keys) are repaired before validation."""
    mock_post = mocker.patch("scr.evaluator._session.post")
    mock_post.return_value = SimpleNamespace(
        ok=True,
        status_code=200,
        text="ok",
        json=lambda: {
            "choices": [
                {
                    "message": {
                        "content": 'Here is the result:\n{"items": [{id: "77", "flagged": true, "confidence": 0.85, "reason": "Tone is unclear",},]}'
                    }
                }
            ]
        },
    )

    tweets = [BatchTweetInput(id="77", full_text="Sample post")]
    results = evaluator.evaluate_tweet_batch(
        tweets, persona="corporate", provider="groq", api_key="gsk_test"
    )
    assert results["77"].flagged is True
    assert results["77"].reason == "Tone is unclear"


def test_evaluate_tweet_batch_accepts_flagged_only_output(mocker):
    """Verifies compact flagged-only response marks listed IDs flagged and omitted IDs clean."""
    mock_post = mocker.patch("scr.evaluator._session.post")
    mock_post.return_value = SimpleNamespace(
        ok=True,
        status_code=200,
        text="ok",
        json=lambda: {
            "choices": [
                {
                    "message": {
                        "content": '{"flagged": [{"id": "2", "confidence": 0.94, "category": "Bullying", "priority": "High", "reason": "Insult"}]}'
                    }
                }
            ]
        },
    )

    tweets = [
        BatchTweetInput(id="1", full_text="Good morning everyone"),
        BatchTweetInput(id="2", full_text="You are an idiot"),
        BatchTweetInput(id="3", full_text="Shipping a new update today"),
    ]
    results = evaluator.evaluate_tweet_batch(
        tweets, persona="corporate", provider="groq", api_key="gsk_test"
    )
    assert results["1"].flagged is False
    assert results["2"].flagged is True
    assert results["2"].confidence == 0.94
    assert results["2"].category == "bullying"
    assert results["2"].priority == "high"
    assert results["3"].flagged is False


def test_api_audit_rejects_invalid_persona():
    """Verifies /api/audit returns HTTP 400 for invalid persona."""
    upload = UploadFile(filename="tweets.json", file=io.BytesIO(b"[]"))
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(main.audit_tweets(file=upload, persona="invalid_persona", limit=5))
    assert exc_info.value.status_code == 400


def test_each_persona_only_names_its_own_categories():
    from scr.persona import categories_for

    assert "work_risk" in categories_for("corporate")
    assert not {"work_risk", "false_claim", "drama"} & set(categories_for("sfw"))
    assert "other" in categories_for("custom")
    assert all("hate" in categories_for(key) for key in evaluator.AUDIT_PERSONAS)
