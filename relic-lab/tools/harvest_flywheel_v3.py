"""Plan 33 M33.3 — closed-loop gameplay flywheel curation (local only, human review).

Reads local Nadir transcripts + feedback ratings, joins ratings by turnId, labels outcomes
from later local journal-derived depot deliveries (`depot_contributions` in relic.db, opened
read-only), runs the Plan 33 verifiers and style lint on every candidate, strips account
identifiers and tokens defensively, and writes `work/flywheel_v3/{sft,dpo}_candidates.jsonl`
plus `review_report.md`. Nothing is trained automatically and nothing leaves the device.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import sys
from collections import Counter
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(LAB_ROOT))
sys.path.insert(0, str(LAB_ROOT / "eval"))

from style_lint import lint_relic_response  # noqa: E402
from verifiers.verify_tool_call import find_tool_blocks, verify_tool_call  # noqa: E402

APPDATA_CORE = Path(os.environ.get("APPDATA", "")) / "YTEC" / "AI-Relic"
TRANSCRIPT_DIRS = [APPDATA_CORE / "relic_core" / "transcripts", LAB_ROOT / "work" / "transcripts"]
RELIC_DB = APPDATA_CORE / "relic.db"

SECRET_PATTERNS = [
    re.compile(r"(?i)\b(bearer|token|api[_-]?key|password|secret)\b\s*[:=]?\s*\S+"),
    re.compile(r"\b[A-Fa-f0-9]{32,}\b"),
    re.compile(r"[A-Za-z]:\\Users\\[^\\\s]+"),
    re.compile(r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b"),
]


def redact(text: str) -> str:
    out = text or ""
    for pat in SECRET_PATTERNS:
        out = pat.sub("[redacted]", out)
    return out


def read_jsonl(path: Path) -> list[dict]:
    rows = []
    if not path.exists():
        return rows
    for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = line.strip()
        if line:
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    return rows


def load_turns(dirs: list[Path]) -> tuple[dict[str, dict], dict[str, dict], list[str]]:
    turns: dict[str, dict] = {}
    feedback: dict[str, dict] = {}
    sources: list[str] = []
    for d in dirs:
        if not d.exists():
            continue
        for f in sorted(d.glob("*.jsonl")):
            sources.append(str(f))
            for row in read_jsonl(f):
                tid = row.get("turnId")
                if not tid:
                    continue
                if f.name == "feedback.jsonl":
                    feedback[tid] = row  # latest rating wins
                else:
                    turns[tid] = row
    return turns, feedback, sources


def load_deliveries(db: Path) -> list[dict]:
    if not db.exists():
        return []
    try:
        conn = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
        rows = conn.execute(
            "SELECT commodity_name, amount, timestamp FROM depot_contributions ORDER BY timestamp"
        ).fetchall()
        conn.close()
    except sqlite3.Error:
        return []
    return [{"commodity": r[0], "amount": r[1], "ts": r[2]} for r in rows]


def outcome_label(turn: dict, deliveries: list[dict]) -> str:
    """Links a recommendation to a later delivery of a commodity named in the reply."""
    ts = str(turn.get("ts", ""))
    reply = str(turn.get("reply", "")).lower()
    if not ts:
        return "unknown"
    later = [d for d in deliveries if str(d["ts"]) > ts]
    hits = [d for d in later if d["commodity"] and str(d["commodity"]).lower() in reply]
    if hits:
        return "followed_by_delivery"
    return "no_linked_outcome"


def curate(dirs: list[Path], db: Path, out_dir: Path) -> dict:
    turns, feedback, sources = load_turns(dirs)
    deliveries = load_deliveries(db)
    ratings = Counter()
    sft, dpo, review = [], [], []
    for tid, turn in sorted(turns.items(), key=lambda kv: str(kv[1].get("ts", ""))):
        fb = feedback.get(tid)
        rating = (fb or {}).get("rating", "unrated")
        ratings[rating] += 1
        prompt = redact(str(turn.get("prompt", "")))
        reply = redact(str(turn.get("reply", "")))
        ideal = redact(str((fb or {}).get("idealReply") or "")).strip()
        lint = lint_relic_response(reply, zone="Z2", allowed_context=f"{turn.get('ragContext', '')}\n{prompt}")
        tool_ok = True
        tool_reason = ""
        if find_tool_blocks(reply):
            tv = verify_tool_call(reply)
            tool_ok = tv.passed
            tool_reason = "; ".join(tv.reasons)
        outcome = outcome_label(turn, deliveries)
        candidate = reply if not ideal else ideal
        cand_lint = lint_relic_response(candidate, zone="Z2", allowed_context=prompt) if ideal else lint
        objective_ok = cand_lint.passed and (tool_ok or bool(ideal))
        status = "keep" if objective_ok else "drop"
        if rating == "unrated" and not ideal:
            status = "needs_rating"
        review.append({"turnId": tid, "rating": rating, "lint": "pass" if lint.passed else "fail",
                       "lintErrors": lint.errors, "toolCheck": "pass" if tool_ok else f"fail: {tool_reason}",
                       "outcome": outcome, "idealReply": bool(ideal), "status": status, "prompt": prompt})
        if status != "keep":
            continue
        if rating == "good" or ideal:
            sft.append({"id": f"flywheel_sft_{tid}", "zone": "Z2",
                        "messages": [{"role": "user", "content": prompt}, {"role": "assistant", "content": candidate}]})
        if ideal and rating not in ("good", "unrated"):
            dpo.append({"id": f"flywheel_dpo_{tid}", "category": f"human_{rating}", "zone": "Z2",
                        "prompt": prompt, "chosen": ideal, "rejected": reply})

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "sft_candidates.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in sft), encoding="utf-8")
    (out_dir / "dpo_candidates.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in dpo), encoding="utf-8")
    lines = ["# Nadir Flywheel v3 Review Report (Plan 33)", "",
             "Local only. Every candidate below needs commander review before any training.", "",
             f"- Logged turns: `{len(turns)}`",
             f"- Ratings recorded: `{len(feedback)}`",
             f"- Ratings breakdown: `{dict(ratings)}`",
             f"- Journal delivery events available for outcome labeling: `{len(deliveries)}`",
             f"- SFT candidates: `{len(sft)}`",
             f"- DPO candidates: `{len(dpo)}`",
             f"- Sources: {', '.join(f'`{s}`' for s in sources) or '(none)'}", "",
             "## Candidates", "",
             "| turnId | rating | lint | tool check | outcome | ideal | status | prompt |",
             "|---|---|---|---|---|---|---|---|"]
    for r in review:
        p = r["prompt"].replace("|", "/").replace("\n", " ")[:80]
        lines.append(f"| {r['turnId']} | {r['rating']} | {r['lint']} | {r['toolCheck']} | {r['outcome']} | {'yes' if r['idealReply'] else 'no'} | {r['status']} | {p} |")
    (out_dir / "review_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return {"turns": len(turns), "ratings": len(feedback), "ratingBreakdown": dict(ratings),
            "sft": len(sft), "dpo": len(dpo), "deliveries": len(deliveries)}


def main() -> None:
    ap = argparse.ArgumentParser(description="Plan 33 flywheel v3 harvest")
    ap.add_argument("--out-dir", default=str(LAB_ROOT / "work" / "flywheel_v3"))
    ap.add_argument("--db", default=str(RELIC_DB))
    args = ap.parse_args()
    print(json.dumps(curate(TRANSCRIPT_DIRS, Path(args.db), Path(args.out_dir)), indent=2))


if __name__ == "__main__":
    main()
