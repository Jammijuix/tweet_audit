"""Database for accounts, scan totals and usage. Tweets are never stored here."""
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import BigInteger, DateTime, Float, ForeignKey, String, UniqueConstraint, create_engine, inspect, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from scr.config import settings

LOCAL_DATABASE = Path(__file__).resolve().parent.parent / "data" / "tweetaudit.db"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(value: datetime | None) -> str | None:
    """SQLite drops the timezone, and everything saved is UTC, so put it back."""
    if value is None:
        return None
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).isoformat()


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))  # empty for people who use Google
    google_id: Mapped[str | None] = mapped_column(String(64), unique=True, default=None)
    about: Mapped[str] = mapped_column(String(200), default="")  # what they do, in their own words
    is_admin: Mapped[bool] = mapped_column(default=False)
    tweets_used: Mapped[int] = mapped_column(default=0)  # counts towards the allowance
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class LoginSession(Base):
    __tablename__ = "sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PasswordReset(Base):
    __tablename__ = "password_resets"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Scan(Base):
    """Totals of one scan. The flagged tweets themselves stay in the user's browser."""

    __tablename__ = "scans"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    persona: Mapped[str] = mapped_column(String(40))
    about: Mapped[str] = mapped_column(String(200), default="")
    range_start: Mapped[str] = mapped_column(String(10), default="")
    range_end: Mapped[str] = mapped_column(String(10), default="")
    planned: Mapped[int] = mapped_column(default=0)
    audited: Mapped[int] = mapped_column(default=0)
    flagged: Mapped[int] = mapped_column(default=0)
    delete_first: Mapped[int] = mapped_column(default=0)
    failed: Mapped[int] = mapped_column(default=0)
    model: Mapped[str] = mapped_column(String(100), default="")
    api_calls: Mapped[int] = mapped_column(default=0)
    input_tokens: Mapped[int] = mapped_column(default=0)
    output_tokens: Mapped[int] = mapped_column(default=0)
    cost_usd: Mapped[float] = mapped_column(Float, default=0.0)  # models without a known price add 0
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    # Hidden from the user's history. The row stays so the admin totals remain right.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


class AiUsage(Base):
    """What each AI model cost on one day, for everything the app does and not only scans."""

    __tablename__ = "ai_usage"
    __table_args__ = (UniqueConstraint("day", "provider", "model", "kind"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[str] = mapped_column(String(10))
    provider: Mapped[str] = mapped_column(String(20))
    model: Mapped[str] = mapped_column(String(100))
    kind: Mapped[str] = mapped_column(String(10))  # scan, custom, voice or test
    calls: Mapped[int] = mapped_column(default=0)
    input_tokens: Mapped[int] = mapped_column(BigInteger, default=0)
    output_tokens: Mapped[int] = mapped_column(BigInteger, default=0)
    cost_usd: Mapped[float] = mapped_column(Float, default=0.0)
    unpriced_calls: Mapped[int] = mapped_column(default=0)  # the model's price is not in pricing.py


class AiCredit(Base):
    """The balance an admin last copied from an AI company's billing page."""

    __tablename__ = "ai_credit"

    provider: Mapped[str] = mapped_column(String(20), primary_key=True)
    amount_usd: Mapped[float] = mapped_column(Float)
    spent_before: Mapped[float] = mapped_column(Float)  # our own total at that moment
    set_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


_engine: Engine | None = None


def _database_url() -> str:
    url = settings.database_url.strip()
    if url:
        # Hosts give postgres:// or postgresql://; SQLAlchemy also needs the driver's name.
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url.removeprefix(prefix)
        return url
    if settings.is_production:
        raise RuntimeError("DATABASE_URL is missing. Accounts would be lost at every restart without it.")
    LOCAL_DATABASE.parent.mkdir(exist_ok=True)
    return f"sqlite:///{LOCAL_DATABASE}"


def _add_missing_columns(engine: Engine) -> None:
    """create_all only makes new tables, so add columns that older databases lack."""
    for column in (Scan.__table__.c.deleted_at, User.__table__.c.google_id):
        table = column.table.name
        if column.name in {existing["name"] for existing in inspect(engine).get_columns(table)}:
            continue
        kind = column.type.compile(engine.dialect)
        with engine.begin() as db:
            db.execute(text(f"ALTER TABLE {table} ADD COLUMN {column.name} {kind}"))
            if column.unique:
                db.execute(text(f"CREATE UNIQUE INDEX {table}_{column.name}_key ON {table} ({column.name})"))


def _copy_old_usage(engine: Engine) -> None:
    """Databases from before ai_usage only have totals per scan, so start from those."""
    providers = {"gpt-": "openai", "claude": "anthropic", "grok": "grok", "gemini": "gemini"}
    with Session(engine) as db:
        if db.scalar(select(AiUsage.id).limit(1)):
            return
        totals: dict[tuple[str, str], AiUsage] = {}
        for scan in db.scalars(select(Scan).where(Scan.api_calls > 0, Scan.model != "")):
            provider = next((name for start, name in providers.items() if scan.model.startswith(start)), "other")
            row = totals.setdefault(
                (scan.created_at.date().isoformat(), scan.model),
                AiUsage(
                    day=scan.created_at.date().isoformat(), provider=provider, model=scan.model, kind="scan",
                    calls=0, input_tokens=0, output_tokens=0, cost_usd=0.0,
                ),
            )
            row.calls += scan.api_calls
            row.input_tokens += scan.input_tokens
            row.output_tokens += scan.output_tokens
            row.cost_usd += scan.cost_usd
        db.add_all(totals.values())
        db.commit()


def connect(url: str | None = None) -> Engine:
    """Open the database and create any missing tables."""
    global _engine
    # Free Postgres plans sleep when idle, so check a connection before reusing it.
    _engine = create_engine(url or _database_url(), pool_pre_ping=True, pool_recycle=280)
    Base.metadata.create_all(_engine)
    _add_missing_columns(_engine)
    _copy_old_usage(_engine)
    return _engine


def session() -> Session:
    return Session(_engine or connect(), expire_on_commit=False)
