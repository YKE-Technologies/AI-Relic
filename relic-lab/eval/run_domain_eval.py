"""Plan 33 M33.1 / M33.2a — held-out domain evaluation for Nadir.

Scores `datasets/eval_domain_v1.jsonl` programmatically with `relic-lab/verifiers/` across
gates `slot_math`, `depot_arithmetic`, `tool_call_validity`, `citation_accuracy`, and
`memory_recall`, and benchmarks FTS5-only vs hybrid RRF retrieval on paraphrased lore queries.

Modes:
  --offline-only        dataset integrity + overlap check + retrieval benchmark (no model)
  --responses FILE      score pre-recorded replies ({"id","reply"} JSONL)
  --endpoint URL        query a local OpenAI-compatible llama-server and score replies

Never trains, never uploads, loopback endpoints only.
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
for sub in ("", "rag", "eval"):
    p = str(LAB_ROOT / sub) if sub else str(LAB_ROOT)
    if p not in sys.path:
        sys.path.insert(0, p)

from verifiers.verify_citation import verify_citation  # noqa: E402
from verifiers.verify_depot_deficit import verify_depot_deficit  # noqa: E402
from verifiers.verify_slot_math import verify_slot_math  # noqa: E402
from verifiers.verify_style import verify_style  # noqa: E402
from verifiers.verify_tool_call import verify_tool_call  # noqa: E402

GATES = ("slot_math", "depot_arithmetic", "tool_call_validity", "citation_accuracy", "memory_recall")

PARAPHRASE_QUERIES = [
    ("Which empire-aligned lady is tied to the Duval dynasty?", "aisling"),
    ("ancient alien builders whose ruins are scattered about", "guardian"),
    ("the nebula where the relic was salvaged", "california"),
    ("mysterious legendary planet nobody has found", "raxxla"),
    ("insectoid invaders attacking human space", "thargoid"),
    ("prohibition on artificial minds", "ai"),
]


def read_jsonl(path: Path) -> list[dict]:
    rows = []
    if not path.exists():
        return rows
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            rows.append(json.loads(line))
    return rows


def norm(p: str) -> str:
    return " ".join((p or "").lower().split())


def overlap_report(domain_rows: list[dict]) -> dict:
    locked = {norm(r.get("prompt", "")) for r in read_jsonl(LAB_ROOT / "datasets" / "eval_locked_v1.jsonl")}
    tasks = {norm(r.get("prompt", "")) for r in read_jsonl(LAB_ROOT / "datasets" / "rlvr_tasks_v3.jsonl")}
    dom = [norm(r.get("prompt", "")) for r in domain_rows]
    return {
        "domainRows": len(domain_rows),
        "domainVsLocked": len(set(dom) & locked),
        "domainVsTasks": len(set(dom) & tasks),
        "tasksVsLocked": len(tasks & locked),
        "domainDuplicates": len(dom) - len(set(dom)),
    }


def memory_block(prompt: str, episodes: list[dict], limit: int = 5) -> str:
    """Reference implementation of bounded [MEMORY] recall (lexical overlap ranking)."""
    terms = {t for t in "".join(c if c.isalnum() else " " for c in prompt.lower()).split() if len(t) > 2}
    scored = []
    for i, ep in enumerate(episodes):
        words = set("".join(c if c.isalnum() else " " for c in ep.get("summary", "").lower()).split())
        scored.append((len(terms & words), -i, ep))
    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    chosen = [ep for score, _, ep in scored if score > 0][:limit]
    if not chosen:
        return ""
    return "[MEMORY]\n" + "\n".join(f"- ({ep.get('kind', 'episode')}) {ep.get('summary', '')}" for ep in chosen)


def score_reply(row: dict, reply: str) -> dict:
    gate = row["gate"]
    if gate == "depot_arithmetic":
        res = verify_depot_deficit(reply, row["expected"], field=row.get("field", "netDeficit"))
    elif gate == "slot_math":
        res = verify_slot_math(reply, int(row["expectedValue"]))
    elif gate == "tool_call_validity":
        res = verify_tool_call(reply, row.get("expectedTool"), tool_expected=row.get("toolExpected", True))
    elif gate == "citation_accuracy":
        res = verify_citation(reply, row.get("retrievedContext", ""), expected_refs=row.get("expectedRefs"), zone=row.get("zone", "Z1"))
    elif gate == "memory_recall":
        block = memory_block(row["prompt"], row.get("episodes", []))
        ok = row["expect"].lower() in block.lower()
        return {"passed": ok, "score": 1.0 if ok else 0.0, "reasons": [] if ok else ["Expected memory not recalled."],
                "stylePassed": True, "memoryTokensApprox": len(block) // 3}
    else:
        raise ValueError(f"unknown gate {gate}")
    style = verify_style(reply, zone=row.get("zone", "Z2"))
    out = res.to_dict()
    out["stylePassed"] = style.passed
    return out


def query_endpoint(endpoint: str, prompt: str, context: str = "") -> str:
    if not (endpoint.startswith("http://127.0.0.1") or endpoint.startswith("http://localhost")):
        raise SystemExit("Refusing non-loopback endpoint; Nadir eval stays local.")
    user = f"{context}\n\nCMDR: {prompt}" if context else prompt
    payload = {"model": "ai-relic-nadir", "temperature": 0.2, "max_tokens": 768,
               "messages": [{"role": "user", "content": user}]}
    req = urllib.request.Request(endpoint, data=json.dumps(payload).encode("utf-8"),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    return body["choices"][0]["message"].get("content", "")


def retrieval_benchmark(vault_path: Path) -> dict:
    """FTS5-only vs hybrid (FTS5 + dense hashed vectors, RRF) hit@5 on paraphrased queries."""
    if not vault_path.exists():
        return {"skipped": f"vault not found: {vault_path}"}
    from graph_store import hashed_ngram_embed, unpack_f16_vector, dot_product

    conn = sqlite3.connect(f"file:{vault_path.as_posix()}?mode=ro", uri=True)
    stored = None
    try:
        m = conn.execute("SELECT value FROM vault_meta WHERE key = 'embedder'").fetchone()
        stored = m[0] if m else None
    except sqlite3.OperationalError:
        stored = None
    dense_ok = stored in (None, "hashed_ngram_v1")
    records = conn.execute("SELECT record_id, title, body_text, embedding_f16 FROM lore_records").fetchall()
    results = {"storedEmbedder": stored or "(none recorded; hashed baseline assumed)", "denseCompatible": dense_ok, "queries": []}
    fts_hits = hyb_hits = 0
    for q, needle in PARAPHRASE_QUERIES:
        terms = [t for t in "".join(c if c.isalnum() else " " for c in q.lower()).split() if len(t) >= 2][:16]
        fts = []
        if terms:
            try:
                fts = [r[0] for r in conn.execute(
                    "SELECT r.record_id FROM lore_records_fts f JOIN lore_records r ON r.rowid = f.rowid "
                    "WHERE lore_records_fts MATCH ? ORDER BY bm25(lore_records_fts) ASC LIMIT 25",
                    (" OR ".join(f'"{t}"' for t in terms),))]
            except sqlite3.OperationalError:
                fts = []
        dense = []
        if dense_ok:
            qv = hashed_ngram_embed(q)
            scored = []
            for rid, _, _, blob in records:
                if not blob:
                    continue
                v = unpack_f16_vector(blob)
                if len(v) == len(qv):
                    s = dot_product(qv, v)
                    if s > 0.08:
                        scored.append((s, rid))
            scored.sort(reverse=True)
            dense = [rid for _, rid in scored[:25]]
        fused: dict[str, float] = defaultdict(float)
        for rank, rid in enumerate(fts, start=1):
            fused[rid] += 1.0 / (60 + rank)
        for rank, rid in enumerate(dense, start=1):
            fused[rid] += 1.0 / (60 + rank)
        hybrid = [rid for rid, _ in sorted(fused.items(), key=lambda kv: kv[1], reverse=True)]
        text = {rid: f"{t} {b}".lower() for rid, t, b, _ in records}
        f_hit = any(needle in text.get(r, "") for r in fts[:5])
        h_hit = any(needle in text.get(r, "") for r in hybrid[:5])
        fts_hits += f_hit
        hyb_hits += h_hit
        results["queries"].append({"query": q, "needle": needle, "fts5HitAt5": f_hit, "hybridHitAt5": h_hit})
    n = len(PARAPHRASE_QUERIES)
    results["fts5RecallAt5"] = round(fts_hits / n, 4)
    results["hybridRecallAt5"] = round(hyb_hits / n, 4)
    conn.close()
    return results


def write_scorecard(path: Path, overlap: dict, retrieval: dict, scored: dict | None) -> None:
    lines = ["# Nadir Domain Scorecard (Plan 33)", "",
             "Results are reported per gate. Domain parity is claimed only gate by gate.", "",
             "## Held-out integrity", ""]
    for k, v in overlap.items():
        lines.append(f"- {k}: `{v}`")
    lines += ["", "## Retrieval benchmark (paraphrased lore queries, hit@5)", ""]
    if "skipped" in retrieval:
        lines.append(f"- Skipped: {retrieval['skipped']}")
    else:
        lines.append(f"- Stored embedder: `{retrieval['storedEmbedder']}`")
        lines.append(f"- FTS5-only recall@5: `{retrieval['fts5RecallAt5']}`")
        lines.append(f"- Hybrid RRF recall@5: `{retrieval['hybridRecallAt5']}`")
    lines += ["", "## Domain gates", ""]
    if not scored:
        lines.append("- Not scored (no --responses or --endpoint supplied).")
    else:
        for gate in GATES:
            g = scored.get(gate)
            if g:
                lines.append(f"- `{gate}`: `{g['passed']}/{g['total']}` ({100.0 * g['passed'] / max(1, g['total']):.1f}%)")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description="Plan 33 domain evaluation")
    ap.add_argument("--domain", action="store_true", help="accepted for compatibility; domain scoring is the default")
    ap.add_argument("--offline-only", action="store_true")
    ap.add_argument("--responses", default="")
    ap.add_argument("--endpoint", default="")
    ap.add_argument("--eval", default=str(LAB_ROOT / "datasets" / "eval_domain_v1.jsonl"))
    ap.add_argument("--vault", default=str(LAB_ROOT / "work" / "relic_lore_v1.sqlite"))
    ap.add_argument("--report-out", default=str(LAB_ROOT / "work" / "domain_eval" / "domain_scorecard.md"))
    args = ap.parse_args()

    rows = read_jsonl(Path(args.eval))
    overlap = overlap_report(rows)
    retrieval = retrieval_benchmark(Path(args.vault))
    scored = None
    if not args.offline_only and (args.responses or args.endpoint):
        replies: dict[str, str] = {}
        if args.responses:
            replies = {r["id"]: r.get("reply", "") for r in read_jsonl(Path(args.responses))}
        scored = {}
        details = []
        for row in rows:
            if args.endpoint:
                reply = query_endpoint(args.endpoint, row["prompt"], row.get("retrievedContext", ""))
            else:
                reply = replies.get(row["id"], "")
            res = score_reply(row, reply)
            g = scored.setdefault(row["gate"], {"passed": 0, "total": 0})
            g["total"] += 1
            g["passed"] += 1 if res["passed"] else 0
            details.append({"id": row["id"], "gate": row["gate"], **res})
        Path(args.report_out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.report_out).with_suffix(".json").write_text(json.dumps(details, indent=2), encoding="utf-8")
    write_scorecard(Path(args.report_out), overlap, retrieval, scored)
    print(json.dumps({"overlap": overlap, "retrieval": {k: v for k, v in retrieval.items() if k != "queries"},
                      "gates": scored}, indent=2))
    print(f"Scorecard -> {args.report_out}")


if __name__ == "__main__":
    main()
