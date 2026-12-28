"""Plan 33 M33.1 — objective verifiers for Nadir domain intelligence (pure Python stdlib).

Each verifier returns a `VerifierResult` with `passed`, a `score` in [0, 1], and
human-readable `reasons`. Verifiers check outputs; they never change Nadir's voice.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class VerifierResult:
    passed: bool
    score: float
    reasons: list[str] = field(default_factory=list)
    details: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "passed": self.passed,
            "score": round(self.score, 4),
            "reasons": list(self.reasons),
            "details": dict(self.details),
        }


def strip_think(text: str) -> str:
    """Removes <think>...</think> scratchpads so only the spoken answer is scored."""
    out = text or ""
    while True:
        start = out.find("<think>")
        if start < 0:
            break
        end = out.find("</think>", start)
        if end < 0:
            out = out[:start]
            break
        out = out[:start] + out[end + len("</think>"):]
    return out.strip()
