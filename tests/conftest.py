import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from scr import accounts, custom, db, gateway, main, usage
from scr.config import settings


@pytest.fixture(autouse=True)
def _own_database(tmp_path, mocker):
    """Never touch the real database or paid services. Set TEST_DATABASE_URL to run the tests on Postgres."""
    for name, value in {"invite_code": "", "user_tweet_limit": 0, "app_env": "development",
                        "llm_provider": "gemini", "llm_backups": "", "llm_api_key": "", "groq_api_key": "", "openai_api_key": "", "brevo_api_key": "", "google_client_id": "", "google_client_secret": "", "email_from": "", "app_url": "", "render_external_url": ""}.items():
        mocker.patch.object(settings, name, value)
    accounts._failed_logins.clear()
    accounts._reset_requests.clear()
    gateway._built_from = None  # every test starts with rested AIs
    usage._waiting.clear()
    custom._requests.clear()
    custom._live_notes.clear()
    engine = db.connect(os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{tmp_path}/test.db")
    db.Base.metadata.drop_all(engine)
    db.Base.metadata.create_all(engine)
    yield
    engine.dispose()


@pytest.fixture
def sign_up():
    """Create an account and return a client logged in as it."""

    def _sign_up(email="ada@example.com", admin=False, **fields):
        client = TestClient(main.app)
        reply = client.post("/api/auth/signup", json={"email": email, "password": "correct horse", **fields})
        assert reply.status_code == 200, reply.text
        if admin:
            with db.session() as s:
                s.execute(update(db.User).where(db.User.email == email).values(is_admin=True))
                s.commit()
        return client

    return _sign_up
