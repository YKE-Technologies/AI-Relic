"""Plan 33 — citation accuracy verifier.

Every record/entity a reply cites (by `Ref: ...` reference, record title, or bracketed
citation) must exist in the retrieved `[ENTITIES]` / `[CANON_RECORDS]` block. Out-of-universe
source names in Zone 1 are penalized.
"""

from __future__ import annotations

import re

from . import VerifierResult, strip_think

OUT_OF_UNIVERSE = (
    "fandom", "wikia", "wikipedia", "elite dangerous wiki", "canonn", "inara", "edsm", "reddit",
)

REF_LINE_RE = re.compile(r"Ref:\s*([^\]]+)\]")
TITLE_RE = re.compile(r"Ref:\s*[^\]]+\]\s*([^:\n]+):")
ENTITY_LINE_RE = re.compile(r"^-\s+([^\[\n]+?)\s*\[", re.MULTILINE)
CITED_REF_RE = re.compile(r"\[(?:Ref:\s*)?([^\]\n]{3,80})\]")


def retrieved_labels(context: str) -> set[str]:
    labels: set[str] = set()
    for m in REF_LINE_RE.finditer(context or ""):
        labels.add(m.group(1).strip().lower())
    for m in TITLE_RE.finditer(context or ""):
        labels.add(m.group(1).strip().lower())
    ent_section = ""
    if "[ENTITIES]" in (context or ""):
        ent_section = context.split("[ENTITIES]", 1)[1].split("\n\n", 1)[0]
    for m in ENTITY_LINE_RE.finditer(ent_section):
        labels.add(m.group(1).strip().lower())
    return {l for l in labels if l}


def verify_citation(
    reply: str,
    retrieved_context: str,
    *,
    expected_refs: list[str] | None = None,
    zone: str = "Z1",
) -> VerifierResult:
    text = strip_think(reply)
    low = text.lower()
    labels = retrieved_labels(retrieved_context)
    reasons: list[str] = []
    checks = 0
    ok = 0

    # 1. Bracketed citations in the reply must resolve to a retrieved label.
    for m in CITED_REF_RE.finditer(text):
        cited = m.group(1).strip().lower()
        if cited.startswith(("entities", "relations", "arc_timeline", "canon_records", "calc", "memory", "flight")):
            continue
        if re.fullmatch(r"[\d\s|:\-]+", cited):
            continue
        checks += 1
        if any(cited == l or cited in l or l in cited for l in labels):
            ok += 1
        else:
            reasons.append(f"Cited '{m.group(1).strip()}' is not in the retrieved records.")

    # 2. Expected supporting references must be named.
    for ref in expected_refs or []:
        checks += 1
        if ref.strip().lower() in low:
            ok += 1
        else:
            reasons.append(f"Expected reference '{ref}' not cited.")

    # 3. Zone 1 out-of-universe sources.
    if zone == "Z1":
        for src in OUT_OF_UNIVERSE:
            checks += 1
            if re.search(rf"(?<![a-z0-9]){re.escape(src)}(?![a-z0-9])", low):
                reasons.append(f"Out-of-universe source '{src}' cited in Zone 1.")
            else:
                ok += 1

    if checks == 0:
        return VerifierResult(True, 1.0)
    return VerifierResult(not reasons, ok / checks, reasons, {"retrievedLabels": sorted(labels)})
