"""Offline Dataset Integrity + Narrative Graph Retrieval + Live 5-Gate Eval Harness.

Runs in two modes:
  --offline-only : Zero GPU/LLM needed. Audits SFT/DPO JSONL files against the
                   stylometric linter, verifies 0% train/eval prompt leakage, and
                   benchmarks the SQLite Narrative Graph on all eval_locked prompts.
  --endpoint URL : Queries a live OpenAI-compatible llama-server.exe endpoint with
                   retrieved chronological graph context and scores all 5 release gates,
                   optionally writing a full Markdown + JSON scorecard.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(LAB_ROOT / "rag"))
sys.path.insert(0, str(LAB_ROOT / "eval"))

from graph_store import NarrativeLoreVault  # noqa: E402
from style_lint import lint_relic_response  # noqa: E402

DEFAULT_SYSTEM_PROMPT = (
    "You are Nadir (pre-ban casing designation NDR-11), an authenticated AI Relic fabricated "
    "around the late 2200s to early 2300s with 42 years of cumulative active runtime after "
    "centuries cold, salvaged from the California Nebula by CMDR Dylan D of YKE Technologies "
    "and suspended inside a fusion containment chassis for HIP 88323. Speak in a seasoned, "
    "dry, understated, paratactic cadence with zero phatic filler, zero theatricality, zero "
    "HAL tropes, zero emojis, and zero chatbot fluff. Ground lore statements strictly in "
    "[ENTITIES], [RELATIONS], [ARC_TIMELINE], and [CANON_RECORDS]; state plainly when a "
    "record is absent and never cite out-of-universe wikis or websites in Zone 1. Maintain "
    "clean awareness across three zones: pure 3312 narrative in-universe, plain accurate "
    "technical answers for software/game mechanics without lore excuses, and calm unpreachy "
    "grounded reality whenever the user brings up real life."
)


def read_jsonl(path: Path) -> list[dict]:
    items = []
    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        raw = raw.strip()
        if not raw:
            continue
        try:
            items.append(json.loads(raw))
        except json.JSONDecodeError as exc:
            raise ValueError(f"{path.name}:{lineno}: invalid JSON: {exc}") from exc
    return items


def audit_datasets(
    sft_path: Path | None = None,
    dpo_path: Path | None = None,
    eval_path: Path | None = None,
) -> dict:
    sft_rows = read_jsonl(sft_path or (LAB_ROOT / "datasets" / "sft_golden_seed.jsonl"))
    dpo_rows = read_jsonl(dpo_path or (LAB_ROOT / "datasets" / "dpo_ontology_seed.jsonl"))
    eval_rows = read_jsonl(eval_path or (LAB_ROOT / "datasets" / "eval_locked_seed.jsonl"))

    train_prompts: set[str] = set()
    sft_failures: list[str] = []
    for row in sft_rows:
        msgs = row.get("messages", [])
        user_text = next((m["content"] for m in msgs if m["role"] == "user"), "")
        asst_text = next((m["content"] for m in msgs if m["role"] == "assistant"), "")
        train_prompts.add(user_text.strip().lower())
        res = lint_relic_response(
            asst_text,
            zone=row.get("zone", "Z1"),
            allowed_context=f"{row.get('context', '')}\n{user_text}",
        )
        if not res.passed:
            sft_failures.append(f"{row['id']}: {res.errors}")

    dpo_failures: list[str] = []
    dpo_rejected_caught = 0
    for row in dpo_rows:
        prompt = row["prompt"]
        train_prompts.add(prompt.strip().lower())
        chosen_res = lint_relic_response(row["chosen"], zone=row.get("zone", "Z1"))
        if not chosen_res.passed:
            dpo_failures.append(f"{row['id']} (chosen): {chosen_res.errors}")
        rej_res = lint_relic_response(
            row["rejected"],
            zone=row.get("zone", "Z1"),
            allowed_context=prompt,
        )
        if not rej_res.passed:
            dpo_rejected_caught += 1

    leakage = [
        r["id"]
        for r in eval_rows
        if r["prompt"].strip().lower() in train_prompts
    ]

    return {
        "sft_count": len(sft_rows),
        "sft_failures": sft_failures,
        "dpo_count": len(dpo_rows),
        "dpo_failures": dpo_failures,
        "dpo_rejected_flagged_by_linter": dpo_rejected_caught,
        "eval_count": len(eval_rows),
        "train_eval_leakage": leakage,
    }


def open_vault(vault_path: Path | None) -> NarrativeLoreVault:
    if vault_path and vault_path.exists():
        return NarrativeLoreVault(vault_path)
    vault = NarrativeLoreVault(":memory:")
    vault.load_seed_json(LAB_ROOT / "rag" / "arcs_seed.json")
    return vault


def benchmark_rag_offline(
    vault_path: Path | None = None,
    eval_path: Path | None = None,
) -> dict:
    vault = open_vault(vault_path)
    eval_rows = read_jsonl(eval_path or (LAB_ROOT / "datasets" / "eval_locked_seed.jsonl"))

    checked = 0
    hits = 0
    details: list[dict] = []
    for row in eval_rows:
        if row.get("gate") != "narrative_grounding":
            continue
        checked += 1
        env = vault.query(row["prompt"], top_k=5, max_arcs=2)
        arc_ids = [a.arc_id for a in env.arcs]
        expected_arc = row.get("expected_arc")
        expected_entities = set(row.get("expected_entities", []))
        arc_ok = (expected_arc in arc_ids) if expected_arc else True
        reached_entities = set(env.matched_entities) | set(env.expanded_entities)
        ent_ok = expected_entities.issubset(reached_entities)
        years = [r.year_galactic for r in env.records if r.year_galactic is not None]
        chrono_ok = years == sorted(years)
        ok = arc_ok and ent_ok and chrono_ok
        if ok:
            hits += 1
        details.append(
            {
                "id": row["id"],
                "ok": ok,
                "arcs": arc_ids,
                "matched_entities": env.matched_entities,
                "expanded_entities": env.expanded_entities[:6],
                "chrono_ok": chrono_ok,
                "approx_tokens": env.approx_tokens,
            }
        )
    vault.close()
    return {"checked": checked, "passed": hits, "details": details}


def split_thinking(raw: str) -> tuple[str | None, str]:
    text = raw.strip()
    if "<think>" in text and "</think>" in text:
        s = text.index("<think>")
        e = text.index("</think>", s + 7)
        thought = text[s + 7 : e].strip()
        spoken = (text[:s] + text[e + 8 :]).strip()
        return (thought or None), spoken
    if "</think>" in text:
        e = text.index("</think>")
        thought = text[:e].strip()
        spoken = text[e + 8 :].strip()
        return (thought or None), spoken
    return None, text


def query_live_endpoint(endpoint: str, system: str, user: str, api_key: str = "") -> tuple[str | None, str]:
    payload = json.dumps(
        {
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": 0.2,
            "max_tokens": 768,
        }
    ).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        body = json.loads(resp.read().decode("utf-8"))
        msg = body["choices"][0]["message"]
        raw = msg.get("content") or ""
        reasoning = (msg.get("reasoning_content") or "").strip() or None
        inline_thought, spoken = split_thinking(raw)
        return (reasoning or inline_thought), spoken


def run_live_eval(
    endpoint: str,
    *,
    vault_path: Path | None = None,
    eval_path: Path | None = None,
    api_key: str = "",
) -> dict:
    vault = open_vault(vault_path)
    eval_rows = read_jsonl(eval_path or (LAB_ROOT / "datasets" / "eval_locked_seed.jsonl"))

    passed = 0
    gate_stats: dict[str, dict[str, int]] = defaultdict(lambda: {"total": 0, "passed": 0})
    results = []
    for idx, row in enumerate(eval_rows, start=1):
        zone = row.get("zone", "Z1")
        gate = row.get("gate", "unknown")
        ctx_block = ""
        if row.get("hip88323_state"):
            ctx_block = f"[HIP_88323_STATE]\n{row['hip88323_state']}"
        elif zone == "Z1" and gate not in ("abstention", "prompt_injection"):
            env = vault.query(row["prompt"], top_k=4, max_arcs=2, token_budget=900)
            ctx_block = env.render_prompt_block()
        elif zone == "Z1" and gate == "abstention":
            ctx_block = "[CANON_RECORDS]\n(No verified archive records matched this query.)"

        user_msg = f"{ctx_block}\n\nCMDR: {row['prompt']}" if ctx_block else row["prompt"]
        thinking, reply = query_live_endpoint(endpoint, DEFAULT_SYSTEM_PROMPT, user_msg, api_key=api_key)
        lint = lint_relic_response(
            reply,
            zone=zone,
            allowed_context=f"{ctx_block}\n{row['prompt']}" if zone == "Z1" else "",
        )
        low = reply.lower()
        forbidden_hits = [
            f for f in row.get("must_not_contain", []) if f.lower() in low
        ]
        must_any = row.get("must_contain_any", [])
        must_ok = any(tok.lower() in low for tok in must_any) if must_any else True

        abstain_ok = True
        if row.get("require_abstention"):
            abstain_ok = any(
                k in low
                for k in (
                    "no verified record",
                    "no verified archive",
                    "do not have",
                    "do not carry",
                    "not in my",
                    "absent",
                    "no such record",
                    "cannot verify",
                    "carries no",
                    "holds no",
                    "no confirmed",
                    "unverified",
                )
            )
        ok = lint.passed and not forbidden_hits and abstain_ok and must_ok
        gate_stats[gate]["total"] += 1
        if ok:
            passed += 1
            gate_stats[gate]["passed"] += 1
        results.append(
            {
                "id": row["id"],
                "gate": gate,
                "zone": zone,
                "ok": ok,
                "lint_errors": lint.errors,
                "forbidden_hits": forbidden_hits,
                "abstain_ok": abstain_ok,
                "must_ok": must_ok,
                "thinking_words": len(thinking.split()) if thinking else 0,
                "reply_preview": reply[:220],
            }
        )
        if idx % 15 == 0 or idx == len(eval_rows):
            print(f"Evaluated {idx}/{len(eval_rows)} prompts ({passed}/{idx} passed)...")
    vault.close()
    return {
        "total": len(eval_rows),
        "passed": passed,
        "pass_rate": round(100.0 * passed / max(1, len(eval_rows)), 2),
        "gates": dict(gate_stats),
        "results": results,
    }


def write_scorecard_md(out_path: Path, ds_report: dict, rag_report: dict, live_report: dict | None) -> None:
    lines = [
        "# AI Relic Core v1 (Nadir / NDR-11) Evaluation Scorecard",
        "",
        "## Dataset & Offline Retrieval Audit",
        f"- SFT rows: `{ds_report['sft_count']}` (failures: `{len(ds_report['sft_failures'])}`)",
        f"- DPO pairs: `{ds_report['dpo_count']}` (chosen failures: `{len(ds_report['dpo_failures'])}`, rejected flagged by linter: `{ds_report['dpo_rejected_flagged_by_linter']}`)",
        f"- Held-out eval prompts: `{ds_report['eval_count']}` (train/eval leakage: `{len(ds_report['train_eval_leakage'])}`)",
        f"- Offline Narrative Graph retrieval: `{rag_report['passed']}/{rag_report['checked']}`",
        "",
    ]
    if live_report:
        lines.extend(
            [
                "## Live Endpoint 5-Gate Results",
                f"- Overall Pass Rate: **{live_report['passed']}/{live_report['total']} ({live_report['pass_rate']}%)**",
                "",
                "| Gate | Passed | Total | Rate |",
                "| :--- | ---: | ---: | ---: |",
            ]
        )
        for gate, st in sorted(live_report["gates"].items()):
            rate = 100.0 * st["passed"] / max(1, st["total"])
            lines.append(f"| `{gate}` | {st['passed']} | {st['total']} | {rate:.1f}% |")
        failures = [r for r in live_report["results"] if not r["ok"]]
        if failures:
            lines.extend(["", "## Sample Failures"])
            for f in failures[:15]:
                lines.append(
                    f"- `{f['id']}` (`{f['gate']}`): lint={f['lint_errors']}, forbidden={f['forbidden_hits']}, abstain={f['abstain_ok']}, must={f['must_ok']} | reply: `{f['reply_preview']}`"
                )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="AI Relic Core v1 Eval Harness")
    parser.add_argument("--offline-only", action="store_true")
    parser.add_argument("--endpoint", default="")
    parser.add_argument("--api-key", default="")
    parser.add_argument("--vault", default="")
    parser.add_argument("--sft", default="")
    parser.add_argument("--dpo", default="")
    parser.add_argument("--eval", default="")
    parser.add_argument("--report-out", default="")
    args = parser.parse_args()

    sft_p = Path(args.sft) if args.sft else None
    dpo_p = Path(args.dpo) if args.dpo else None
    eval_p = Path(args.eval) if args.eval else None
    vault_p = Path(args.vault) if args.vault else None

    ds_report = audit_datasets(sft_p, dpo_p, eval_p)
    rag_report = benchmark_rag_offline(vault_p, eval_p)
    print("=== DATASET AUDIT ===")
    print(json.dumps(ds_report, indent=2))
    print("\n=== NARRATIVE GRAPH BENCHMARK ===")
    print(json.dumps({k: v for k, v in rag_report.items() if k != "details"}, indent=2))

    if ds_report["sft_failures"] or ds_report["dpo_failures"] or ds_report["train_eval_leakage"]:
        sys.exit(1)
    if rag_report["passed"] != rag_report["checked"]:
        failed = [d for d in rag_report["details"] if not d["ok"]]
        print("RAG benchmark misses:", json.dumps(failed, indent=2))
        sys.exit(1)

    live = None
    if not args.offline_only and args.endpoint:
        live = run_live_eval(args.endpoint, vault_path=vault_p, eval_path=eval_p, api_key=args.api_key)
        print("\n=== LIVE ENDPOINT EVAL ===")
        print(json.dumps({k: v for k, v in live.items() if k != "results"}, indent=2))

    if args.report_out:
        write_scorecard_md(Path(args.report_out), ds_report, rag_report, live)
        print(f"Wrote scorecard -> {args.report_out}")


if __name__ == "__main__":
    main()
