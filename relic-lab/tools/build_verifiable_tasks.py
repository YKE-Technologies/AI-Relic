"""Plan 33 M33.1 — synthesize verifiable Nadir tasks with known ground truth.

Writes `datasets/rlvr_tasks_v3.jsonl`. Deterministic for a given --seed. Tasks are checked
for prompt overlap against the frozen `eval_locked_v1.jsonl` and the held-out
`eval_domain_v1.jsonl`; overlapping prompts are dropped so training never sees eval prompts.

Usage (from repo root):
    python relic-lab/tools/build_verifiable_tasks.py --count 240 --seed 33
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(LAB_ROOT))

from verifiers.verify_depot_deficit import net_deficit, raw_remaining, runs_needed  # noqa: E402
from verifiers.verify_slot_math import expected_for_question, load_slot_fixture  # noqa: E402

COMMODITIES = [
    "Steel", "Titanium", "Aluminium", "Copper", "Liquid oxygen", "Water", "Polymers",
    "Ceramic Composites", "Insulating Membrane", "Power Generators", "Computer Components",
    "Medical Diagnostic Equipment", "Food Cartridges", "Fruit and Vegetables", "CMM Composite",
    "Semiconductors", "Superconductors", "Water Purifiers", "Surface Stabilisers", "Building Fabricators",
]
DEPOTS = [
    "Orbital Construction Site: Galilei Dock", "Planetary Construction Site: Tycho Works",
    "Orbital Construction Site: Kepler Anchorage", "Planetary Construction Site: Hadley Yard",
    "Orbital Construction Site: Armstrong Hub", "Planetary Construction Site: Copernicus Depot",
]
HOLD_CAPS = [64, 128, 256, 512, 720, 784]


def norm_prompt(p: str) -> str:
    return " ".join((p or "").lower().split())


def read_prompts(path: Path) -> set[str]:
    out: set[str] = set()
    if not path.exists():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            out.add(norm_prompt(json.loads(line).get("prompt", "")))
        except json.JSONDecodeError:
            continue
    return out


def depot_task(rng: random.Random, idx: int) -> dict:
    depot = rng.choice(DEPOTS)
    names = rng.sample(COMMODITIES, rng.randint(2, 4))
    cap = rng.choice(HOLD_CAPS)
    rows = []
    lines = []
    for n in names:
        required = rng.randint(40, 4000)
        delivered = rng.randint(0, required)
        staged = rng.randint(0, 600) if rng.random() < 0.5 else 0
        in_hold = rng.randint(0, cap) if rng.random() < 0.4 else 0
        raw = raw_remaining(required, delivered)
        net = net_deficit(required, delivered, staged)
        rows.append({
            "name": n, "required": required, "delivered": delivered, "stagedOnCarriers": staged,
            "inHold": in_hold, "rawRemaining": raw, "netDeficit": net,
            "stillToHaulAfterHold": max(0, net - in_hold), "runs": runs_needed(net, cap),
        })
        lines.append(
            f"{n}: required {required} t, delivered {delivered} t, staged on carriers {staged} t, in your hold {in_hold} t"
        )
    prompt = (
        f"At {depot} the manifest reads: " + "; ".join(lines) + f". My hold carries {cap} t. "
        "For each commodity, how many tons are still needed after carrier staging, and how many runs is that?"
    )
    return {"id": f"rlvr_depot_{idx:04d}", "gate": "depot_arithmetic", "prompt": prompt, "shipCap": cap,
            "expected": rows, "field": "netDeficit"}


def slot_task(rng: random.Random, idx: int, entries: list[dict]) -> dict:
    kind = rng.choice(["total", "orbital", "surface", "built", "planned", "era"])
    q: dict = {"kind": kind}
    if kind == "total":
        prompt = "How many construction slots does the Two-Light Accord master blueprint use in total?"
    elif kind in ("orbital", "surface"):
        prompt = f"In the Two-Light Accord blueprint, how many {kind} slots are planned or built?"
    elif kind in ("built", "planned"):
        prompt = f"Across the Two-Light Accord blueprint, how many slots are currently {kind}?"
    else:
        era = rng.randint(0, 4)
        q["era"] = era
        prompt = f"How many slots does Era {era} of the Two-Light Accord blueprint contain?"
    # Paraphrase salt keeps generated prompts distinct without changing the answer.
    prefix = rng.choice(["", "Commander here. ", "Quick check: ", "For the colony ledger, "])
    return {"id": f"rlvr_slot_{idx:04d}", "gate": "slot_math", "prompt": prefix + prompt, "question": q,
            "expectedValue": expected_for_question(q, entries)}


TOOL_SCENARIOS = [
    ("What is the biggest shortage at {depot}?", "query_depot_bottleneck", {"depotName": "{depot}"}),
    ("Show the full manifest for {depot}.", "query_depot_manifest", {"depotName": "{depot}"}),
    ("How much {commodity} is staged on our carriers?", "query_carrier_staging", {"commodity": "{commodity}"}),
    ("Where am I right now and what is in my hold?", "get_flight_status", {}),
    ("Which depots can use what is in my cargo hold?", "match_hold_to_depots", {}),
    ("Focus the map on {body}.", "focus_body", {"bodyName": "{body}"}),
    ("Tell me about {body}.", "lookup_body_or_station", {"name": "{body}"}),
    ("Search the lore archive for {topic}.", "search_lore", {"query": "{topic}"}),
    ("Simulate a {facility} on {body}.", "simulate_slot_plan", {"bodyName": "{body}", "facilityType": "{facility}"}),
    ("Shift the map epoch by {hours} hours.", "set_map_epoch", {"offsetHours": "{hours}"}),
]
BODIES = ["A 2 a", "B 3", "A 6 a", "HIP 88323 A 1", "C 4"]
TOPICS = ["the Guardians", "Raxxla", "the Thargoid war", "Aisling Duval", "the AI ban"]
FACILITIES = ["Refinery Hub", "Industrial Outpost", "Scientific Outpost", "Agricultural Settlement"]


def tool_task(rng: random.Random, idx: int) -> dict:
    template, tool, args = rng.choice(TOOL_SCENARIOS)
    fill = {
        "depot": rng.choice(DEPOTS), "commodity": rng.choice(COMMODITIES), "body": rng.choice(BODIES),
        "topic": rng.choice(TOPICS), "facility": rng.choice(FACILITIES), "hours": rng.choice([-48, -6, 12, 72]),
    }
    prompt = template.format(**fill)
    resolved = {k: (fill[v[1:-1]] if isinstance(v, str) and v.startswith("{") else v) for k, v in args.items()}
    return {"id": f"rlvr_tool_{idx:04d}", "gate": "tool_call_validity", "prompt": prompt,
            "expectedTool": tool, "expectedArgs": resolved}


def build(count: int, seed: int) -> tuple[list[dict], int]:
    rng = random.Random(seed)
    entries = load_slot_fixture()
    rows: list[dict] = []
    for i in range(count):
        pick = i % 3
        if pick == 0:
            rows.append(depot_task(rng, i))
        elif pick == 1:
            rows.append(slot_task(rng, i, entries))
        else:
            rows.append(tool_task(rng, i))
    held = read_prompts(LAB_ROOT / "datasets" / "eval_locked_v1.jsonl") | read_prompts(
        LAB_ROOT / "datasets" / "eval_domain_v1.jsonl"
    )
    seen: set[str] = set()
    kept: list[dict] = []
    dropped = 0
    for r in rows:
        key = norm_prompt(r["prompt"])
        if key in held or key in seen:
            dropped += 1
            continue
        seen.add(key)
        kept.append(r)
    return kept, dropped


def main() -> None:
    ap = argparse.ArgumentParser(description="Build verifiable Nadir RLVR tasks (Plan 33)")
    ap.add_argument("--count", type=int, default=240)
    ap.add_argument("--seed", type=int, default=33)
    ap.add_argument("--out", default=str(LAB_ROOT / "datasets" / "rlvr_tasks_v3.jsonl"))
    args = ap.parse_args()
    rows, dropped = build(args.count, args.seed)
    Path(args.out).write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    print(json.dumps({"written": len(rows), "dropped_overlap_or_duplicate": dropped, "out": args.out}))


if __name__ == "__main__":
    main()
