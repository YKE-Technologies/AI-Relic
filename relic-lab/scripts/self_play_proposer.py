"""Plan 34 M34.4 - self-play puzzle proposal, validation, and verified-trace harvest.

Absolute Zero style, but offline and verifier-driven (no online RL on 8 GB):

  1. A proposer (Nadir via the local sidecar, or the built-in template proposer) proposes
     structured Trailblazers / depot / slot / tool-call puzzles.
  2. Well-posedness checks reject malformed, trivial, or duplicate puzzles and keep only
     puzzles inside a difficulty band.
  3. Candidate solutions are scored by Plan 33's deterministic verifiers.
  4. Passing (puzzle, solution) pairs become SFT rows; failed candidates paired with the
     verified reference become DPO rows, written per specialty for micro-LoRA training.

Default mode never contacts a model. --endpoint enables Nadir proposals against an
already-running local sidecar and refuses while Elite Dangerous is running.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import subprocess
import sys
import urllib.request
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(LAB_ROOT))

from verifiers.verify_depot_deficit import net_deficit, runs_needed, verify_depot_deficit  # noqa: E402
from verifiers.verify_slot_math import expected_for_question, load_slot_fixture, verify_slot_math  # noqa: E402
from verifiers.verify_tool_call import ALLOWED_RELIC_TOOLS, verify_tool_call  # noqa: E402

SPECIALTIES = ("colony", "bgs", "lore", "flight", "tools")
COMMODITIES = ("Steel", "Titanium", "Aluminium", "Water", "Liquid oxygen", "Ceramic composites", "Polymers", "Copper")
FENCE = "`" * 3


def elite_running() -> bool:
    if not sys.platform.startswith("win"):
        return False
    try:
        out = subprocess.run(
            ["tasklist", "/FO", "CSV", "/NH"], capture_output=True, text=True, timeout=15,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ).stdout.lower()
    except Exception:
        return False
    return "elitedangerous" in out


def fingerprint(puzzle: dict) -> str:
    core = {k: puzzle.get(k) for k in ("kind", "specialty", "params", "question")}
    return hashlib.sha256(json.dumps(core, sort_keys=True).encode("utf-8")).hexdigest()[:16]


def tool_block(tool: str, args: dict) -> str:
    return FENCE + "json\n" + json.dumps({"tool": tool, "args": args}) + "\n" + FENCE


def template_proposals(seed: int = 34, count: int = 60) -> list[dict]:
    rng = random.Random(seed)
    out: list[dict] = []
    slots = load_slot_fixture()
    for i in range(count):
        pick = i % 3
        if pick == 0:
            name = rng.choice(COMMODITIES)
            required = rng.randint(50, 5000)
            delivered = rng.randint(0, required + 200)
            staged = rng.randint(0, required)
            hold = rng.choice([16, 32, 64, 128, 256, 512, 720, 784])
            out.append({
                "kind": "depot_deficit", "specialty": "colony",
                "params": {"name": name, "required": required, "delivered": delivered, "staged": staged, "hold": hold},
                "question": f"How many tons of {name} are still needed after carrier staging, and how many runs of a {hold} t hold is that?",
            })
        elif pick == 1:
            q = rng.choice([{"kind": "total"}, {"kind": "orbital"}, {"kind": "surface"}, {"kind": "built"}, {"kind": "planned"}])
            label = {"total": "slots in total", "orbital": "orbital slots", "surface": "surface slots",
                     "built": "built slots", "planned": "planned slots"}[q["kind"]]
            out.append({
                "kind": "slot_math", "specialty": "colony", "params": {"question": q, "slotCount": len(slots)},
                "question": f"How many {label} are in the Two-Light Accord plan?",
            })
        else:
            tool, args = rng.choice([
                ("get_flight_status", {}),
                ("match_hold_to_depots", {}),
                ("query_depot_manifest", {"depotName": rng.choice(["Trailblazer Dream", "Trailblazer Faith", "Orbital Depot"])}),
                ("search_lore", {"query": rng.choice(["Thargoids", "Aisling Duval", "California Nebula"])}),
                ("lookup_body_or_station", {"name": rng.choice(["HIP 88323 A", "Jameson Memorial"])}),
            ])
            out.append({
                "kind": "tool_call", "specialty": "tools", "params": {"tool": tool, "args": args},
                "question": f"Commander asks for the action that maps to {tool}. Emit the tool call.",
            })
    return out


def parse_nadir_proposals(text: str) -> list[dict]:
    """Nadir is asked for a JSON array of puzzle objects; tolerate surrounding prose."""
    start, end = text.find("["), text.rfind("]")
    if start < 0 or end <= start:
        return []
    try:
        data = json.loads(text[start:end + 1])
    except json.JSONDecodeError:
        return []
    return [d for d in data if isinstance(d, dict)] if isinstance(data, list) else []


def propose_with_nadir(endpoint: str, api_key: str | None, n: int) -> list[dict]:
    prompt = (
        f"Propose {n} Elite Dangerous colony puzzles as a JSON array. Each item: "
        '{"kind": "depot_deficit"|"slot_math"|"tool_call", "specialty": "colony"|"tools", "params": {...}, "question": "..."}. '
        "depot_deficit params: name, required, delivered, staged, hold (integers). "
        "slot_math params: question {kind: total|orbital|surface|built|planned}. "
        "tool_call params: tool (one whitelisted tool) and args. Vary difficulty."
    )
    body = json.dumps({"messages": [{"role": "user", "content": prompt}], "temperature": 0.8, "max_tokens": 1500}).encode()
    req = urllib.request.Request(endpoint.rstrip("/") + "/v1/chat/completions", data=body, method="POST")
    req.add_header("Content-Type", "application/json")
    if api_key:
        req.add_header("Authorization", "Bearer " + api_key)
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    text = data.get("choices", [{}])[0].get("message", {}).get("content", "")
    return parse_nadir_proposals(text)


def _int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def well_posed(puzzle: dict) -> tuple[bool, str]:
    kind = puzzle.get("kind")
    params = puzzle.get("params")
    if not isinstance(params, dict) or not str(puzzle.get("question", "")).strip():
        return False, "missing params or question"
    if puzzle.get("specialty") not in SPECIALTIES:
        return False, "unknown specialty"
    if kind == "depot_deficit":
        keys = ("required", "delivered", "staged", "hold")
        if not all(_int(params.get(k)) for k in keys) or not str(params.get("name", "")).strip():
            return False, "depot params must be integers plus a commodity name"
        if params["required"] <= 0 or min(params["delivered"], params["staged"]) < 0 or params["hold"] <= 0:
            return False, "depot params out of range"
        return True, ""
    if kind == "slot_math":
        q = params.get("question")
        if not isinstance(q, dict):
            return False, "slot question missing"
        try:
            expected_for_question(q)
        except (ValueError, KeyError):
            return False, "unknown slot question"
        return True, ""
    if kind == "tool_call":
        if params.get("tool") not in ALLOWED_RELIC_TOOLS or not isinstance(params.get("args"), dict):
            return False, "tool not whitelisted or args malformed"
        if not verify_tool_call(tool_block(params["tool"], params["args"]), params["tool"]).passed:
            return False, "tool args do not match the grammar"
        return True, ""
    return False, "unknown puzzle kind"


def difficulty(puzzle: dict) -> str:
    kind, p = puzzle["kind"], puzzle["params"]
    if kind == "depot_deficit":
        steps = 1 + (p["staged"] > 0) + (p["delivered"] > 0) + (p["hold"] < p["required"])
        return "easy" if steps <= 2 else "medium" if steps == 3 else "hard"
    if kind == "slot_math":
        return "easy" if p["question"].get("kind") in ("total", "orbital", "surface") else "medium"
    return "medium"


def filter_puzzles(proposals: list[dict], bands: tuple[str, ...] = ("easy", "medium", "hard")) -> tuple[list[dict], list[dict]]:
    kept, rejected, seen = [], [], set()
    for pz in proposals:
        ok, why = well_posed(pz)
        if not ok:
            rejected.append({**pz, "reject": why})
            continue
        fp = fingerprint(pz)
        if fp in seen:
            rejected.append({**pz, "reject": "duplicate"})
            continue
        band = difficulty(pz)
        if band not in bands:
            rejected.append({**pz, "reject": f"difficulty {band} outside band"})
            continue
        seen.add(fp)
        kept.append({**pz, "fingerprint": fp, "difficulty": band})
    return kept, rejected


def reference_solution(puzzle: dict) -> str:
    kind, p = puzzle["kind"], puzzle["params"]
    if kind == "depot_deficit":
        net = net_deficit(p["required"], p["delivered"], p["staged"])
        return f"{p['name']}: {net} t net remaining, {runs_needed(net, p['hold'])} run(s) at {p['hold']} t per run."
    if kind == "slot_math":
        return f"The plan has {expected_for_question(p['question'])} matching slots."
    return tool_block(p["tool"], p["args"])


def verify_solution(puzzle: dict, solution: str) -> bool:
    kind, p = puzzle["kind"], puzzle["params"]
    if kind == "depot_deficit":
        net = net_deficit(p["required"], p["delivered"], p["staged"])
        return verify_depot_deficit(solution, [{"name": p["name"], "netDeficit": net}]).passed
    if kind == "slot_math":
        return verify_slot_math(solution, expected_for_question(p["question"])).passed
    if kind == "tool_call":
        return verify_tool_call(solution, p["tool"]).passed
    return False


def harvest(puzzles: list[dict], solver=None) -> dict:
    """Scores solutions (reference solver by default, or a callable returning candidate text)."""
    sft, dpo = [], []
    stats = {"verified": 0, "failed": 0}
    for pz in puzzles:
        reference = reference_solution(pz)
        candidates = [solver(pz)] if solver else [reference]
        passed = [c for c in candidates if verify_solution(pz, c)]
        failed = [c for c in candidates if not verify_solution(pz, c)]
        if passed:
            stats["verified"] += 1
            sft.append({"specialty": pz["specialty"], "difficulty": pz["difficulty"], "fingerprint": pz["fingerprint"],
                        "messages": [{"role": "user", "content": pz["question"]}, {"role": "assistant", "content": passed[0]}]})
            if failed:
                dpo.append({"specialty": pz["specialty"], "prompt": pz["question"], "chosen": passed[0], "rejected": failed[0]})
        else:
            stats["failed"] += 1
            if failed and verify_solution(pz, reference):
                dpo.append({"specialty": pz["specialty"], "prompt": pz["question"], "chosen": reference, "rejected": failed[0]})
    return {"sft": sft, "dpo": dpo, "stats": stats}


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--endpoint", help="Local sidecar base URL. Omit for template proposals.")
    ap.add_argument("--api-key", default=None)
    ap.add_argument("--count", type=int, default=60)
    ap.add_argument("--out", default=str(LAB_ROOT / "outputs" / "self_play"))
    args = ap.parse_args(argv)
    if args.endpoint:
        if elite_running():
            print("Elite Dangerous is running; self-play against the sidecar is refused until the game is closed.")
            return 2
        proposals = propose_with_nadir(args.endpoint, args.api_key, args.count)
    else:
        proposals = template_proposals(count=args.count)
    kept, rejected = filter_puzzles(proposals)
    result = harvest(kept)
    out = Path(args.out)
    for specialty in SPECIALTIES:
        rows = [r for r in result["sft"] if r["specialty"] == specialty]
        if rows:
            write_jsonl(out / f"sft_selfplay_{specialty}.jsonl", rows)
    write_jsonl(out / "dpo_selfplay.jsonl", result["dpo"])
    write_jsonl(out / "rejected_proposals.jsonl", rejected)
    print(json.dumps({"proposed": len(proposals), "kept": len(kept), "rejected": len(rejected), **result["stats"],
                      "dpo": len(result["dpo"]), "out": str(out)}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
