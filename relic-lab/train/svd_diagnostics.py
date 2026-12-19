"""Stage 3D: LoRA Adapter Singular-Value Spectrum & Frobenius Norm Drift Audit.

Inspects delta_W = (alpha / r) * (B @ A) across all adapted projection matrices to
detect rank collapse, overfitting spikes, or excessive parameter drift before FP16 merge
and llama.cpp imatrix GGUF quantization.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description="Inspect LoRA adapter SVD spectrum")
    parser.add_argument("--adapter", required=True, help="Path to PEFT adapter directory")
    parser.add_argument("--report-out", default="", help="Optional JSON output path")
    args = parser.parse_args()

    import torch
    from safetensors.torch import load_file

    adapter_dir = Path(args.adapter)
    cfg = json.loads((adapter_dir / "adapter_config.json").read_text(encoding="utf-8"))
    alpha = float(cfg.get("lora_alpha", 32))
    r = float(cfg.get("r", 16))
    scale = alpha / max(1.0, r)

    weights_path = adapter_dir / "adapter_model.safetensors"
    tensors = load_file(str(weights_path))

    a_keys = sorted(k for k in tensors if k.endswith("lora_A.weight"))
    summary = []
    for ak in a_keys:
        bk = ak.replace("lora_A.weight", "lora_B.weight")
        if bk not in tensors:
            continue
        A = tensors[ak].float()
        B = tensors[bk].float()
        delta_w = scale * (B @ A)
        svals = torch.linalg.svdvals(delta_w)
        frob = float(torch.linalg.norm(delta_w, ord="fro").item())
        top_sv = float(svals[0].item())
        eff_rank = float(((svals.sum() ** 2) / (svals.pow(2).sum() + 1e-12)).item())
        summary.append(
            {
                "layer": ak.replace(".lora_A.weight", ""),
                "frobenius_norm": round(frob, 4),
                "sigma_1": round(top_sv, 4),
                "effective_rank": round(eff_rank, 2),
            }
        )

    summary.sort(key=lambda x: x["frobenius_norm"], reverse=True)
    mean_frob = sum(x["frobenius_norm"] for x in summary) / max(1, len(summary))
    mean_eff_rank = sum(x["effective_rank"] for x in summary) / max(1, len(summary))
    max_frob = summary[0]["frobenius_norm"] if summary else 0.0

    print(
        f"Audited {len(summary)} LoRA modules (r={int(r)}, alpha={int(alpha)}, scale={scale:.2f}) | "
        f"mean ||dW||_F={mean_frob:.4f}, max={max_frob:.4f}, mean eff_rank={mean_eff_rank:.2f}/{int(r)}"
    )
    print("Top 10 highest-norm adapter updates:")
    for item in summary[:10]:
        print(
            f"  {item['layer']}: ||dW||_F={item['frobenius_norm']:.4f} | "
            f"sigma_1={item['sigma_1']:.4f} | eff_rank={item['effective_rank']:.2f}/{int(r)}"
        )

    if args.report_out:
        out = Path(args.report_out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(
            json.dumps(
                {
                    "adapter": str(adapter_dir),
                    "modules": len(summary),
                    "r": int(r),
                    "alpha": int(alpha),
                    "mean_frobenius_norm": round(mean_frob, 4),
                    "max_frobenius_norm": round(max_frob, 4),
                    "mean_effective_rank": round(mean_eff_rank, 2),
                    "top_10": summary[:10],
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        print(f"Saved SVD audit report -> {out}")


if __name__ == "__main__":
    main()
