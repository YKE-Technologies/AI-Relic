"""Plan 33 — Trailblazers slot / tier planning verifier.

Fixture `fixtures/two_light_accord_slots.json` is mirrored from
`src/lib/trailblazers/masterPlan.ts` (`TWO_LIGHT_ACCORD_PLAN`, 77 slots:
33 orbital, 44 surface, 14 built, 63 planned).
"""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

from . import VerifierResult, strip_think
from .verify_depot_deficit import extract_numbers

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "two_light_accord_slots.json"


def load_slot_fixture(path: Path | None = None) -> list[dict]:
    return json.loads((path or FIXTURE).read_text(encoding="utf-8"))


def slot_summary(entries: list[dict]) -> dict:
    kinds = Counter(e.get("slotKind") for e in entries)
    status = Counter(e.get("status") for e in entries)
    eras = Counter(str(e.get("era")) for e in entries)
    bodies = Counter(str(e.get("bodyId")) for e in entries)
    return {
        "total": len(entries),
        "orbital": kinds.get("orbital", 0),
        "surface": kinds.get("surface", 0),
        "built": status.get("built", 0),
        "planned": status.get("planned", 0),
        "byEra": dict(sorted(eras.items())),
        "byBody": dict(sorted(bodies.items())),
    }


def expected_for_question(question: dict, entries: list[dict] | None = None) -> int:
    """Resolves a structured slot question to its exact answer."""
    entries = entries if entries is not None else load_slot_fixture()
    kind = question.get("kind")
    if kind == "total":
        return len(entries)
    if kind in ("orbital", "surface"):
        return sum(1 for e in entries if e.get("slotKind") == kind)
    if kind in ("built", "planned"):
        return sum(1 for e in entries if e.get("status") == kind)
    if kind == "era":
        return sum(1 for e in entries if str(e.get("era")) == str(question.get("era")))
    if kind == "body":
        return sum(1 for e in entries if str(e.get("bodyId")) == str(question.get("bodyId")))
    if kind == "facility":
        return sum(1 for e in entries if e.get("facilityKey") == question.get("facilityKey"))
    raise ValueError(f"unknown slot question kind: {kind}")


def verify_slot_math(reply: str, expected_value: int, *, distractors: list[int] | None = None) -> VerifierResult:
    """Passes when the expected integer appears in the reply. If the expected value is
    absent and a known wrong figure (distractor) is present, the reason says so."""
    text = strip_think(reply)
    values = [v for v, _, _ in extract_numbers(text)]
    if int(expected_value) in values:
        return VerifierResult(True, 1.0, [], {"expected": expected_value, "found": values})
    wrong = [d for d in (distractors or []) if d in values]
    reason = f"expected {expected_value}; reply numbers {values or 'none'}"
    if wrong:
        reason += f"; states wrong figure(s) {wrong}"
    return VerifierResult(False, 0.0, [reason], {"expected": expected_value, "found": values})
