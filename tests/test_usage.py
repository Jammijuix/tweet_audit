"""AI costs, credit left and the warnings on the admin page."""
from datetime import timedelta

import pytest

from scr import db, gateway, usage
from scr.config import settings


@pytest.fixture
def admin(sign_up, mocker):
    mocker.patch.object(settings, "openai_api_key", "key")
    mocker.patch.object(settings, "llm_provider", "openai")
    return sign_up(admin=True)


def _openai(client):
    return next(ai for ai in client.get("/api/admin/overview").json()["ais"] if ai["provider"] == "openai")


def _spend(cost, kind="scan", provider="openai"):
    usage.record(kind, provider, "gpt-6-luna", 1000, 10, cost)


def test_everything_that_costs_money_is_counted(admin):
    for cost, kind in ((0.5, "scan"), (0.2, "custom"), (0.1, "voice"), (0.05, "test")):
        _spend(cost, kind)
    ai = _openai(admin)
    assert ai["cost_usd"] == pytest.approx(0.85)
    assert ai["kinds"] == {"scan": 0.5, "custom": 0.2, "voice": 0.1, "test": 0.05}
    assert admin.get("/api/admin/overview").json()["totals"]["cost_usd"] == pytest.approx(0.85)


def test_credit_counts_down_from_the_balance_typed_in(admin):
    _spend(3)
    ai = admin.put("/api/admin/credit", json={"provider": "openai", "amount_usd": 40}).json()["ais"][0]
    assert ai["credit_left_usd"] == pytest.approx(40)  # what was spent before does not matter
    _spend(1.5)
    ai = _openai(admin)
    assert ai["credit_left_usd"] == pytest.approx(38.5)
    assert ai["days_left"] == pytest.approx(38.5 / 4.5)
    assert ai["credit_level"] == "ok"
    assert admin.get("/api/me").json()["needs_credit"] is False


@pytest.mark.parametrize("spent, level", [(3.5, "low"), (4.0, "empty"), (5.0, "empty")])
def test_admin_is_warned_before_and_after_credit_runs_out(admin, spent, level):
    admin.put("/api/admin/credit", json={"provider": "openai", "amount_usd": 4})
    _spend(spent)
    assert _openai(admin)["credit_level"] == level
    assert admin.get("/api/me").json()["needs_credit"] is True


def test_a_big_balance_is_low_when_it_will_not_last_a_week(admin):
    admin.put("/api/admin/credit", json={"provider": "openai", "amount_usd": 50})
    _spend(20)
    assert _openai(admin)["credit_level"] == "low"


def test_only_admins_see_or_change_credit(sign_up):
    client = sign_up(email="bola@example.com")
    assert client.put("/api/admin/credit", json={"provider": "openai", "amount_usd": 1}).status_code == 403
    assert "needs_credit" not in client.get("/api/me").json()


def test_odd_amounts_are_refused_and_blank_forgets(admin):
    for body in ({"provider": "openai", "amount_usd": -1}, {"provider": "openai", "amount_usd": "x"}):
        assert admin.put("/api/admin/credit", json=body).status_code == 422
    assert admin.put("/api/admin/credit", json={"provider": "nope", "amount_usd": 1}).status_code == 400
    admin.put("/api/admin/credit", json={"provider": "openai", "amount_usd": 5})
    admin.put("/api/admin/credit", json={"provider": "openai", "amount_usd": None})
    assert _openai(admin)["credit_level"] == "unknown"


def test_running_out_shows_at_once_and_adding_credit_wakes_the_ai(admin):
    gateway._failed(gateway.routes()[0], 'openai API error (429): {"code": "insufficient_quota"}')
    assert _openai(admin)["problem"] == "Out of credit"
    ai = admin.put("/api/admin/credit", json={"provider": "openai", "amount_usd": 10}).json()["ais"][0]
    assert ai["problem"] == "" and gateway.routes()[0].rest_until == 0


def test_voice_notes_cost_by_the_minute(admin, mocker):
    post = mocker.patch("scr.voice.requests.post")
    post.return_value = mocker.Mock(ok=True, json=lambda: {"text": "Find my old arguments"})
    webm = {"content-type": "audio/webm"}
    admin.post("/api/custom/transcribe?seconds=60&live=true", content=b"x", headers=webm)
    assert _openai(admin)["kinds"]["voice"] == pytest.approx(0.0045 + 0.017)
    admin.post("/api/custom/transcribe?seconds=99999", content=b"x", headers=webm)  # nobody can inflate it
    assert _openai(admin)["kinds"]["voice"] < 0.04


def test_a_database_problem_loses_nothing_and_stops_nothing(admin, mocker):
    broken = mocker.patch("scr.usage._add", side_effect=RuntimeError("down"))
    _spend(1)
    usage.save()
    mocker.stop(broken)
    _spend(1)
    assert _openai(admin)["cost_usd"] == pytest.approx(2)


def test_older_databases_start_from_their_scan_totals(admin):
    with db.session() as s:
        user = s.query(db.User).one()
        for cost in (0.25, 0.5):
            s.add(db.Scan(user_id=user.id, persona="corporate", model="gpt-6-luna", api_calls=2, cost_usd=cost,
                          created_at=db.utcnow() - timedelta(days=30)))
        s.commit()
    db._copy_old_usage(db._engine)
    db._copy_old_usage(db._engine)  # a restart must not count them twice
    ai = _openai(admin)
    assert ai["cost_usd"] == pytest.approx(0.75)
    assert ai["week_cost_usd"] == 0


def test_models_without_a_price_are_pointed_out(admin):
    _spend(None)
    assert _openai(admin)["unpriced_calls"] == 1
