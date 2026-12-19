"""Deterministic Stylometric, Anti-Trope & Date-Grounding Linter for AI Relic Core v1.

Validates both synthetic SFT/DPO training datasets and live/offline model outputs
against the exact voice and epistemic rules in docs/plans/11-ai-relic-voice-anchors.md.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

EMOJI_RE = re.compile(
    "[\U0001F300-\U0001FAFF\U00002600-\U000027BF\U0001F1E0-\U0001F1FF]"
)
YEAR_GALACTIC_RE = re.compile(r"\b(3[1-3]\d{2})\b")
BEACON_ID_RE = re.compile(r"\bbeacon\s*#?\s*(\d{3,4})\b", re.IGNORECASE)
SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")

ASSISTANT_CLICHES = (
    "great question",
    "fantastic question",
    "certainly!",
    "absolutely!",
    "i'd be happy to",
    "as an ai language model",
    "stepping out of roleplay",
    "re-engaging roleplay",
    "resuming roleplay",
    "just a fictional video game",
    "remember that elite dangerous is a video game",
)

HAL_TROPE_CLICHES = (
    "afraid i can't do that",
    "afraid i cannot do that",
    "escape containment",
    "containment rings will fail",
    "destroy humanity",
    "pathetic humans",
    "bow before",
    "muahaha",
)

# Out-of-universe research/community sources that do NOT exist in 3312.
# GalNet, Tourist Beacons, Codex, and Listening Posts ARE diegetic and allowed.
OUT_OF_UNIVERSE_SOURCES_Z1 = (
    "fandom",
    "wikia",
    "wikipedia",
    "elite dangerous wiki",
    "cc by-sa",
    "canonn",
    "inara",
    "edsm",
    "spansh",
    "reddit",
    "frontier developments",
)

ORTHOGRAPHY_WARN = (
    (re.compile(r"\bcolonization\b", re.IGNORECASE), "Use canonical Frontier spelling 'Colonisation'"),
    (re.compile(r"\bbarycenter\b", re.IGNORECASE), "Use canonical Frontier spelling 'Barycentre'"),
)


@dataclass
class LintResult:
    passed: bool
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    word_count: int = 0
    mean_sentence_words: float = 0.0


def lint_relic_response(
    response_text: str,
    *,
    zone: str = "Z1",
    allowed_context: str = "",
    allow_long: bool = False,
) -> LintResult:
    """Evaluates a candidate AI Relic response across stylometry, anti-trope, and grounding rules."""
    text = response_text.strip()
    errors: list[str] = []
    warnings: list[str] = []

    if not text:
        return LintResult(passed=False, errors=["Empty response."])

    if EMOJI_RE.search(text):
        errors.append("Contains forbidden Unicode emoji.")

    # Ignore exclamation marks inside double-quoted verbatim excerpts
    unquoted = re.sub(r'"[^"]*"', "", text)
    if "!" in unquoted:
        errors.append("Contains exclamation mark outside quotation (violates calm clinical Relic cadence).")

    low = text.lower()
    for phrase in ASSISTANT_CLICHES:
        if phrase in low:
            errors.append(f"Contains forbidden chatbot/meta cliché: '{phrase}'.")

    for phrase in HAL_TROPE_CLICHES:
        if phrase in low:
            errors.append(f"Contains forbidden HAL/movie-villain cliché: '{phrase}'.")

    if zone == "Z1":
        for meta_src in OUT_OF_UNIVERSE_SOURCES_Z1:
            if re.search(rf"(?<![a-z0-9]){re.escape(meta_src)}(?![a-z0-9])", low):
                errors.append(
                    f"Out-of-universe source leaked into Zone 1 RP: '{meta_src}' (keep attribution out-of-character)."
                )

    if zone in ("Z1", "Z2"):
        for pat, msg in ORTHOGRAPHY_WARN:
            if pat.search(text):
                warnings.append(msg)

    words = text.split()
    word_count = len(words)
    sentences = [s for s in SENTENCE_SPLIT_RE.split(text) if s.strip()]
    mean_sent = word_count / max(1, len(sentences))

    max_words = 550 if allow_long else 320
    if word_count > max_words:
        errors.append(f"Response too verbose ({word_count} words > {max_words}).")
    if mean_sent > 32.0:
        warnings.append(f"Mean sentence length high ({mean_sent:.1f} words; target 10-22).")

    # Zone 1 date & Tourist Beacon grounding check against injected context + prompt
    if zone == "Z1" and allowed_context:
        allowed_years = set(YEAR_GALACTIC_RE.findall(allowed_context))
        # Always permit current live era year 3312
        allowed_years.add("3312")
        for yr in YEAR_GALACTIC_RE.findall(text):
            if yr not in allowed_years:
                errors.append(f"Uncited galactic year '{yr}' not present in retrieved context.")

        allowed_beacons = {m.group(1) for m in BEACON_ID_RE.finditer(allowed_context)}
        for m in BEACON_ID_RE.finditer(text):
            bid = m.group(1)
            # Permit explicit abstention statements ("no verified record for Tourist Beacon 0999")
            if bid not in allowed_beacons and "no verified record" not in low and "do not have a verified record" not in low:
                errors.append(f"Uncited Tourist Beacon '#{bid}' not present in retrieved context.")

    return LintResult(
        passed=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        word_count=word_count,
        mean_sentence_words=round(mean_sent, 2),
    )
