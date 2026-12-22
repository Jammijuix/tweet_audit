"""Check how well the configured LLM judges labelled tweets.

Usage: python -m evals.run [persona ...]     (uses the provider set in .env)
Labels: "flag" lists personas that must flag the tweet; "optional" ones may go either way.
"""
import json
import sys
from pathlib import Path

from scr.evaluator import ERROR_CATEGORIES, evaluate_tweet_batch, normalize_provider, resolve_model
from scr.models import BatchTweetInput
from scr.persona import AUDIT_PERSONAS
from scr.throttle import RunControl

CASES = json.loads((Path(__file__).parent / "tweets.json").read_text(encoding="utf-8"))


def main(personas: list[str]) -> None:
    provider = normalize_provider()
    print(f"{provider} / {resolve_model(provider)}")
    # Alternate the order so harmful and harmless tweets are mixed.
    order = sorted(range(len(CASES)), key=lambda i: (i * 37) % 101)
    tweets = [
        BatchTweetInput(id=f"case-{i}", full_text=CASES[i]["text"], context=CASES[i]["context"]) for i in order
    ]
    control = RunControl()
    for persona in personas:
        results = evaluate_tweet_batch(tweets, persona, control=control)
        failed = next((r for r in results.values() if r.category in ERROR_CATEGORIES), None)
        if failed:
            print(f"{persona}: could not run: {failed.reason}")
            continue
        wrong, missed, must_keep, must_flag = [], [], 0, 0
        for i, case in enumerate(CASES):
            if persona in case.get("optional", []):
                continue
            result = results[f"case-{i}"]
            if persona in case["flag"]:
                must_flag += 1
                if not result.flagged:
                    missed.append(case["text"])
            else:
                must_keep += 1
                if result.flagged:
                    wrong.append(f"{case['text']}  ({result.reason})")
        print(f"\n{persona}: wrongly flagged {len(wrong)}/{must_keep}, missed {len(missed)}/{must_flag}")
        for text in wrong:
            print(f"  wrongly flagged: {text}")
        for text in missed:
            print(f"  missed: {text}")
    print(f"\nUsage: {control.usage()}")


if __name__ == "__main__":
    main(sys.argv[1:] or list(AUDIT_PERSONAS))
