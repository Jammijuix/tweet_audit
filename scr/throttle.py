"""Paces LLM calls so parallel batches stay under a provider's rate limit."""
import threading
import time


class RateGate:
    """Thread-safe token bucket with a shared pause for 429 responses."""

    BURST_SECONDS = 5

    def __init__(self, tokens_per_minute: int = 0):
        self._rate = tokens_per_minute / 60  # 0 means no token pacing
        self._capacity = self._rate * self.BURST_SECONDS
        self._available = self._capacity
        self._updated = time.monotonic()
        self._paused_until = 0.0
        self._lock = threading.Lock()

    def reserve(self, tokens: int) -> float:
        """Claim tokens and return how many seconds the caller must wait before sending."""
        with self._lock:
            now = time.monotonic()
            pause = max(0.0, self._paused_until - now)
            if not self._rate:
                return pause
            self._available = min(self._capacity, self._available + (now - self._updated) * self._rate)
            self._updated = now
            self._available -= tokens
            return max(pause, -self._available / self._rate)

    def pause(self, seconds: float) -> None:
        """Hold back every caller, so one 429 slows the whole run instead of one worker."""
        with self._lock:
            self._paused_until = max(self._paused_until, time.monotonic() + seconds)


class AuditCancelled(Exception):
    """The client paused, stopped or disconnected."""


class RunControl:
    """Shared by all batches of one audit run."""

    def __init__(self, tokens_per_minute: int = 0):
        self.gate = RateGate(tokens_per_minute)
        self.cancelled = threading.Event()

    def wait(self, seconds: float) -> None:
        if self.cancelled.wait(max(0.0, seconds)):
            raise AuditCancelled()

    def before_request(self, estimated_tokens: int) -> None:
        self.wait(self.gate.reserve(estimated_tokens))

    def rate_limited(self, seconds: float) -> None:
        self.gate.pause(seconds)
        self.wait(seconds)
