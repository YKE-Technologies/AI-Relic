"""RTX 3070 8 GB Live VRAM & Headroom Checklist Recorder for Elite Dangerous + AI-Relic.

Samples `nvidia-smi` for a short burst (default 10s) under a labeled in-game scenario
(idle, supercruise, orbital_station, concourse, planetary_surface, settlement_on_foot)
and appends results to `relic-lab/work/vram_checklist.md` so we know exact free VRAM
for 3B-4B inference vs CPU-only offload.
"""

from __future__ import annotations

import argparse
import datetime as dt
import subprocess
import time
from pathlib import Path

OUT_PATH = Path(__file__).resolve().parent.parent / "work" / "vram_checklist.md"
SCENARIOS = [
    "desktop_idle",
    "supercruise",
    "orbital_station",
    "station_concourse",
    "planetary_surface",
    "settlement_on_foot",
]


def sample_nvidia_smi() -> tuple[int, int, int, int, int]:
    out = subprocess.check_output(
        [
            "nvidia-smi",
            "--query-gpu=memory.used,memory.free,memory.total,utilization.gpu,temperature.gpu",
            "--format=csv,noheader,nounits",
        ],
        text=True,
    ).strip()
    parts = [int(p.strip()) for p in out.splitlines()[0].split(",")]
    return parts[0], parts[1], parts[2], parts[3], parts[4]


def recommend_offload(min_free_mib: int) -> str:
    if min_free_mib >= 3400:
        return "Full GPU offload OK for 3B Q4_K_M (~2.5 GB)"
    if min_free_mib >= 2000:
        return "Partial GPU offload (ngl=12-18) or CPU-only"
    return "CPU-only mode recommended during gameplay (0 VRAM impact)"


def main() -> None:
    parser = argparse.ArgumentParser(description="Sample RTX 3070 VRAM under Elite Dangerous scenarios")
    parser.add_argument("--scene", required=True, help=f"Label, e.g. {', '.join(SCENARIOS)}")
    parser.add_argument("--seconds", type=int, default=10, help="Sampling duration in seconds")
    args = parser.parse_args()

    used_vals, free_vals, util_vals, temp_vals = [], [], [], []
    total_mib = 8192
    print(f"Sampling '{args.scene}' for {args.seconds}s (keep flying / moving around)...")
    for _ in range(max(1, args.seconds)):
        used, free, total_mib, util, temp = sample_nvidia_smi()
        used_vals.append(used)
        free_vals.append(free)
        util_vals.append(util)
        temp_vals.append(temp)
        time.sleep(1.0)

    peak_used = max(used_vals)
    avg_used = round(sum(used_vals) / len(used_vals))
    min_free = min(free_vals)
    avg_util = round(sum(util_vals) / len(util_vals))
    peak_temp = max(temp_vals)
    rec = recommend_offload(min_free)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not OUT_PATH.exists():
        OUT_PATH.write_text(
            "# RTX 3070 (8 GB) Live VRAM Checklist — Elite Dangerous + AI-Relic\n\n"
            "| Timestamp (UTC) | Scene | Avg Used (MiB) | Peak Used (MiB) | Min Free (MiB) | GPU % | Peak °C | 3B-4B Offload Verdict |\n"
            "| :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |\n",
            encoding="utf-8",
        )

    ts = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    row = f"| {ts} | `{args.scene}` | {avg_used} | {peak_used} | {min_free} / {total_mib} | {avg_util}% | {peak_temp}°C | {rec} |\n"
    with OUT_PATH.open("a", encoding="utf-8") as fh:
        fh.write(row)

    print(f"\nRecorded '{args.scene}': avg={avg_used} MiB, peak={peak_used} MiB, min_free={min_free} MiB -> {rec}")
    print(f"Saved to {OUT_PATH}")


if __name__ == "__main__":
    main()
