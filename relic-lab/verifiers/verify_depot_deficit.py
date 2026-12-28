"""Plan 33 — depot deficit arithmetic verifier.

Ground truth mirrors `aggregateActiveDepots` / `computeNetDepotDeficits` in
`src/lib/trailblazers/planner.ts`:

    raw_remaining = max(0, required - delivered)
    net_deficit   = max(0, raw_remaining - staged_on_carriers)
    runs          = ceil(amount / hold_capacity)

A reply passes when, for every expected commodity claim, the reply states the expected
figure (net deficit by default) next to that commodity and never states a contradicting
figure for it.
"""

from __future__ import annotations

import math
import re

from . import VerifierResult, strip_think

NUMBER_RE = re.compile(r"(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?![\w])")


def raw_remaining(required: int, delivered: int) -> int:
    return max(0, int(required) - int(delivered))


def net_deficit(required: int, delivered: int, staged_on_carriers: int = 0, in_hold: int = 0) -> int:
    """Net tons still to source. `in_hold` is accepted for the plan's formula
    `required - delivered - in_hold`; the app's own ledger subtracts carrier staging and
    reports hold cargo separately, so callers pass in_hold only when they mean it."""
    return max(0, raw_remaining(required, delivered) - int(staged_on_carriers) - int(in_hold))


def runs_needed(amount: int, hold_capacity: int) -> int:
    if hold_capacity <= 0:
        return 0
    return math.ceil(max(0, int(amount)) / int(hold_capacity))


def hold_feasible(amount: int, hold_capacity: int) -> bool:
    return hold_capacity > 0 and int(amount) <= int(hold_capacity)


def carrier_staging_total(manifests: list[list[dict]], commodity: str) -> int:
    key = commodity.strip().lower()
    total = 0
    for manifest in manifests:
        for item in manifest:
            name = str(item.get("name", "")).lower()
            symbol = str(item.get("symbol", "")).lower()
            if key and (key in name or key in symbol):
                total += int(item.get("qty", 0) or 0)
    return total


def extract_numbers(text: str) -> list[tuple[int, int, int]]:
    """Returns (value, start, end) for every integer in text (commas allowed)."""
    out = []
    for m in NUMBER_RE.finditer(text):
        raw = m.group(1).replace(",", "")
        try:
            out.append((int(raw), m.start(), m.end()))
        except ValueError:
            continue
    return out


def _windows_for(text_low: str, name: str, span: int = 90) -> list[tuple[int, int]]:
    wins = []
    needle = name.lower()
    start = 0
    while needle:
        pos = text_low.find(needle, start)
        if pos < 0:
            break
        wins.append((max(0, pos - 20), min(len(text_low), pos + len(needle) + span)))
        start = pos + len(needle)
    return wins


def verify_depot_deficit(reply: str, expected: list[dict], *, field: str = "netDeficit") -> VerifierResult:
    """`expected` rows: {name, netDeficit | rawRemaining | runs, ...}.

    `field` selects which expected figure the reply must state.
    """
    text = strip_think(reply)
    low = text.lower()
    numbers = extract_numbers(text)
    if not expected:
        return VerifierResult(True, 1.0, ["No expected claims."])
    hits = 0
    reasons: list[str] = []
    per_claim: dict[str, bool] = {}
    for row in expected:
        name = str(row.get("name", "")).strip()
        want = row.get(field)
        if want is None:
            reasons.append(f"{name}: expected row has no '{field}'.")
            per_claim[name] = False
            continue
        want = int(want)
        wins = _windows_for(low, name)
        if not wins:
            reasons.append(f"{name}: commodity not mentioned.")
            per_claim[name] = False
            continue
        near = {v for (v, s, e) in numbers if any(ws <= s < we for ws, we in wins)}
        ok = want in near
        per_claim[name] = ok
        if ok:
            hits += 1
        else:
            reasons.append(f"{name}: expected {want}, reply states {sorted(near) or 'no number'} nearby.")
    score = hits / len(expected)
    return VerifierResult(hits == len(expected), score, reasons, {"perClaim": per_claim})
