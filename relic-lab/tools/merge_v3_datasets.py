"""Plan 33 M33.2a/M33.3 — merge verified + flywheel DPO pairs with base and hardening pairs.

Playbook rule: merge into ONE file and avoid chained sequential DPO passes. Rows whose prompt
appears in eval_locked_v1 or eval_domain_v1 are excluded. Output: datasets/dpo_nadir_v3_merged.jsonl.
"""

from __future__ import annotations

import json
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
DS = LAB_ROOT / "datasets"


def read_jsonl(p: Path) -> list[dict]:
    if not p.exists():
        return []
    return [json.loads(l) for l in p.read_text(encoding="utf-8").splitlines() if l.strip()]


def main() -> None:
    held = {" ".join(r.get("prompt", "").lower().split()) for r in
            read_jsonl(DS / "eval_locked_v1.jsonl") + read_jsonl(DS / "eval_domain_v1.jsonl")}
    sources = [DS / "dpo_nadir_v2_thinking.jsonl", DS / "dpo_hardening_v2_1.jsonl",
               DS / "dpo_nadir_v3_verified.jsonl", LAB_ROOT / "work" / "flywheel_v3" / "dpo_candidates.jsonl"]
    merged, seen, dropped = [], set(), 0
    for src in sources:
        for row in read_jsonl(src):
            key = " ".join(str(row.get("prompt", "")).lower().split())
            if key in held:
                dropped += 1
                continue
            sig = (key, row.get("chosen"), row.get("rejected"))
            if sig in seen:
                continue
            seen.add(sig)
            merged.append(row)
    (DS / "dpo_nadir_v3_merged.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in merged), encoding="utf-8")
    print(json.dumps({"merged": len(merged), "dropped_eval_overlap": dropped}))


if __name__ == "__main__":
    main()
