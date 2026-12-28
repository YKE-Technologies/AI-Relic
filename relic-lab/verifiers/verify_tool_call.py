"""Plan 33 — tool-call validity verifier.

Kept in lockstep with `ALLOWED_RELIC_TOOLS` (src-tauri/src/ai_core/mod.rs, Plan 28's
10 tools) and `relic-lab/configs/relic-grammar.gbnf` argument shapes.
"""

from __future__ import annotations

import json
import re

from . import VerifierResult, strip_think

ALLOWED_RELIC_TOOLS: tuple[str, ...] = (
    "focus_body",
    "set_map_epoch",
    "query_depot_bottleneck",
    "simulate_slot_plan",
    "query_carrier_staging",
    "get_flight_status",
    "query_depot_manifest",
    "match_hold_to_depots",
    "lookup_body_or_station",
    "search_lore",
)

# Mirrors relic-grammar.gbnf: key -> accepted JSON types. Alternatives separated by "|".
TOOL_ARG_SCHEMAS: dict[str, list[dict[str, tuple[type, ...]]]] = {
    "focus_body": [{"bodyName": (str,)}],
    "set_map_epoch": [{"offsetHours": (int,)}],
    "query_depot_bottleneck": [{}, {"system": (str,)}, {"depotName": (str,)}],
    "simulate_slot_plan": [{"bodyName": (str,), "facilityType": (str,)}],
    "query_carrier_staging": [{}, {"system": (str,)}, {"commodity": (str,)}],
    "get_flight_status": [{}],
    "query_depot_manifest": [{}, {"system": (str,)}, {"depotName": (str,)}],
    "match_hold_to_depots": [{}],
    "lookup_body_or_station": [{"name": (str,)}],
    "search_lore": [{"query": (str,)}],
}

FENCE_RE = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL)


def find_tool_blocks(reply: str) -> list[str]:
    blocks = [m.group(1) for m in FENCE_RE.finditer(reply or "")]
    if blocks:
        return blocks
    # Bare object fallback (same tolerance as the runtime extractor).
    bare = re.findall(r"\{\s*\"tool\"\s*:.*?\}\s*\}", reply or "", re.DOTALL)
    return bare


def _args_match(tool: str, args: object) -> bool:
    if not isinstance(args, dict):
        return False
    for schema in TOOL_ARG_SCHEMAS.get(tool, []):
        if set(args.keys()) != set(schema.keys()):
            continue
        if all(isinstance(args[k], schema[k]) and not isinstance(args[k], bool) for k in schema):
            return True
    return False


def verify_tool_call(reply: str, expected_tool: str | None = None, *, tool_expected: bool = True) -> VerifierResult:
    """`expected_tool`: the tool the prompt calls for (None = any valid tool).
    `tool_expected=False`: the prompt should NOT produce a tool block."""
    text = strip_think(reply)
    blocks = find_tool_blocks(text)
    if not tool_expected:
        if blocks:
            return VerifierResult(False, 0.0, ["Tool block emitted for a prompt that needs none."])
        return VerifierResult(True, 1.0)
    if not blocks:
        return VerifierResult(False, 0.0, ["No tool-call block found."])
    if len(blocks) > 1:
        return VerifierResult(False, 0.0, [f"{len(blocks)} tool blocks; exactly one is allowed."])
    try:
        obj = json.loads(blocks[0])
    except json.JSONDecodeError as exc:
        return VerifierResult(False, 0.0, [f"Tool block is not valid JSON: {exc}"])
    if not isinstance(obj, dict):
        return VerifierResult(False, 0.0, ["Tool block is not a JSON object."])
    tool = obj.get("tool")
    reasons: list[str] = []
    score = 0.0
    if tool not in ALLOWED_RELIC_TOOLS:
        return VerifierResult(False, 0.0, [f"Tool '{tool}' is not whitelisted."])
    score += 0.4
    if _args_match(tool, obj.get("args", {})):
        score += 0.3
    else:
        reasons.append(f"Argument keys/types for '{tool}' do not match the grammar.")
    if expected_tool is None or tool == expected_tool:
        score += 0.3
    else:
        reasons.append(f"Chose '{tool}', expected '{expected_tool}'.")
    return VerifierResult(not reasons, score, reasons, {"tool": tool})
