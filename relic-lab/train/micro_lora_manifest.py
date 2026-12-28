"""Plan 34 M34.4 - micro-LoRA manifest + training plan (never trains by itself).

Writes/validates the local adapter manifest consumed by the app
(%APPDATA%/YTEC/AI-Relic/relic_core/adapters/manifest.json):
  {"adapters": [{"specialty", "file", "sha256", "baseModelSha256", "rank", "approved": false, "scorecard"}]}

Default prints the overnight QLoRA plan per specialty from self-play traces. Training,
GGUF adapter conversion, approval, and activation are offline steps with the game closed;
registered adapters always start unapproved.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path

SPECIALTIES = ("colony", "bgs", "lore", "flight", "tools")


def sha256_of_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def default_adapters_dir() -> Path:
    appdata = os.environ.get("APPDATA")
    base = Path(appdata) if appdata else Path(".")
    return base / "YTEC" / "AI-Relic" / "relic_core" / "adapters"


def build_entry(specialty: str, file: Path, base_model_sha: str, rank: int, scorecard: str | None = None) -> dict:
    if specialty not in SPECIALTIES:
        raise ValueError(f"unknown specialty {specialty}")
    if rank not in (8, 16):
        raise ValueError("micro-LoRA rank must be 8 or 16")
    return {
        "specialty": specialty,
        "file": file.name,
        "sha256": sha256_of_file(file),
        "baseModelSha256": base_model_sha.lower(),
        "rank": rank,
        "approved": False,
        "scorecard": scorecard,
    }


def upsert_manifest(manifest_path: Path, entry: dict) -> dict:
    data = {"adapters": []}
    if manifest_path.exists():
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
    adapters = [a for a in data.get("adapters", []) if a.get("specialty") != entry["specialty"]]
    adapters.append(entry)
    data["adapters"] = adapters
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(data, indent=2), encoding="utf-8")
    return data


def training_plan(traces_dir: Path, rank: int = 8) -> list[str]:
    cmds = []
    for s in SPECIALTIES:
        traces = traces_dir / f"sft_selfplay_{s}.jsonl"
        cmds.append(
            f"# {s}: QLoRA rank {rank} on verified self-play traces ({traces.name}), overnight, game closed\n"
            f"python relic-lab/train/train_sft.py --dataset {traces.as_posix()} --lora-rank {rank} --output relic-lab/outputs/micro_lora_{s}"
        )
    return cmds


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--register", help="Adapter GGUF file to register (records SHA-256, approved=false)")
    ap.add_argument("--specialty", choices=SPECIALTIES)
    ap.add_argument("--base-sha", default="")
    ap.add_argument("--rank", type=int, default=8)
    ap.add_argument("--adapters-dir", default=str(default_adapters_dir()))
    ap.add_argument("--traces", default="relic-lab/outputs/self_play")
    args = ap.parse_args(argv)
    if args.register:
        if not args.specialty or not args.base_sha:
            print("--register needs --specialty and --base-sha")
            return 2
        entry = build_entry(args.specialty, Path(args.register), args.base_sha, args.rank)
        data = upsert_manifest(Path(args.adapters_dir) / "manifest.json", entry)
        print(json.dumps(data, indent=2))
        return 0
    print("\n".join(training_plan(Path(args.traces), args.rank)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
