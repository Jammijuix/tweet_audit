import json
import re
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from scr import db, evaluator, main
from scr.accounts import current_user
from scr.models import BatchTweetInput
from scr.throttle import RateGate
from scr.tweet_text import prompt_line


@pytest.fixture(autouse=True)
def _openai_settings(mocker):
    """Use a fake OpenAI setup so results never depend on .env."""
    for name, value in {
        "llm_provider": "openai",
        "llm_model": "",
        "llm_base_url": "",
        "openai_api_key": "sk-test",
        "llm_concurrency": 0,
        "llm_batch_size": 0,
        "llm_tokens_per_minute": 0,
        "llm_reasoning_effort": "",
    }.items():
        mocker.patch.object(evaluator.settings, name, value)


def _reply(content='{"flagged": []}', status=200, finish="stop", text="", headers=None):
    return SimpleNamespace(
        ok=status < 400,
        status_code=status,
        text=text,
        headers=headers or {},
        json=lambda: {"choices": [{"finish_reason": finish, "message": {"content": content}}]},
    )


def _texts_in(body):
    return re.findall(r"^\d+(?: \[\w+\])?\| (.*)$", body["messages"][1]["content"], flags=re.MULTILINE)


def _tweets(count):
    return [{"id": str(1000 + i), "full_text": f"tweet {i}", "created_at": ""} for i in range(count)]


@pytest.fixture(autouse=True)
def _logged_in():
    """These tests are about auditing, so skip the login check."""
    with db.session() as s:
        user = db.User(email="tester@example.com", password_hash="x", is_admin=True)
        s.add(user)
        s.commit()
    main.app.dependency_overrides[current_user] = lambda: user
    yield
    main.app.dependency_overrides.clear()


def _stream(tweets):
    response = TestClient(main.app).post("/api/audit/stream", json={"persona": "corporate", "tweets": tweets})
    return response, [json.loads(line) for line in response.text.splitlines()] if response.status_code == 200 else []


def _ids_in(body):
    return re.findall(r"^(\d+)(?: \[\w+\])?\|", body["messages"][1]["content"], flags=re.MULTILINE)


def test_stream_audits_every_tweet_once_and_reports_flagged(mocker):
    def fake_post(url, headers, json, timeout):
        flagged = [
            {"id": number, "category": "rant", "reason": "r"}
            for number, text in zip(_ids_in(json), _texts_in(json))
            if text.endswith("7")
        ]
        return _reply(__import__("json").dumps({"flagged": flagged}))

    post = mocker.patch("scr.evaluator._session.post", side_effect=fake_post)
    response, events = _stream(_tweets(230))

    assert response.status_code == 200
    assert events[-1] == {"type": "done"}
    audited = [i for e in events[:-1] for i in e["audited_ids"]]
    assert sorted(audited) == [str(1000 + i) for i in range(230)]
    flagged_ids = sorted(t["id"] for e in events[:-1] for t in e["flagged_tweets"])
    assert flagged_ids == [str(1000 + i) for i in range(230) if i % 10 == 7]
    assert post.call_count == 5  # 50 tweets per request


def test_luna_request_uses_supported_parameters(mocker):
    post = mocker.patch("scr.evaluator._session.post", return_value=_reply())
    _stream(_tweets(1))
    body = post.call_args.kwargs["json"]
    assert body["model"] == "gpt-6-luna"
    assert body["reasoning_effort"] == "none"
    assert body["prompt_cache_options"] == {"mode": "explicit"}
    assert body["max_completion_tokens"] == evaluator.MAX_OUTPUT_TOKENS
    assert "max_tokens" not in body and "temperature" not in body


def test_stream_runs_batches_in_parallel(mocker):
    def slow_post(*args, **kwargs):
        time.sleep(0.2)
        return _reply()

    mocker.patch("scr.evaluator._session.post", side_effect=slow_post)
    started = time.monotonic()
    _stream(_tweets(400))  # 8 batches, 1.6s if sequential
    assert time.monotonic() - started < 1.0


def test_stream_stops_early_and_does_not_retry_when_out_of_credit(mocker):
    post = mocker.patch(
        "scr.evaluator._session.post", return_value=_reply(status=429, text='{"code": "insufficient_quota"}')
    )
    _, events = _stream(_tweets(5000))
    assert events[-1]["type"] == "fatal"
    assert "insufficient_quota" in events[-1]["error"]
    assert all(e["audited_ids"] == [] for e in events[:-1])
    assert post.call_count <= main.INITIAL_CONCURRENCY + main.MAX_CONSECUTIVE_FAILURES


def test_rate_limit_is_retried(mocker):
    mocker.patch("scr.evaluator._parse_retry_wait_seconds", return_value=0.01)
    mocker.patch("scr.evaluator._session.post", side_effect=[_reply(status=429, text="slow_down"), _reply()])
    _, events = _stream(_tweets(3))
    assert len(events[0]["audited_ids"]) == 3


def test_truncated_output_splits_the_batch(mocker):
    def fake_post(url, headers, json, timeout):
        return _reply(finish="length" if len(_ids_in(json)) > 10 else "stop")

    mocker.patch("scr.evaluator._session.post", side_effect=fake_post)
    tweets = [BatchTweetInput(id=t["id"], full_text=t["full_text"]) for t in _tweets(40)]
    results = evaluator.evaluate_tweet_batch(tweets)
    assert len(results) == 40
    assert all(r.category is None for r in results.values())


def test_stream_requires_configured_provider(mocker):
    mocker.patch.object(evaluator.settings, "openai_api_key", "")
    mocker.patch.object(evaluator.settings, "llm_api_key", "")
    response, _ = _stream(_tweets(1))
    assert response.status_code == 400


def test_rate_gate_spaces_out_requests():
    gate = RateGate(tokens_per_minute=60_000)  # 1,000 per second, 5,000 burst
    assert gate.reserve(5_000) == pytest.approx(0, abs=0.01)
    assert gate.reserve(2_000) == pytest.approx(2, abs=0.05)


def test_duplicates_are_sent_once_and_empty_tweets_never(mocker):
    post = mocker.patch(
        "scr.evaluator._session.post",
        return_value=_reply('{"flagged": [{"id": "1", "category": "insult", "reason": "r"}]}'),
    )
    _, events = _stream(
        [
            {"id": "11", "full_text": "Same words https://t.co/abc"},
            {"id": "12", "full_text": "Same   words"},
            {"id": "13", "full_text": "@someone https://t.co/xyz"},
        ]
    )
    assert _texts_in(post.call_args.kwargs["json"]) == ["Same words"]
    assert sorted(i for e in events[:-1] for i in e["audited_ids"]) == ["11", "12", "13"]
    assert sorted(t["id"] for e in events[:-1] for t in e["flagged_tweets"]) == ["11", "12"]


def test_prompt_shows_who_a_reply_is_to():
    assert prompt_line(1, "@ada @bola you dey craze 😂", "friend") == "1 [friend]| you dey craze 😂"
    assert prompt_line(2, "@ada @bola nonsense", "reply") == "2 [reply]| @ada nonsense"
    assert prompt_line(3, "Good\nmorning") == "3| Good morning"


def test_cost_is_logged_but_never_sent_to_the_browser(mocker, caplog):
    caplog.set_level("INFO")
    reply = _reply()
    body = reply.json()
    body["usage"] = {"prompt_tokens": 1_000_000, "completion_tokens": 100_000}
    reply.json = lambda: body
    mocker.patch("scr.evaluator._session.post", return_value=reply)
    _, events = _stream(_tweets(1))
    assert "'cost_usd': 0.15" in caplog.text
    assert all("usage" not in e for e in events)


def test_claude_request_and_reply(mocker, caplog):
    caplog.set_level("INFO")
    mocker.patch.object(evaluator.settings, "llm_provider", "claude")
    mocker.patch.object(evaluator.settings, "anthropic_api_key", "test")
    reply = SimpleNamespace(
        ok=True,
        status_code=200,
        json=lambda: {
            "stop_reason": "end_turn",
            "content": [{"type": "text", "text": '{"flagged": [{"id": "2", "category": "c", "reason": "r"}]}'}],
            "usage": {"input_tokens": 500_000, "cache_read_input_tokens": 1_000_000, "output_tokens": 0},
        },
    )
    post = mocker.patch("scr.evaluator._session.post", return_value=reply)
    _, events = _stream(_tweets(3))
    assert post.call_args.args[0] == "https://api.anthropic.com/v1/messages"
    body = post.call_args.kwargs["json"]
    assert body["model"] == "claude-haiku-5-5"
    assert body["thinking"] == {"type": "disabled"}
    assert "temperature" not in body
    assert [t["id"] for t in events[0]["flagged_tweets"]] == ["1001"]
    assert "'cost_usd': 0.06" in caplog.text


@pytest.mark.parametrize("provider", [p for p in evaluator.PROVIDER_DEFAULTS if p != "gemini"])
def test_every_provider_can_run_an_audit(mocker, provider):
    mocker.patch.object(evaluator.settings, "llm_provider", provider)
    mocker.patch.object(evaluator.settings, "llm_api_key", "test")
    reply = _reply()
    if provider == "anthropic":
        reply.json = lambda: {"stop_reason": "end_turn", "content": [{"type": "text", "text": '{"flagged": []}'}]}
    mocker.patch("scr.evaluator._session.post", return_value=reply)
    _, events = _stream(_tweets(5))
    assert events[-1] == {"type": "done"}
    assert sum(len(e["audited_ids"]) for e in events[:-1]) == 5


def test_daily_limit_stops_instead_of_waiting(mocker):
    limited = _reply(status=429, text="Limit 100 requests per day", headers={"retry-after": "864"})
    post = mocker.patch("scr.evaluator._session.post", return_value=limited)
    _, events = _stream(_tweets(10))
    assert post.call_count == 1
    assert "requests per day" in events[0]["error"]


def test_flag_moves_to_the_quoted_tweet_when_the_number_is_wrong(mocker):
    reply = '{"flagged": [{"id": "1", "starts": "You are a fool", "category": "insult", "reason": "r"}]}'
    mocker.patch("scr.evaluator._session.post", return_value=_reply(reply))
    results = evaluator.evaluate_tweet_batch(
        [
            BatchTweetInput(id="901", full_text="Good morning all"),
            BatchTweetInput(id="902", full_text="You are a fool, get out"),
        ]
    )
    assert results["901"].flagged is False
    assert results["902"].flagged is True
