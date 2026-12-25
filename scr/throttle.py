"""Paces LLM calls so parallel batches stay under a provider's rate limit."""
import threading
import time

from scr import usage
from scr.pricing import estimate_cost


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

    def delay(self) -> float:
        """Seconds a request made now would wait."""
        with self._lock:
            now = time.monotonic()
            pause = max(0.0, self._paused_until - now)
            if not self._rate:
                return pause
            return max(pause, -(self._available + (now - self._updated) * self._rate) / self._rate)

    def pause(self, seconds: float) -> None:
        """Hold back every caller, so one 429 slows the whole run instead of one worker."""
        with self._lock:
            self._paused_until = max(self._paused_until, time.monotonic() + seconds)


class SharedLimits:
    """Shares the parallel requests between everyone, since they all use the same API keys."""

    def __init__(self):
        self._active = 0
        self._lock = threading.Lock()

    def join(self) -> None:
        with self._lock:
            self._active += 1

    def leave(self) -> None:
        with self._lock:
            self._active -= 1

    def fair_share(self, concurrency: int) -> int:
        """Split the parallel requests evenly between the audits running now."""
        with self._lock:
            return max(1, concurrency // max(1, self._active))


class AuditCancelled(Exception):
    """The client paused, stopped or disconnected."""


class ProviderBusy(Exception):
    """The AI asked us to slow down while another one is free to help."""


class RunControl:
    """Shared by all batches of one audit run."""

    def __init__(self, tokens_per_minute: int = 0, gate: RateGate | None = None, kind: str = "scan"):
        self.kind = kind  # what the money is spent on: scan, custom or test
        self.gate = gate or RateGate(tokens_per_minute)
        self.quick = False  # True when another AI can take over, so retry less and never wait
        self.timeout = 60  # seconds to wait for one reply
        self.models: list[str] = []
        self.cancelled = threading.Event()
        self.slowdowns = 0
        self.api_calls = 0
        self.input_tokens = 0
        self.output_tokens = 0
        self.cost_usd: float | None = 0.0
        self._chars_sent = 0
        self._lock = threading.Lock()

    def estimate_tokens(self, chars: int) -> int:
        """Use the run's real characters-per-token ratio once replies have come in."""
        with self._lock:
            ratio = self._chars_sent / self.input_tokens if self.input_tokens else 3.3
        return int(chars / max(ratio, 1.0)) + 200

    def record_usage(
        self,
        model: str,
        chars: int,
        fresh: int,
        output: int,
        cached: int = 0,
        cache_write: int = 0,
        cost_usd: float | None = None,
        provider: str = "",
    ) -> None:
        if cost_usd is None:
            cost_usd = estimate_cost(model, fresh, cached, cache_write, output)
        with self._lock:
            if model not in self.models:
                self.models.append(model)
            self._chars_sent += chars
            self.input_tokens += fresh + cached + cache_write
            self.output_tokens += output
            if cost_usd is None or self.cost_usd is None:
                self.cost_usd = None  # unknown price: report tokens only
            else:
                self.cost_usd += cost_usd
        if fresh or output or cached or cache_write:
            usage.record(self.kind, provider, model, fresh + cached + cache_write, output, cost_usd)

    def usage(self) -> dict:
        with self._lock:
            return {
                "api_calls": self.api_calls,
                "input_tokens": self.input_tokens,
                "output_tokens": self.output_tokens,
                "cost_usd": self.cost_usd,
            }

    def wait(self, seconds: float) -> None:
        if self.cancelled.wait(max(0.0, seconds)):
            raise AuditCancelled()

    def before_request(self, estimated_tokens: int, gate: RateGate | None = None) -> None:
        self.wait((gate or self.gate).reserve(estimated_tokens))
        with self._lock:
            self.api_calls += 1

    def rate_limited(self, seconds: float, gate: RateGate | None = None) -> None:
        with self._lock:
            self.slowdowns += 1
        (gate or self.gate).pause(seconds)
        self.wait(seconds)


class BatchControl:
    """One batch's link to its run: totals go to the run, and pacing follows the AI doing the work."""

    def __init__(self, run: RunControl, gate: RateGate, quick: bool):
        self.run, self.gate, self.quick = run, gate, quick
        self.timeout = min(run.timeout, 30) if quick else run.timeout
        self.estimate_tokens = run.estimate_tokens
        self.record_usage = run.record_usage
        self.wait = run.wait

    def before_request(self, estimated_tokens: int) -> None:
        self.run.before_request(estimated_tokens, self.gate)

    def rate_limited(self, seconds: float) -> None:
        if self.quick:
            self.gate.pause(seconds)
            raise ProviderBusy()
        self.run.rate_limited(seconds, self.gate)
