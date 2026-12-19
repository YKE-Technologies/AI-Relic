"""Harvests local Nadir chat transcripts + user feedback into v2 SFT/DPO review bundles.

Reads both:
  - `%APPDATA%/YTEC/AI-Relic/relic_core/transcripts/*.jsonl` (desktop console sessions)
  - `relic-lab/work/transcripts/*.jsonl` (CLI test sessions)

Joins `feedback.jsonl` ratings by `turnId`, runs `style_lint.py` across every reply, and
writes strictly local gitignored outputs under `relic-lab/work/harvested_v2/`:
  - `review_report.md` (flagged turns, lint hits, rating summary)
  - `sft_candidates.jsonl` (`good` replies + user-authored `idealReply` corrections)
  - `dpo_candidates.jsonl` (`idealReply` chosen vs flagged `reply` rejected pairs)
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(LAB_ROOT / "eval"))

from style_lint import lint_relic_response  # noqa: E402

DEFAULT_APPDATA_DIR = (
    Path(os.environ.get("APPDATA", "")) / "YTEC" / "AI-Relic" / "relic_core" / "transcripts"
)
DEFAULT_CLI_DIR = LAB_ROOT / "work" / "transcripts"


def read_jsonl_safe(path: Path) -> list[dict]:
    out: list[dict] = []
    if not path.exists():
        return out
    for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out


def harvest(dirs: list[Path], out_dir: Path) -> dict[str, int]:
    turns: dict[str, dict] = {}
    feedback: dict[str, dict] = {}

    for d in dirs:
        if not d.exists():
            continue
        for f in sorted(d.glob("*.jsonl")):
            rows = read_jsonl_safe(f)
            if f.name == "feedback.jsonl":
                for row in rows:
                    tid = row.get("turnId")
                    if tid:
                        feedback[tid] = row
            else:
                for row in rows:
                    tid = row.get("turnId")
                    if tid:
                        turns[tid] = row

    sft_candidates: list[dict] = []
    dpo_candidates: list[dict] = []
    rating_counts: Counter[str] = Counter()
    lint_fail_turns: list[tuple[dict, list[str]]] = []
    flagged_turns: list[tuple[dict, dict]] = []

    for tid, turn in turns.items():
        fb = feedback.get(tid)
        rating = fb["rating"] if fb else "unrated"
        rating_counts[rating] += 1

        ctx_parts = []
        if turn.get("ragContext"):
            ctx_parts.append(str(turn["ragContext"]))
        if turn.get("hipState"):
            ctx_parts.append(f"[HIP_88323_STATE]\n{turn['hipState']}")
        ctx_full = "\n\n".join(ctx_parts)

        lint = lint_relic_response(
            str(turn.get("reply", "")),
            zone="Z1",
            allowed_context=f"{ctx_full}\n{turn.get('prompt', '')}",
        )
        if not lint.passed:
            lint_fail_turns.append((turn, lint.errors))

        if fb:
            if rating == "good" and lint.passed:
                sft_candidates.append(
                    {
                        "id": f"harvest_sft_{tid}",
                        "zone": "Z1",
                        "context": ctx_full,
                        "messages": [
                            {"role": "user", "content": turn["prompt"]},
                            {"role": "assistant", "content": turn["reply"]},
                        ],
                    }
                )
            elif rating != "good":
                flagged_turns.append((turn, fb))
                ideal = (fb.get("idealReply") or "").strip()
                if ideal:
                    sft_candidates.append(
                        {
                            "id": f"harvest_fix_sft_{tid}",
                            "zone": "Z1",
                            "context": ctx_full,
                            "messages": [
                                {"role": "user", "content": turn["prompt"]},
                                {"role": "assistant", "content": ideal},
                            ],
                        }
                    )
                    dpo_candidates.append(
                        {
                            "id": f"harvest_dpo_{tid}",
                            "category": f"human_{rating}",
                            "zone": "Z1",
                            "prompt": turn["prompt"],
                            "chosen": ideal,
                            "rejected": turn["reply"],
                            "note": fb.get("note"),
                        }
                    )

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "sft_candidates.jsonl").write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in sft_candidates) + ("\n" if sft_candidates else ""),
        encoding="utf-8",
    )
    (out_dir / "dpo_candidates.jsonl").write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in dpo_candidates) + ("\n" if dpo_candidates else ""),
        encoding="utf-8",
    )

    lines = [
        "# Nadir Live Transcript Review Report",
        "",
        f"- Total logged turns: `{len(turns)}`",
        f"- Ratings breakdown: `{dict(rating_counts)}`",
        f"- Automated linter hits: `{len(lint_fail_turns)}`",
        f"- Exported SFT candidates: `{len(sft_candidates)}`",
        f"- Exported DPO contrast pairs: `{len(dpo_candidates)}`",
        "",
    ]
    if flagged_turns:
        lines.append("## Flagged Turns (Needs Review / Ideal Reply)")
        for turn, fb in flagged_turns:
            lines.append(
                f"- `{turn['turnId']}` (`{fb['rating']}`): **Q:** {turn['prompt']} | "
                f"**A:** {turn['reply']} | **Note:** {fb.get('note') or '-'} | "
                f"**Ideal:** {fb.get('idealReply') or '(none yet)'}"
            )
        lines.append("")
    if lint_fail_turns:
        lines.append("## Linter Violations on Logged Replies")
        for turn, errs in lint_fail_turns:
            lines.append(f"- `{turn['turnId']}`: {errs} | **A:** {turn['reply']}")
        lines.append("")

    (out_dir / "review_report.md").write_text("\n".join(lines), encoding="utf-8")
    return {
        "total_turns": len(turns),
        "flagged": len(flagged_turns),
        "lint_hits": len(lint_fail_turns),
        "sft_candidates": len(sft_candidates),
        "dpo_candidates": len(dpo_candidates),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Harvest Nadir transcripts and feedback for v2 training")
    parser.add_argument("--out-dir", default=str(LAB_ROOT / "work" / "harvested_v2"))
    args = parser.parse_args()

    stats = harvest([DEFAULT_APPDATA_DIR, DEFAULT_CLI_DIR], Path(args.out_dir))
    print("Harvest summary:", json.dumps(stats, indent=2))
    print(f"Review report -> {Path(args.out_dir) / 'review_report.md'}")


if __name__ == "__main__":
    main()
