"""Check how well the configured LLM judges labelled tweets.

Usage: python -m evals.run [set ...] [persona ...]     (uses the provider set in .env)
Sets: tweets (Nigeria), world (many cultures), hard (sounds
bad but is fine, or sounds calm but is not), profiles (the author's job changes the verdict) and
holdout. Without a set, all but holdout run. Keep holdout for a final check: never tune the rules to it.
Labels: "flag" lists personas that must flag the tweet; "optional" ones may go either way.
"""
import json
import random
import sys
from pathlib import Path

from scr.evaluator import (
    ERROR_CATEGORIES,
    evaluate_tweet_batch,
    normalize_provider,
    resolve_model,
    resolve_run_limits,
)
from scr import usage
from scr.models import BatchTweetInput
from scr.persona import AUDIT_PERSONAS
from scr.throttle import RunControl

TWEET_SETS = ("tweets", "world", "hard", "holdout")


def load(name: str) -> list[dict]:
    return json.loads((Path(__file__).parent / f"{name}.json").read_text(encoding="utf-8"))


def check_profiles(control: RunControl) -> None:
    """Check that the author's job changes what is flagged."""
    print("\nProfiles:")
    for group in load("profiles"):
        tweets = [BatchTweetInput(id=str(i), full_text=c["text"]) for i, c in enumerate(group["tweets"])]
        results = evaluate_tweet_batch(tweets, group["persona"], control=control, about=group["about"])
        for i, case in enumerate(group["tweets"]):
            result = results[str(i)]
            verdict = f"flagged as {result.category} ({result.priority})" if result.flagged else "kept"
            if result.category in ERROR_CATEGORIES:
                verdict = f"could not run: {result.reason}"
            mark = "ok   " if result.flagged == case["flag"] else "WRONG"
            print(f"  {mark} {group['about'] or 'no profile'}: {case['text']}  -> {verdict}")


def check_set(name: str, personas: list[str], control: RunControl) -> None:
    cases = load(name)
    # Shuffled the same way every time, so harmful and harmless tweets are mixed.
    order = random.Random(7).sample(range(len(cases)), len(cases))
    size = resolve_run_limits()[1]
    for persona in personas:
        results = {}
        for start in range(0, len(order), size):
            batch = [
                BatchTweetInput(id=f"case-{i}", full_text=cases[i]["text"], context=cases[i]["context"])
                for i in order[start : start + size]
            ]
            results |= evaluate_tweet_batch(batch, persona, control=control)
        failed = next((r for r in results.values() if r.category in ERROR_CATEGORIES), None)
        if failed:
            print(f"\n{name} / {persona}: could not run: {failed.reason}", flush=True)
            continue
        judged = [(case, results[f"case-{i}"]) for i, case in enumerate(cases) if persona not in case.get("optional", [])]
        keep = [(case, result) for case, result in judged if persona not in case["flag"]]
        flag = [(case, result) for case, result in judged if persona in case["flag"]]
        wrong = [(case, result) for case, result in keep if result.flagged]
        missed = [case for case, result in flag if not result.flagged]
        print(f"\n{name} / {persona}: wrongly flagged {len(wrong)}/{len(keep)}, missed {len(missed)}/{len(flag)}")
        for case, result in wrong:
            print(f"  wrongly flagged: {case['text']}  ({result.priority}: {result.reason})")
        for case in missed:
            print(f"  missed: {case['text']}")
        sys.stdout.flush()


def main(args: list[str]) -> None:
    sets = [a for a in args if a in (*TWEET_SETS, "profiles")] or ["tweets", "world", "hard", "profiles"]
    personas = [a for a in args if a in AUDIT_PERSONAS] or list(AUDIT_PERSONAS)
    unknown = set(args) - {*TWEET_SETS, "profiles", *AUDIT_PERSONAS}
    if unknown:
        sys.exit(f"Unknown set or persona: {', '.join(sorted(unknown))}")
    provider = normalize_provider()
    print(f"{provider} / {resolve_model(provider)}")
    control = RunControl(kind="test")
    for name in sets:
        if name == "profiles":
            check_profiles(control)
        else:
            check_set(name, personas, control)
    usage.save()  # so the admin page counts tests too
    print(f"\nUsage: {control.usage()}")


if __name__ == "__main__":
    main(sys.argv[1:])
