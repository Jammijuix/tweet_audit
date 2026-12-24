"""Published prices in USD per 1M tokens: (input, cached input, cache write, output). Checked 2026-12-22."""

PRICES: dict[str, tuple[float, float, float, float]] = {
    "gpt-6-luna": (0.10, 0.01, 0.125, 0.50),
    "gpt-6.1-terra": (1.00, 0.05, 1.25, 5.00),
    "gpt-6.2-sol": (2.00, 0.10, 2.50, 10.00),
    "claude-haiku-5-5": (0.10, 0.01, 0.125, 0.50),
    "claude-sonnet-5-6": (2.00, 0.10, 2.50, 10.00),
    "grok-4.3": (1.25, 0.20, 1.25, 2.50),
    "grok-4.20": (1.25, 0.20, 1.25, 2.50),
    "qwen/qwen3.8-27b": (0.80, 0.80, 0.80, 4.00),  # on Groq; OpenRouter reports its own cost
    "gemini-3.5-flash-lite": (0.30, 0.03, 0.30, 2.50),
}

# USD per minute of sound
VOICE_PRICES = {"gpt-transcribe": 0.0045, "gpt-live-transcribe": 0.017, "whisper-large-v3": 0.111 / 60}


def estimate_cost(model: str, fresh: int, cached: int, cache_write: int, output: int) -> float | None:
    """Return the USD cost, or None when the model's price is not listed."""
    price = PRICES.get(model) or next((p for name, p in PRICES.items() if model.startswith(name + "-0")), None)
    if price is None:
        return None
    return (fresh * price[0] + cached * price[1] + cache_write * price[2] + output * price[3]) / 1_000_000
