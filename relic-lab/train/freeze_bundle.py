"""Stage 5: Freezes Nadir v1 release artifacts + SHA-256 manifest + MODEL_CARD.md.

Bundles the quantized GGUF, SQLite Narrative Lore Vault, GBNF grammar, out-of-character
CC BY-SA 3.0 wiki attribution, SVD audit, and 5-gate evaluation scorecard into a single
checksummed release folder (`D:/AI-Relic-Cache/outputs/nadir-v1` by default) and mirrors
the lightweight metadata/scorecard reports into `relic-lab/outputs/nadir-v1/`.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import shutil
from pathlib import Path


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        while True:
            chunk = fh.read(1 << 20)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description="Freeze Nadir v1 release bundle and MODEL_CARD.md")
    parser.add_argument("--out-dir", default="D:/AI-Relic-Cache/outputs/nadir-v1")
    parser.add_argument("--repo-reports-dir", default="relic-lab/outputs/nadir-v1")
    parser.add_argument("--vault", default="relic-lab/work/relic_lore_v1.sqlite")
    parser.add_argument("--grammar", default="relic-lab/configs/relic-grammar.gbnf")
    parser.add_argument("--attribution", default="relic-lab/work/SOURCES_ATTRIBUTION.md")
    parser.add_argument("--llama-server", default="D:/AI-Relic-Cache/llama_cpp/llama-server.exe")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    vault_dst = out_dir / "relic-lore-v1.sqlite"
    grammar_dst = out_dir / "relic-grammar.gbnf"
    attr_dst = out_dir / "SOURCES_ATTRIBUTION.md"

    shutil.copy2(args.vault, vault_dst)
    shutil.copy2(args.grammar, grammar_dst)
    if Path(args.attribution).exists():
        shutil.copy2(args.attribution, attr_dst)

    manifest_path = out_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}

    manifest["frozen_at_utc"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest["vault_file"] = vault_dst.name
    manifest["vault_sha256"] = sha256_file(vault_dst)
    manifest["vault_size_mb"] = round(vault_dst.stat().st_size / (1024 * 1024), 2)
    manifest["grammar_file"] = grammar_dst.name
    manifest["grammar_sha256"] = sha256_file(grammar_dst)
    llama_srv = Path(args.llama_server)
    if llama_srv.exists():
        manifest["llama_server_file"] = llama_srv.name
        manifest["llama_server_sha256"] = sha256_file(llama_srv)

    svd_path = out_dir / "svd_audit.json"
    svd = json.loads(svd_path.read_text(encoding="utf-8")) if svd_path.exists() else None
    scorecard_path = out_dir / "eval_scorecard_v1.md"
    scorecard_text = scorecard_path.read_text(encoding="utf-8") if scorecard_path.exists() else "(Scorecard pending)"

    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    model_card = [
        "# AI Relic Core v1: Nadir (`NDR-11`) Model Card",
        "",
        f"- **Frozen (UTC):** `{manifest['frozen_at_utc']}`",
        f"- **Base Model:** `{manifest.get('base_model', 'unknown')}`",
        f"- **Quantization:** `{manifest.get('quantization', 'Q4_K_M')}` (domain `imatrix` calibrated)",
        f"- **GGUF Artifact:** `{manifest.get('gguf_file', 'n/a')}` (`{manifest.get('gguf_size_mb', 0)} MB`)",
        f"- **GGUF SHA-256:** `{manifest.get('gguf_sha256', 'n/a')}`",
        f"- **Narrative Vault:** `{manifest['vault_file']}` (`{manifest['vault_size_mb']} MB`, SHA-256 `{manifest['vault_sha256']}`)",
        f"- **GBNF Grammar SHA-256:** `{manifest['grammar_sha256']}`",
        f"- **llama-server.exe SHA-256:** `{manifest.get('llama_server_sha256', 'n/a')}`",
        "",
        "## Intended Use & Safety Guardrails",
        "- Dedicated local-only companion intelligence for YKE Technologies' **HIP 88323** (`560182888811`) Trailblazers colony.",
        "- Ships strictly **OFF by default**; binds strictly `127.0.0.1` with a per-session bearer token and pinned SHA-256 checks.",
        "- Tool execution is restricted to five reversible UI/planning helpers (`focus_body`, `set_map_epoch`, `query_depot_bottleneck`, `simulate_slot_plan`, `query_carrier_staging`).",
        "- Zero outbound public telemetry (EDDN, EDSM, Inara, Raven Colonial).",
        "",
    ]
    if svd:
        model_card.extend(
            [
                "## LoRA SVD & Drift Audit",
                f"- Modules audited: `{svd['modules']}` (`r={svd['r']}`, `alpha={svd['alpha']}`)",
                f"- Mean `||dW||_F`: `{svd['mean_frobenius_norm']}` | Max `||dW||_F`: `{svd['max_frobenius_norm']}` | Mean effective rank: `{svd['mean_effective_rank']}/{svd['r']}`",
                "",
            ]
        )

    model_card.extend(
        [
            "## Evaluation Summary",
            scorecard_text.strip(),
            "",
            "## Out-of-Character Attribution & IP Notice",
            "- Outer-narrative entity/timeline structure incorporates summaries compiled from the Elite Dangerous Wiki (Fandom) under **CC BY-SA 3.0**; see `SOURCES_ATTRIBUTION.md` for per-page revision credits.",
            "- Live GalNet dispatches retrieved read-only from Frontier Developments' public feed reside strictly inside the local SQLite retrieval vault (`license_origin = 'frontier_galnet_rag_only'`) and are excluded from neural weight training.",
            "- Elite Dangerous and related marks are property of Frontier Developments plc.",
            "",
        ]
    )

    card_path = out_dir / "MODEL_CARD.md"
    card_path.write_text("\n".join(model_card), encoding="utf-8")

    # Mirror lightweight reports (never the multi-GB GGUF) into relic-lab/outputs/nadir-v1/
    repo_rep = Path(args.repo_reports_dir)
    repo_rep.mkdir(parents=True, exist_ok=True)
    for light in (manifest_path, card_path, scorecard_path, svd_path):
        if light.exists():
            shutil.copy2(light, repo_rep / light.name)

    print(f"Frozen Nadir v1 release bundle -> {out_dir}")
    print(f"Mirrored reports/manifest -> {repo_rep}")


if __name__ == "__main__":
    main()
