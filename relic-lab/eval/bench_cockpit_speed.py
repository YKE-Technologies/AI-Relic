"""Plan 34 M34.1 - cockpit speed baseline harness (measurement only).

Compares an already-running local llama-server with speculative decoding / prefix caching
off vs on. It never launches llama-server, never downloads anything, and refuses to run
while Elite Dangerous is running unless --allow-while-game-running is passed.

Usage (game closed, sidecar started manually with the option under test):
  python relic-lab/eval/bench_cockpit_speed.py --baseline http://127.0.0.1:PORT_A --candidate http://127.0.0.1:PORT_B

Without endpoints it prints the benchmark plan (dry run).
Adoption rule: >= 30 prompts, identical greedy outputs, strictly lower median latency.
"""

from __future__ import annotations

import argparse
import json
import statistics
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parent.parent

PROMPTS = [
    "How much Steel is the depot still short?",
    "Which commodity is the current bottleneck?",
    "Summarise carrier staging for Titanium.",
    "What is my current flight status?",
    "Match my cargo hold to open depots.",
    "Who founded the Empire?",
    "What happened in the California Nebula?",
    "Focus the map on the primary body.",
    "How many orbital slots are planned?",
    "List the planned surface facilities.",
]


def elite_running() -> bool:
    if not sys.platform.startswith("win"):
        return False
    try:
        out = subprocess.run(["tasklist", "/FO", "CSV", "/NH"], capture_output=True, text=True, timeout=15,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout.lower()
    except Exception:
        return False
    return "elitedangerous" in out


def representative_prompts(n: int = 30) -> list[str]:
    return [PROMPTS[i % len(PROMPTS)] + ("" if i < len(PROMPTS) else f" (variant {i // len(PROMPTS)})") for i in range(n)]


def measure(endpoint: str, prompt: str, api_key: str | None) -> dict:
    body = json.dumps({"messages": [{"role": "user", "content": prompt}], "temperature": 0.0, "max_tokens": 256}).encode()
    req = urllib.request.Request(endpoint.rstrip("/") + "/v1/chat/completions", data=body, method="POST")
    req.add_header("Content-Type", "application/json")
    if api_key:
        req.add_header("Authorization", "Bearer " + api_key)
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    elapsed = (time.perf_counter() - t0) * 1000
    msg = data.get("choices", [{}])[0].get("message", {})
    usage = data.get("usage", {})
    timings = data.get("timings", {})
    return {
        "latencyMs": elapsed,
        "output": (msg.get("content") or "").strip(),
        "completionTokens": usage.get("completion_tokens"),
        "predictedPerSecond": timings.get("predicted_per_second"),
        "promptPerSecond": timings.get("prompt_per_second"),
    }


def decide_adoption(baseline: list[dict], candidate: list[dict]) -> dict:
    b = statistics.median([r["latencyMs"] for r in baseline]) if baseline else float("nan")
    c = statistics.median([r["latencyMs"] for r in candidate]) if candidate else float("nan")
    identical = len(baseline) == len(candidate) and all(x["output"] == y["output"] for x, y in zip(baseline, candidate))
    base = {"baselineMedianMs": b, "candidateMedianMs": c, "outputsIdentical": identical}
    if len(baseline) < 30 or len(candidate) < 30:
        return {"adopt": False, "reason": "Need at least 30 prompts per arm.", **base}
    if not identical:
        return {"adopt": False, "reason": "Greedy outputs differ from baseline.", **base}
    if not c < b:
        return {"adopt": False, "reason": "Median latency did not improve.", **base}
    return {"adopt": True, "reason": "Median latency improved with identical outputs.", **base}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--baseline")
    ap.add_argument("--candidate")
    ap.add_argument("--api-key")
    ap.add_argument("--prompts", type=int, default=30)
    ap.add_argument("--allow-while-game-running", action="store_true")
    ap.add_argument("--out", default=str(LAB_ROOT / "outputs" / "bench_cockpit_speed.json"))
    args = ap.parse_args(argv)
    prompts = representative_prompts(max(args.prompts, 1))
    if not args.baseline or not args.candidate:
        print(json.dumps({"dryRun": True, "prompts": len(prompts),
                          "arms": ["speculation off", "ngram-simple", "ngram-map-k", "ngram-mod", "prefix cache --cache-reuse 256"],
                          "note": "Start the sidecar manually for each arm with the game closed, then pass --baseline/--candidate."}, indent=2))
        return 0
    if elite_running() and not args.allow_while_game_running:
        print("Elite Dangerous is running; benchmark refused.")
        return 2
    base = [measure(args.baseline, p, args.api_key) for p in prompts]
    cand = [measure(args.candidate, p, args.api_key) for p in prompts]
    decision = decide_adoption(base, cand)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"baseline": base, "candidate": cand, "decision": decision}, indent=2), encoding="utf-8")
    print(json.dumps(decision, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
