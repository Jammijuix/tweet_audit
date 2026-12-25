"""Sign up and log in with Google. Google itself is always faked."""
import base64
import json
import time
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from scr import main
from scr.config import settings

START, CALLBACK = "/api/auth/google/start", "/api/auth/google/callback"


@pytest.fixture
def google(mocker):
    """Turns the feature on and returns a function that makes the whole trip to Google and back."""
    mocker.patch.object(settings, "google_client_id", "our-app")
    mocker.patch.object(settings, "google_client_secret", "secret")

    def _trip(client=None, form=None, state=None, **claims):
        client = client or TestClient(main.app)
        url = client.post(START, json=form or {}).json()["url"]
        sent = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
        identity = {
            "iss": "https://accounts.google.com", "aud": "our-app", "exp": time.time() + 60,
            "nonce": sent["nonce"], "sub": "g-1", "email": "Ada@gmail.com", "email_verified": True, **claims,
        }
        body = base64.urlsafe_b64encode(json.dumps(identity).encode()).decode().rstrip("=")
        reply = mocker.Mock(ok=True, json=lambda: {"id_token": f"head.{body}.sign"})
        post = mocker.patch("scr.google_login.requests.post", return_value=reply)
        back = client.get(
            CALLBACK, params={"code": "once", "state": state or sent["state"]}, follow_redirects=False
        )
        if post.called:
            assert post.call_args.kwargs["data"]["redirect_uri"] == sent["redirect_uri"]
        return client, back.headers["location"]

    return _trip


def _who(client):
    reply = client.get("/api/me")
    return reply.json().get("email") if reply.status_code == 200 else None


def test_the_button_is_hidden_until_google_is_set_up(google, mocker):
    client = TestClient(main.app)
    assert client.get("/api/auth/options").json()["google_available"] is True
    mocker.patch.object(settings, "google_client_secret", "")
    assert client.get("/api/auth/options").json()["google_available"] is False
    assert client.post(START, json={}).status_code == 503


def test_a_new_person_gets_an_account_and_keeps_it(google):
    client, address = google(form={"about": "Nurse"})
    assert address == "http://localhost:3000/" and _who(client) == "ada@gmail.com"
    assert client.get("/api/me").json()["about"] == "Nurse"
    # Google says to recognise people by "sub", because an email address can change.
    again, _ = google(email="new@gmail.com")
    assert _who(again) == "ada@gmail.com"


def test_an_account_without_a_password_cannot_be_opened_with_one(google):
    google()
    for password in ("", "$", "anything"):
        login = {"email": "ada@gmail.com", "password": password}
        assert TestClient(main.app).post("/api/auth/login", json=login).status_code == 401


def test_the_invite_code_still_counts(google, mocker):
    mocker.patch.object(settings, "invite_code", "friends")
    client, address = google()
    assert address.endswith("/#google=invite") and _who(client) is None
    wrong = {"signing_up": True, "invite_code": "nope"}
    assert client.post(START, json=wrong).status_code == 403
    client, _ = google(form={"signing_up": True, "invite_code": "friends"})
    assert _who(client) == "ada@gmail.com"
    mocker.patch.object(settings, "invite_code", "changed")
    assert _who(google()[0]) == "ada@gmail.com"  # only new people need it


def test_the_real_owner_takes_over_an_account_made_with_their_gmail(google, sign_up):
    stranger = sign_up(email="ada@gmail.com")
    owner, _ = google()
    assert _who(owner) == "ada@gmail.com" and _who(stranger) is None
    login = {"email": "ada@gmail.com", "password": "correct horse"}
    assert TestClient(main.app).post("/api/auth/login", json=login).status_code == 401


def test_google_does_not_open_accounts_for_addresses_it_does_not_run(google, sign_up):
    member = sign_up(email="ada@yahoo.com")
    visitor, address = google(email="ada@yahoo.com")
    assert address.endswith("/#google=email")
    assert _who(visitor) is None and _who(member) == "ada@yahoo.com"
    owner, _ = google(email="ada@yahoo.com", hd="yahoo.com")
    assert _who(owner) == "ada@yahoo.com"


@pytest.mark.parametrize(
    "claims",
    [{"aud": "another-app"}, {"iss": "https://evil.example"}, {"exp": 1}, {"nonce": "old"}, {"email_verified": False}],
)
def test_answers_that_are_not_for_us_are_refused(google, claims):
    client, address = google(**claims)
    assert "/#google=" in address and _who(client) is None


def test_someone_elses_trip_cannot_be_finished_here(google):
    client, address = google(state="stolen")
    assert address.endswith("/#google=failed") and _who(client) is None
    fresh = TestClient(main.app).get(CALLBACK, params={"code": "x", "state": "y"}, follow_redirects=False)
    assert fresh.headers["location"].endswith("/#google=failed")


def test_changing_your_mind_at_google(google):
    client = TestClient(main.app)
    state = parse_qs(urlparse(client.post(START, json={}).json()["url"]).query)["state"][0]
    back = client.get(CALLBACK, params={"error": "access_denied", "state": state}, follow_redirects=False)
    assert back.headers["location"].endswith("/#google=cancelled")


def test_the_live_site_uses_its_own_address(google, mocker):
    mocker.patch.object(settings, "app_env", "production")
    mocker.patch.object(settings, "app_url", "https://tweetaudit.app")
    client = TestClient(main.app, base_url="https://tweetaudit.app")
    reply = client.post(START, json={}, headers={"x-forwarded-proto": "https"})
    assert "redirect_uri=https%3A%2F%2Ftweetaudit.app%2Fapi%2Fauth%2Fgoogle%2Fcallback" in reply.json()["url"]
    assert "secure" in reply.headers["set-cookie"].lower()
