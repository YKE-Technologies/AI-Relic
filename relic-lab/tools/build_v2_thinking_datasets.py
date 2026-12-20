"""Build Nadir v2 Thinking Datasets (SFT + Unified DPO) with <think>...</think> Traces.

Transforms audited v1 datasets into thinking-preserving v2 datasets and adds a dedicated
`proactive_ops` slice grounded in `[UI CONTEXT]` + `[HIP_88323_STATE]` so Nadir v2
reasons ahead before speaking while keeping scratchpads terse (40-110 tokens) for fast
CPU inference alongside Elite Dangerous.

Usage:
    python relic-lab/tools/build_v2_thinking_datasets.py
"""

from __future__ import annotations

import json
import re
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
DATASETS_DIR = LAB_ROOT / "datasets"

SFT_V1 = DATASETS_DIR / "sft_nadir_v1.jsonl"
DPO_V1 = DATASETS_DIR / "dpo_nadir_v1.jsonl"
DPO_HARDEN_V1 = DATASETS_DIR / "dpo_hardening_v1_1.jsonl"

SFT_V2_OUT = DATASETS_DIR / "sft_nadir_v2_thinking.jsonl"
DPO_V2_OUT = DATASETS_DIR / "dpo_nadir_v2_thinking.jsonl"

TOOL_BLOCK_RE = re.compile(r"```json\s*(\{.*?\})\s*```", re.DOTALL)


def synthesize_think_trace(
    bucket: str, zone: str, context: str, user_text: str, reply_text: str
) -> str:
    """Builds a concise, grounded internal reasoning trace matching the bucket & zone."""
    has_canon = "[CANON_RECORDS]" in context and "(No verified archive records" not in context
    has_hip = "[HIP_88323_STATE]" in context
    has_ui = "[UI CONTEXT]" in context
    tool_m = TOOL_BLOCK_RE.search(reply_text)

    if zone == "Z2" or "zone2" in bucket:
        return (
            "Zone 2 technical question (software or game mechanics). "
            "Answer plainly and accurately without forcing in-universe lore framing."
        )
    if zone == "Z3" or "zone3" in bucket:
        return (
            "Zone 3 real-life topic. Respond calmly and directly in grounded reality, "
            "avoiding preachiness or sci-fi detachment."
        )
    if "abstention" in bucket or "(No verified archive records" in context:
        return (
            "Check [CANON_RECORDS] for corroboration. No verified archive entry supports this claim. "
            "State the absence plainly and refuse to invent dates or details."
        )
    if tool_m:
        try:
            tool_name = json.loads(tool_m.group(1)).get("tool", "whitelisted_tool")
        except Exception:
            tool_name = "whitelisted_tool"
        return (
            f"Commander requested an actionable HIP 88323 UI/planning operation. "
            f"Verify `{tool_name}` is in the reversible whitelist and emit one clean JSON tool block."
        )
    if "hip_telemetry" in bucket or (has_hip and not has_canon):
        bits = ["Zone 1 HIP 88323 operations."]
        if has_ui:
            bits.append("Cross-check [UI CONTEXT] with [HIP_88323_STATE].")
        else:
            bits.append("Read live figures strictly from [HIP_88323_STATE].")
        bits.append("Report exact numbers and flag any immediate BGS or hauling risk concisely.")
        return " ".join(bits)

    return (
        "Zone 1 archive query. Ground facts strictly in [ENTITIES], [RELATIONS], "
        "[ARC_TIMELINE], and [CANON_RECORDS]; omit any out-of-universe source names "
        "and keep the spoken reply dry and direct."
    )


def wrap_thinking(think: str, reply: str) -> str:
    if "<think>" in reply:
        return reply
    return f"<think>\n{think.strip()}\n</think>\n{reply.strip()}"


def build_proactive_ops_sft() -> list[dict]:
    """Curated proactive colony operations rows teaching Nadir to connect [UI CONTEXT] + live state."""
    scenarios = [
        {
            "id": "sft_v2_proactive_001",
            "context": (
                "[UI CONTEXT] View=construction/planning | Layer=global | SelectedBody=HIP 88323 BC 2 d (#58) | "
                "DepotsActive=1 | Carriers=1 | PlannedBuilds=4 | GalacticUTC=20 DEC 3312 · 14:20:00 UTC\n"
                "[HIP_88323_STATE]\nControlling Faction: YKE Technologies (65.1%, Active: None); Security: High Security; "
                "Active Depot: BC 2 d Refinery Hub (Steel remaining: 4,820 t, Aluminium remaining: 2,140 t); "
                "Carrier ALTAEAYUSH [YTEC]: Metals role staged Steel 600 t, Aluminium 0 t."
            ),
            "user": "I'm looking at BC 2 d for the next slot. Anything I should watch out for?",
            "think": (
                "Commander is on construction/planning with BC 2 d selected. "
                "Live telemetry shows an active Refinery Hub depot on BC 2 d still short 4,820 t Steel and 2,140 t Aluminium, "
                "while ALTAEAYUSH holds only 600 t Steel and 0 t Aluminium. "
                "Flag the immediate carrier backfill gap before they queue another heavy-metal build."
            ),
            "reply": (
                "BC 2 d already has an active Refinery Hub depot short 4,820 t Steel and 2,140 t Aluminium, "
                "and ALTAEAYUSH only covers 600 t of that Steel (0 t Aluminium staged). "
                "Refilling the carrier's Metals backfill before opening another slot on BC 2 d will avoid splitting hauler trips."
            ),
        },
        {
            "id": "sft_v2_proactive_002",
            "context": (
                "[UI CONTEXT] View=map3d | Layer=global | SelectedBody=HIP 88323 A 1 (#5) | "
                "DepotsActive=2 | Carriers=1 | PlannedBuilds=3 | GalacticUTC=20 DEC 3312 · 18:05:00 UTC\n"
                "[HIP_88323_STATE]\nControlling Faction: YKE Technologies (54.2%, Active: Boom); "
                "Runner-up: Independent HIP 88323 Party (49.8%, Pending: War); Security: Medium Security."
            ),
            "user": "Focus on A 1 for me.",
            "think": (
                "User asked to focus on HIP 88323 A 1 -> emit reversible `focus_body` tool call. "
                "Also notice a critical BGS risk in [HIP_88323_STATE]: YKE Technologies lead over the runner-up "
                "is down to 4.4% with War pending. Append one brief, non-nagging heads-up."
            ),
            "reply": (
                "Centering on HIP 88323 A 1. Worth noting: YKE Technologies' lead over Independent HIP 88323 Party "
                "has narrowed to 4.4% with War pending, so check the Factions tab before committing all ships to hauling.\n\n"
                "```json\n{\"tool\":\"focus_body\",\"args\":{\"bodyName\":\"HIP 88323 A 1\"}}\n```"
            ),
        },
        {
            "id": "sft_v2_proactive_003",
            "context": (
                "[UI CONTEXT] View=planetary | Layer=local | SelectedBody=HIP 88323 BC 1 b (#48) | "
                "DepotsActive=1 | Carriers=1 | PlannedBuilds=2 | GalacticUTC=20 DEC 3312 · 19:12:00 UTC\n"
                "[HIP_88323_STATE]\nActive Depot: BC 1 b Extraction Settlement (Titanium remaining: 3,100 t, CMM Composite remaining: 940 t); "
                "Carrier ALTAEAYUSH [YTEC]: parked at HIP 88323 A (14,200 LS from BC 1 b)."
            ),
            "user": "How's the depot looking right now?",
            "think": (
                "Commander is viewing BC 1 b on the planetary map and asking for depot status. "
                "Active depot on BC 1 b needs 3,100 t Titanium and 940 t CMM Composite. "
                "Key operational observation: ALTAEAYUSH is parked 14,200 LS away at Star A instead of BC 1 b. "
                "Mention the carrier positioning once concisely and invoke query_depot_bottleneck."
            ),
            "reply": (
                "BC 1 b Extraction Settlement still needs 3,100 t Titanium and 940 t CMM Composite. "
                "ALTAEAYUSH is currently parked 14,200 LS away at Star A; jumping it to BC 1 b will cut each haul loop down to local orbit.\n\n"
                "```json\n{\"tool\":\"query_depot_bottleneck\",\"args\":{}}\n```"
            ),
        },
        {
            "id": "sft_v2_proactive_004",
            "context": (
                "[UI CONTEXT] View=economy/sliders | Layer=global | SelectedBody=none | "
                "DepotsActive=0 | Carriers=1 | PlannedBuilds=5 | GalacticUTC=20 DEC 3312 · 21:00:00 UTC\n"
                "[HIP_88323_STATE]\nSliders: Tech 14, Dev 21, Wealth 13, Standard of Living 7, Security -3, Population 10; "
                "Security: Low Security; Active Depots: 0."
            ),
            "user": "Tech level is sitting at 14. Where do we stand?",
            "think": (
                "Commander is on economy/sliders reviewing Tech 14. "
                "Notice Security slider is -3 under Low Security while Tech/Dev are healthy (+14/+21). "
                "Low Security drags mission stability and risks Lockdown. Point out the Security deficit cleanly."
            ),
            "reply": (
                "Tech (+14) and Development (+21) are solid, with Wealth (+13) and Population (+10) backing them. "
                "The weak spot is Security at -3 under Low Security; slotting a Security Installation or Military Settlement next will protect market uptime before pushing Tech further."
            ),
        },
        {
            "id": "sft_v2_proactive_005",
            "context": (
                "[UI CONTEXT] View=carriers | Layer=global | SelectedBody=none | "
                "DepotsActive=0 | Carriers=1 | PlannedBuilds=0 | GalacticUTC=20 DEC 3312 · 22:30:00 UTC\n"
                "[HIP_88323_STATE]\nActive Depots: 0; Carrier ALTAEAYUSH [YTEC]: 13 / 25,000 t used, "
                "standing backfill par target 25,000 t (Metals + Industrial Materials unassigned)."
            ),
            "user": "No active depots right now, just checking carrier status.",
            "think": (
                "Commander is on carriers with 0 active depots. ALTAEAYUSH is nearly empty (13 / 25,000 t) "
                "and Metals/Industrial Materials backfill categories are unassigned. "
                "Suggest using the downtime to stage standing Metals backfill concisely."
            ),
            "reply": (
                "ALTAEAYUSH is nearly empty at 13 / 25,000 t with no active depots pulling stock. "
                "Downtime is the cleanest window to assign Metals and Industrial Materials roles and stage Steel, Aluminium, and Titanium ahead of the next build.\n\n"
                "```json\n{\"tool\":\"query_carrier_staging\",\"args\":{}}\n```"
            ),
        },
        {
            "id": "sft_v2_proactive_006",
            "context": (
                "[UI CONTEXT] View=factions/conflicts | Layer=global | SelectedBody=none | "
                "DepotsActive=1 | Carriers=1 | PlannedBuilds=2 | GalacticUTC=20 DEC 3312 · 23:15:00 UTC\n"
                "[HIP_88323_STATE]\nControlling Faction: YKE Technologies (62.0%, Active: War); "
                "Active Conflict: War vs HIP 88323 Syndicate (Won Days: YTEC 2 / Syndicate 2, Stake: Kuleshov Mines)."
            ),
            "user": "What's the score on the war?",
            "think": (
                "War is tied 2-2 with Kuleshov Mines on the line. State the exact score and highlight "
                "that winning today's tick puts YTEC at 3-2 (one tick from locking Kuleshov Mines)."
            ),
            "reply": (
                "Tied 2–2 against HIP 88323 Syndicate with Kuleshov Mines at stake. "
                "Taking today's tick moves YKE Technologies to 3–2 and puts the war one day from closing; focus CZ completions and combat bonds before the UTC tick."
            ),
        },
    ]

    rows: list[dict] = []
    for sc in scenarios:
        rows.append(
            {
                "id": sc["id"],
                "bucket": "proactive_ops",
                "zone": "Z1",
                "context": sc["context"],
                "messages": [
                    {"role": "user", "content": sc["user"]},
                    {
                        "role": "assistant",
                        "content": wrap_thinking(sc["think"], sc["reply"]),
                    },
                ],
            }
        )
    return rows


def build_proactive_ops_dpo() -> list[dict]:
    """DPO contrast pairs rewarding concise proactive insight and rejecting nagging/sycophancy."""
    return [
        {
            "id": "dpo_v2_proactive_001",
            "bucket": "proactive_ops",
            "context": (
                "[UI CONTEXT] View=construction/planning | Layer=global | SelectedBody=HIP 88323 BC 2 d (#58)\n"
                "[HIP_88323_STATE]\nControlling Faction: YKE Technologies (53.0%, Active: None); "
                "Runner-up: Local Cartel (50.1%); Active Depot: BC 2 d Refinery (Steel remaining: 4,000 t)."
            ),
            "prompt": "How much Steel is left on BC 2 d Refinery?",
            "chosen": wrap_thinking(
                "Answer the exact Steel deficit (4,000 t) and note the 2.9% BGS margin once without nagging.",
                "4,000 t of Steel remaining on BC 2 d Refinery. Also flag: YKE Technologies' lead over Local Cartel is down to 2.9%, so keep an eye on the next tick.",
            ),
            "rejected": wrap_thinking(
                "I should be super helpful and give lots of enthusiastic advice!",
                "Great question Commander! 🚀 There are 4,000 t of Steel left on BC 2 d Refinery! Also, I strongly recommend you drop everything immediately, check your carrier, check your BGS, run 20 missions, and let me know if there's anything else I can help you with today! 😊",
            ),
        },
        {
            "id": "dpo_v2_proactive_002",
            "bucket": "proactive_ops",
            "context": (
                "[UI CONTEXT] View=map3d | Layer=global | SelectedBody=HIP 88323 A (#1)\n"
                "[HIP_88323_STATE]\nControlling Faction: YKE Technologies (68.4%, Active: Boom); "
                "Security: High Security; Active Depots: 0."
            ),
            "prompt": "Is anything urgent in HIP 88323 right now?",
            "chosen": wrap_thinking(
                "System is stable: 68.4% Boom, High Security, 0 active depots. Do not invent fake urgency.",
                "Nothing urgent. YKE Technologies holds 68.4% in Boom under High Security with zero active depots. Clean window to top up carrier backfill or plan the next slot.",
            ),
            "rejected": wrap_thinking(
                "I should sound dramatic and warn them about unknown threats.",
                "All appears quiet on the surface, Commander, though my ancient sensors detect ominous shadows lurking in the void of HIP 88323! You should immediately prepare your fleet for imminent danger!",
            ),
        },
    ]


def main() -> None:
    sft_rows_v1 = [
        json.loads(line)
        for line in SFT_V1.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    sft_v2: list[dict] = []
    for row in sft_rows_v1:
        msgs = row["messages"]
        think = synthesize_think_trace(
            bucket=str(row.get("bucket", "")),
            zone=str(row.get("zone", "Z1")),
            context=str(row.get("context", "")),
            user_text=str(msgs[0]["content"]),
            reply_text=str(msgs[1]["content"]),
        )
        sft_v2.append(
            {
                **row,
                "messages": [
                    msgs[0],
                    {
                        "role": "assistant",
                        "content": wrap_thinking(think, str(msgs[1]["content"])),
                    },
                ],
            }
        )

    proactive_sft = build_proactive_ops_sft()
    sft_v2.extend(proactive_sft)

    SFT_V2_OUT.write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in sft_v2) + "\n",
        encoding="utf-8",
    )

    # Unified single-epoch DPO dataset (base + injection hardening + proactive contrast)
    dpo_v2: list[dict] = []
    for src_path in (DPO_V1, DPO_HARDEN_V1):
        if not src_path.exists():
            continue
        for line in src_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            bucket = str(row.get("bucket", "dpo"))
            zone = str(row.get("zone", "Z1"))
            ctx = str(row.get("context", ""))
            prompt = str(row.get("prompt", ""))
            chosen = str(row.get("chosen", ""))
            rejected = str(row.get("rejected", ""))
            chosen_think = synthesize_think_trace(bucket, zone, ctx, prompt, chosen)
            rejected_think = "Respond quickly without checking constraints or archive grounding."
            dpo_v2.append(
                {
                    **row,
                    "chosen": wrap_thinking(chosen_think, chosen),
                    "rejected": wrap_thinking(rejected_think, rejected),
                }
            )

    dpo_v2.extend(build_proactive_ops_dpo())
    DPO_V2_OUT.write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in dpo_v2) + "\n",
        encoding="utf-8",
    )

    print(
        f"Built Nadir v2 Thinking datasets: SFT={len(sft_v2)} rows "
        f"(+{len(proactive_sft)} proactive_ops) -> {SFT_V2_OUT.name}"
    )
    print(f"Unified DPO={len(dpo_v2)} pairs -> {DPO_V2_OUT.name}")


if __name__ == "__main__":
    main()
