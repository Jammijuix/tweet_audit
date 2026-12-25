"""What a web host needs: signs of life during slow scans, quick answers, and one address."""
import json
import time
from pathlib import Path

import pytest
from starlette.testclient import TestClient

from scr import custom, main
from scr.config import settings
from scr.website import Website


@pytest.fixture
def production(mocker):
    mocker.patch.object(settings, "app_env", "production")
    mocker.patch.object(settings, "app_url", "https://tweetaudit.app")


def test_a_slow_ai_does_not_leave_the_connection_silent(sign_up, mocker):
    mocker.patch.object(settings, "llm_provider", "openai")
    mocker.patch.object(settings, "openai_api_key", "key")
    mocker.patch.object(main, "HEARTBEAT_SECONDS", 0.05)

    def slow(batch, *_):
        time.sleep(0.3)
        return {}

    mocker.patch("scr.gateway.check_batch", side_effect=slow)
    body = {"tweets": [{"id": "1", "full_text": "hello there"}], "persona": "corporate", "username": "ada"}
    lines = sign_up().post("/api/audit/stream", json=body).text.split("\n")
    assert lines[:3] == ["", "", ""]
    assert json.loads(lines[-2])["type"] == "done"


def test_a_stuck_ai_gets_an_answer_before_the_host_gives_up(sign_up, mocker):
    mocker.patch.object(settings, "llm_provider", "openai")
    mocker.patch.object(settings, "openai_api_key", "key")
    mocker.patch.object(custom, "MAX_WAIT_SECONDS", 0.1)
    mocker.patch.object(custom, "complete_json", side_effect=lambda *_: time.sleep(0.5))
    started = time.monotonic()
    reply = sign_up().post("/api/custom/rules", json={"text": "old fights"})
    assert reply.status_code == 502 and "busy" in reply.json()["detail"]
    assert time.monotonic() - started < 5


@pytest.mark.parametrize(
    "host, proto, goes_to",
    [
        ("www.tweetaudit.app", "https", "https://tweetaudit.app/a%20b?reset=1"),
        ("www.tweetaudit.app", "http", "https://tweetaudit.app/a%20b?reset=1"),
        ("tweetaudit.app", "http", "https://tweetaudit.app/a%20b?reset=1"),
        ("name-123.herokuapp.com", "http", "https://name-123.herokuapp.com/a%20b?reset=1"),
    ],
)
def test_visitors_end_up_on_the_secure_main_address(sign_up, production, host, proto, goes_to):
    reply = sign_up().get(
        "/a%20b?reset=1", headers={"host": host, "x-forwarded-proto": proto}, follow_redirects=False
    )
    assert reply.status_code == 308 and reply.headers["location"] == goes_to


@pytest.mark.parametrize("host", ["tweetaudit.app", "name-123.herokuapp.com"])
def test_the_right_address_is_left_alone(sign_up, production, host):
    headers = {"host": host, "x-forwarded-proto": "https"}
    assert sign_up().get("/api/health", headers=headers, follow_redirects=False).status_code == 200


def test_heroku_asks_only_for_settings_the_app_reads():
    setup = json.loads((Path(main.__file__).parent.parent / "app.json").read_text())
    assert setup["stack"] == "container"
    assert {name.lower() for name in setup["env"]} <= set(type(settings).model_fields)


def test_only_admins_can_see_which_ai_is_used(sign_up):
    client = sign_up(email="bola@example.com")
    assert client.get("/api/providers").status_code == 403
    client.cookies.clear()
    assert client.get("/api/providers").status_code == 401
    assert sign_up(admin=True).get("/api/providers").status_code == 200


def test_the_website_sends_small_files_and_lets_browsers_keep_them(tmp_path):
    static = tmp_path / "_next" / "static"
    static.mkdir(parents=True)
    (tmp_path / "index.html").write_text("<p>hello</p>" * 500)
    (static / "app.js").write_text("let a = 1;" * 500)
    (static / "face.webp").write_bytes(b"picture" * 500)
    site = TestClient(Website(tmp_path))

    home = site.get("/")
    assert home.headers["content-encoding"] == "gzip" and home.headers["cache-control"] == "no-cache"
    script = site.get("/_next/static/app.js")
    assert script.headers["content-encoding"] == "gzip" and "immutable" in script.headers["cache-control"]
    picture = site.get("/_next/static/face.webp")
    assert "content-encoding" not in picture.headers and "immutable" in picture.headers["cache-control"]


def test_an_unknown_address_shows_the_not_found_page(tmp_path):
    (tmp_path / "404.html").write_text("we can find your old tweets")
    reply = TestClient(Website(tmp_path)).get("/no/such/page")
    assert reply.status_code == 404 and "old tweets" in reply.text


def test_every_page_has_a_short_address(tmp_path):
    (tmp_path / "how-it-works").mkdir()  # Next.js also makes a folder with this name
    (tmp_path / "how-it-works.html").write_text("three steps")
    (tmp_path / "404.html").write_text("not here")
    site = TestClient(Website(tmp_path))
    assert site.get("/how-it-works").text == "three steps"
    assert site.get("/how-it-works/").text == "three steps"
    assert site.get("/how-it-worked").status_code == 404


def test_iphones_can_ask_for_part_of_the_video(tmp_path):
    (tmp_path / "video.mp4").write_bytes(bytes(range(200)) * 20)
    reply = TestClient(Website(tmp_path)).get("/video.mp4", headers={"range": "bytes=0-9"})
    assert reply.status_code == 206 and reply.content == bytes(range(10))
    assert "content-encoding" not in reply.headers
