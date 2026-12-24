"""Switching between AIs when one is busy, down or out of credit."""
import json
import threading
import time
from types import SimpleNamespace

import pytest

from scr import evaluator, gateway
from scr.models import BatchTweetInput
from scr.throttle import RunControl

HOSTS = {"openai.com": "openai", "anthropic.com": "anthropic", "openrouter.ai": "openrouter"}


@pytest.fixture
def ais(mocker):
    """Three AIs. Set ais.replies[name] to a (status, text) pair or a function to make one misbehave."""
    for name, value in {
        "llm_provider": "openai", "llm_model": "", "llm_base_url": "", "llm_concurrency": 0, "llm_batch_size": 0,
        "llm_tokens_per_minute": 0, "llm_reasoning_effort": "", "openai_api_key": "a", "anthropic_api_key": "b",
        "openrouter_api_key": "c", "llm_backups": "claude, openrouter:qwen/qwen3.8-27b@600000",
    }.items():
        mocker.patch.object(evaluator.settings, name, value)
    mocker.patch.object(RunControl, "wait", lambda self, seconds: time.sleep(min(max(seconds, 0), 0.01)))
    state = SimpleNamespace(replies={}, calls=[], bodies={})
    lock = threading.Lock()

    def post(url, headers, json, timeout):
        name = next(ai for host, ai in HOSTS.items() if host in url)
        with lock:
            state.calls.append(name)
            state.bodies[name] = json
        reply = state.replies.get(name, (200, '{"flagged": []}'))
        status, text = reply(json) if callable(reply) else reply
        body = {
            "stop_reason": "end_turn", "content": [{"type": "text", "text": text}],
            "choices": [{"finish_reason": "stop", "message": {"content": text}}],
        }
        return SimpleNamespace(ok=status < 400, status_code=status, text=text, headers={}, json=lambda: body)

    mocker.patch("scr.evaluator._session.post", side_effect=post)
    return state


def _check(count=3, control=None):
    tweets = [BatchTweetInput(id=str(i), full_text=f"tweet {i}") for i in range(count)]
    return gateway.check_batch(tweets, "corporate", control or RunControl())


def _all_checked(results):
    return all(r.category not in evaluator.ERROR_CATEGORIES for r in results.values())


def test_the_main_ai_does_all_the_work_while_it_is_fine(ais):
    for _ in range(5):
        assert _all_checked(_check())
    assert set(ais.calls) == {"openai"}


@pytest.mark.parametrize("problem", [(429, "insufficient_quota"), (401, "bad key"), (503, "down"), (429, "slow_down")])
def test_the_next_ai_takes_over(ais, problem):
    ais.replies["openai"] = problem
    assert _all_checked(_check())
    assert ais.calls[-1] == "anthropic"
    before = len(ais.calls)
    assert _all_checked(_check())
    assert ais.calls[before:] == ["anthropic"]  # the broken one is left to rest


def test_the_third_ai_is_used_when_two_are_down(ais):
    ais.replies |= {"openai": (500, "x"), "anthropic": (500, "x")}
    assert _all_checked(_check())
    assert ais.calls[-1] == "openrouter"


def test_every_ai_gets_the_same_instructions(ais):
    _check()
    ais.replies["openai"] = (401, "x")
    _check()
    ais.replies["anthropic"] = (401, "x")
    _check()
    system, post = ais.bodies["openai"]["messages"]
    assert ais.bodies["openrouter"]["messages"] == [system, post]
    assert ais.bodies["anthropic"]["system"][0]["text"] == system["content"]
    assert ais.bodies["anthropic"]["messages"] == [post]
    assert ais.bodies["openrouter"]["model"] == "qwen/qwen3.8-27b"


def test_main_ai_settings_do_not_leak_into_backups(ais, mocker):
    mocker.patch.object(evaluator.settings, "llm_model", "gpt-6.1-terra")
    mocker.patch.object(evaluator.settings, "llm_base_url", "https://proxy.openai.com/v1")
    mocker.patch.object(evaluator.settings, "llm_reasoning_effort", "high")
    ais.replies["openai"] = (401, "x")
    assert _all_checked(_check())
    assert ais.bodies["openai"]["model"] == "gpt-6.1-terra"
    assert ais.bodies["anthropic"]["model"] == "claude-haiku-5-5"
    assert "output_config" not in ais.bodies["anthropic"]


def test_it_goes_back_to_the_main_ai_once_it_recovers(ais):
    ais.replies["openai"] = (503, "down")
    _check()
    ais.replies.clear()
    gateway.routes()[0].rest_until = 0  # the rest is over
    ais.calls.clear()
    _check()
    _check()
    assert ais.calls == ["openai", "openai"]


def test_rests_get_longer_while_an_ai_stays_down(ais):
    ais.replies["openai"] = (401, "x")
    main = gateway.routes()[0]
    rests = []
    for _ in range(7):
        main.rest_until = 0
        _check()
        rests.append(round(main.rest_until - time.monotonic()))
    assert rests == [30, 60, 120, 240, 480, 600, 600]


def test_unreadable_answers_go_to_the_next_ai_without_resting_the_first(ais):
    ais.replies["openai"] = (200, "sorry, I cannot do that")
    assert _all_checked(_check())
    assert ais.calls[-1] == "anthropic"
    assert gateway.routes()[0].failures == 0


def test_the_reason_is_kept_when_every_ai_fails(ais):
    ais.replies = dict.fromkeys(HOSTS.values(), (401, "bad key"))
    results = _check()
    assert not _all_checked(results)
    assert "bad key" in results["0"].reason
    ais.replies.clear()
    assert _all_checked(_check())  # tries again instead of refusing while they rest


def test_extra_work_spills_over_when_the_main_ai_is_full(ais):
    def slow(_):
        time.sleep(0.15)
        return 200, '{"flagged": []}'

    ais.replies = dict.fromkeys(HOSTS.values(), slow)
    gateway.routes()[0].limit = gateway.routes()[0].most = 4
    results = []
    threads = [threading.Thread(target=lambda: results.append(_check())) for _ in range(20)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(results) == 20 and all(map(_all_checked, results))
    assert ais.calls.count("openai") == 4 and ais.calls.count("anthropic") == 16
    assert all(r.active == 0 for r in gateway.routes())


def test_a_long_queue_sends_work_to_the_next_ai(ais):
    gateway.routes()[0].gate.reserve(1_000_000)  # about half a minute of work ahead
    assert _all_checked(_check())
    assert ais.calls == ["anthropic"]


def test_backups_without_a_key_or_with_a_typo_are_skipped(ais, mocker):
    mocker.patch.object(evaluator.settings, "anthropic_api_key", "")
    mocker.patch.object(evaluator.settings, "llm_backups", "anthropic, gtp, openai, openrouter:a@lots, openrouter:b:free")
    assert [(r.provider, r.model) for r in gateway.routes()] == [("openai", "gpt-6-luna"), ("openrouter", "b:free")]


def test_custom_wishes_also_switch(ais):
    ais.replies |= {"openai": (500, "x"), "anthropic": (200, json.dumps({"flag": ["Fights"], "keep": []}))}
    assert json.loads(gateway.complete_json("s", "p", RunControl())) == {"flag": ["Fights"], "keep": []}


def test_a_scan_carries_on_and_only_admins_see_the_ais(ais, sign_up):
    ais.replies["openai"] = (429, "insufficient_quota")
    client = sign_up(admin=True)
    reply = client.post(
        "/api/audit/stream", json={"tweets": [{"id": str(i), "full_text": f"tweet {i}"} for i in range(400)]}
    )
    events = [json.loads(line) for line in reply.text.splitlines()]
    assert events[-1] == {"type": "done"}
    assert sum(len(e.get("audited_ids", [])) for e in events) == 400
    assert "claude" not in reply.text
    assert client.get("/api/admin/overview").json()["recent"][0]["model"] == "claude-haiku-5-5"
    assert "model" not in client.get("/api/scans").json()["scans"][0]
