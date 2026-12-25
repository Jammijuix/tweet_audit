from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    # Provider selection: gemini | groq | grok | openrouter | openai | anthropic | ollama
    llm_provider: str = "gemini"
    llm_api_key: str = ""
    llm_model: str = ""
    llm_base_url: str = ""
    llm_backups: str = ""  # AIs to switch to, in order: "anthropic, openrouter:model@tokens_per_minute"

    # Optional speed overrides (0 or blank = the provider's default in evaluator.py)
    llm_concurrency: int = 0
    llm_batch_size: int = 0
    llm_tokens_per_minute: int = 0
    llm_reasoning_effort: str = ""

    # Provider-specific API keys (loaded from .env or environment)
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    groq_api_key: str = ""
    xai_api_key: str = ""
    openrouter_api_key: str = ""
    openai_api_key: str = ""
    anthropic_api_key: str = ""

    # Accounts. Blank DATABASE_URL uses a local file (data/tweetaudit.db); hosting needs Postgres.
    database_url: str = ""
    app_env: str = "development"
    invite_code: str = ""  # when set, people need it to sign up
    user_tweet_limit: int = 50_000  # tweets each non-admin can audit in total (0 = no limit)

    # "Continue with Google". The button shows once both are set
    google_client_id: str = ""
    google_client_secret: str = ""

    # "Forgot password" emails, sent with Brevo from an address verified there
    brevo_api_key: str = ""
    email_from: str = ""
    app_url: str = ""  # the site's address; Render's own is used when blank
    render_external_url: str = ""

    # Default file path for CLI runner
    archive_file_path: Path = Path("data/tweets.js")

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf_8",
        extra="ignore"
    )

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "production"

    @property
    def site_url(self) -> str:
        return (self.app_url or self.render_external_url or "http://localhost:3000").rstrip("/")


settings = Settings()
    
