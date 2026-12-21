"""Stage 3E: FP16 LoRA Merge -> GGUF Conversion -> Domain imatrix -> Q4_K_M Export.

Merges the trained DPO LoRA adapter into FP16 weights on CPU RAM (0 GPU VRAM required),
converts to FP16 GGUF via llama.cpp's `convert_hf_to_gguf.py`, builds a domain-calibrated
importance matrix (`llama-imatrix.exe`) over Nadir's actual HIP 88323 + outer-galaxy
corpus, quantizes to `Q4_K_M` via `llama-quantize.exe`, deletes bulky intermediate FP16
files to keep disk usage clean, and emits pinned SHA-256 checksums.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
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


def build_imatrix_calibration_corpus(sft_jsonl: Path, out_txt: Path, max_samples: int = 160) -> Path:
    rows = [
        json.loads(line)
        for line in sft_jsonl.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    blocks: list[str] = []
    for row in rows[:max_samples]:
        ctx = row.get("context", "").strip()
        u = row["messages"][0]["content"].strip()
        a = row["messages"][1]["content"].strip()
        block = f"{ctx}\nCMDR: {u}\nNadir: {a}\n" if ctx else f"CMDR: {u}\nNadir: {a}\n"
        blocks.append(block)
    out_txt.parent.mkdir(parents=True, exist_ok=True)
    out_txt.write_text("\n---\n".join(blocks), encoding="utf-8")
    return out_txt


def main() -> None:
    parser = argparse.ArgumentParser(description="Merge LoRA and export imatrix Q4_K_M GGUF")
    parser.add_argument("--config", default="relic-lab/configs/rtx3070_8gb_qlora.yaml")
    parser.add_argument("--adapter", default="", help="Override LoRA adapter path (defaults to dpo.output_dir)")
    parser.add_argument("--llama-dir", default="D:/AI-Relic-Cache/llama_cpp")
    parser.add_argument("--work-dir", default="D:/AI-Relic-Cache/work/gguf_build")
    parser.add_argument("--out-dir", default="D:/AI-Relic-Cache/outputs/nadir-v1")
    parser.add_argument("--model-name", default="ai-relic-nadir-v1")
    parser.add_argument("--quant", default="Q4_K_M")
    parser.add_argument("--imatrix-chunks", type=int, default=48)
    parser.add_argument("--skip-merge", action="store_true")
    parser.add_argument("--keep-intermediates", action="store_true")
    args = parser.parse_args()

    import torch
    import yaml
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    cfg = yaml.safe_load(Path(args.config).read_text(encoding="utf-8"))
    base_model_id = cfg["base_model"]
    adapter_dir = Path(args.adapter or cfg["dpo"]["output_dir"])
    sft_jsonl = Path(cfg["sft"]["dataset_path"])

    llama_dir = Path(args.llama_dir)
    convert_script = llama_dir / "convert_hf_to_gguf.py"
    imatrix_exe = llama_dir / "llama-imatrix.exe"
    quantize_exe = llama_dir / "llama-quantize.exe"
    for p in (convert_script, imatrix_exe, quantize_exe, adapter_dir):
        if not p.exists():
            raise SystemExit(f"Required path missing: {p}")

    work_dir = Path(args.work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)
    merged_dir = work_dir / "merged_fp16"
    f16_gguf = work_dir / f"{args.model_name}-f16.gguf"
    calib_txt = work_dir / "imatrix_calib.txt"
    imatrix_dat = work_dir / f"{args.model_name}.imatrix.gguf"

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    final_gguf = out_dir / f"{args.model_name}-{args.quant.lower()}.gguf"

    if not args.skip_merge or not merged_dir.exists():
        print(f"[1/4] Merging LoRA adapter ({adapter_dir}) into FP16 base ({base_model_id}) on CPU...")
        tokenizer = AutoTokenizer.from_pretrained(base_model_id, use_fast=True)
        base = AutoModelForCausalLM.from_pretrained(
            base_model_id,
            dtype=torch.float16,
            device_map="cpu",
            low_cpu_mem_usage=True,
            use_kernels=False,
        )
        peft_model = PeftModel.from_pretrained(base, str(adapter_dir))
        merged = peft_model.merge_and_unload()
        if merged_dir.exists():
            shutil.rmtree(merged_dir)
        merged.save_pretrained(str(merged_dir), safe_serialization=True)
        tokenizer.save_pretrained(str(merged_dir))
        del merged, peft_model, base
    else:
        print(f"[1/4] Reusing existing merged FP16 directory: {merged_dir}")

    print(f"[2/4] Converting merged FP16 model to {f16_gguf}...")
    subprocess.run(
        [
            sys.executable,
            str(convert_script),
            str(merged_dir),
            "--outfile",
            str(f16_gguf),
            "--outtype",
            "f16",
        ],
        check=True,
    )

    if not args.keep_intermediates and merged_dir.exists():
        shutil.rmtree(merged_dir)

    print(f"[3/4] Generating domain-calibrated imatrix ({args.imatrix_chunks} chunks)...")
    build_imatrix_calibration_corpus(sft_jsonl, calib_txt)
    subprocess.run(
        [
            str(imatrix_exe),
            "-m",
            str(f16_gguf),
            "-f",
            str(calib_txt),
            "-o",
            str(imatrix_dat),
            "--chunks",
            str(args.imatrix_chunks),
            "-ngl",
            "0",
        ],
        check=True,
    )

    print(f"[4/4] Quantizing to {args.quant} -> {final_gguf}...")
    subprocess.run(
        [
            str(quantize_exe),
            "--imatrix",
            str(imatrix_dat),
            str(f16_gguf),
            str(final_gguf),
            args.quant,
        ],
        check=True,
    )

    if not args.keep_intermediates and f16_gguf.exists():
        f16_gguf.unlink()

    gguf_sha = sha256_file(final_gguf)
    size_mb = round(final_gguf.stat().st_size / (1024 * 1024), 2)
    manifest = {
        "model_name": args.model_name,
        "casing_id": "NDR-11",
        "base_model": base_model_id,
        "quantization": args.quant,
        "imatrix_calibrated": True,
        "gguf_file": final_gguf.name,
        "gguf_sha256": gguf_sha,
        "gguf_size_mb": size_mb,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Export complete: {final_gguf} ({size_mb} MB) | SHA-256: {gguf_sha}")


if __name__ == "__main__":
    main()
