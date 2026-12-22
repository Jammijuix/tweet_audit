import json
import re
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from scr import evaluator, main
from scr.models import BatchTweetInput
from scr.throttle import RateGate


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


def _tweets(count):
    return [{"id": str(1000 + i), "full_text": f"tweet {i}", "created_at": ""} for i in range(count)]


def _stream(tweets):
    response = TestClient(main.app).post("/api/audit/stream", json={"persona": "corporate", "tweets": tweets})
    return response, [json.loads(line) for line in response.text.splitlines()] if response.status_code == 200 else []


def _ids_in(body):
    return re.findall(r"^(\d+) \|", body["messages"][1]["content"], flags=re.MULTILINE)


def test_stream_audits_every_tweet_once_and_reports_flagged(mocker):
    def fake_post(url, headers, json, timeout):
        flagged = [{"id": i, "category": "rant", "reason": "r"} for i in _ids_in(json) if i.endswith("7")]
        return _reply(__import__("json").dumps({"flagged": flagged}))

    post = mocker.patch("scr.evaluator._session.post", side_effect=fake_post)
    response, events = _stream(_tweets(230))

    assert response.status_code == 200
    assert events[-1] == {"type": "done"}
    audited = [i for e in events[:-1] for i in e["audited_ids"]]
    assert sorted(audited) == [str(1000 + i) for i in range(230)]
    assert sum(len(e["flagged_tweets"]) for e in events[:-1]) == 23
    assert post.call_count == 5  # 50 tweets per request


def test_luna_request_uses_supported_parameters(mocker):
    post = mocker.patch("scr.evaluator._session.post", return_value=_reply())
    _stream(_tweets(1))
    body = post.call_args.kwargs["json"]
    assert body["model"] == "gpt-6-luna"
    assert body["reasoning_effort"] == "none"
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
