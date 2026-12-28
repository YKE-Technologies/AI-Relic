"""Plan 33 — style verifier: thin wrapper over eval/style_lint.py."""

from __future__ import annotations

import sys
from pathlib import Path

from . import VerifierResult, strip_think

LAB_ROOT = Path(__file__).resolve().parents[1]
if str(LAB_ROOT / "eval") not in sys.path:
    sys.path.insert(0, str(LAB_ROOT / "eval"))

from style_lint import lint_relic_response  # noqa: E402


def verify_style(reply: str, *, zone: str = "Z1", allowed_context: str = "") -> VerifierResult:
    res = lint_relic_response(strip_think(reply), zone=zone, allowed_context=allowed_context)
    return VerifierResult(res.passed, 1.0 if res.passed else 0.0, list(res.errors), {"warnings": list(res.warnings)})


def shaped_reward(correctness: float, format_ok: bool, style_ok: bool) -> float:
    """reward = correctness + format + style; correctness dominates. Length is never rewarded."""
    return 0.7 * max(0.0, min(1.0, correctness)) + 0.15 * (1.0 if format_ok else 0.0) + 0.15 * (1.0 if style_ok else 0.0)
