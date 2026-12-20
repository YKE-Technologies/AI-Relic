"""Stage 3B: Offline Reference Logprob Precomputation for Single-Model-VRAM DPO.

Supports both pure native bf16 (`load_in_4bit: false`) and 4-bit NF4 (`load_in_4bit: true`).
Uses assistant-only `logits_to_keep` for fast, low-VRAM inference.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any


def as_id_list(encoded: Any) -> list[int]:
    if hasattr(encoded, "input_ids"):
        ids = encoded.input_ids
    elif isinstance(encoded, dict) and "input_ids" in encoded:
        ids = encoded["input_ids"]
    else:
        ids = encoded
    if ids and isinstance(ids[0], list):
        ids = ids[0]
    return [int(x) for x in ids]


def sequence_logprob(
    model,
    tokenizer,
    system: str,
    prompt: str,
    response: str,
    max_len: int,
    compute_dtype,
    enable_thinking: bool = False,
) -> float:
    import torch
    import torch.nn.functional as F

    prompt_msgs = [
        {"role": "system", "content": system},
        {"role": "user", "content": prompt},
    ]
    full_msgs = prompt_msgs + [{"role": "assistant", "content": response}]
    if enable_thinking:
        prompt_text = tokenizer.apply_chat_template(
            prompt_msgs,
            tokenize=False,
            add_generation_prompt=True,
            enable_thinking=False,
        ).replace("<think>\n\n</think>\n\n", "")
        eos = tokenizer.eos_token or ""
        prompt_ids = as_id_list(tokenizer.encode(prompt_text, add_special_tokens=False))
        full_ids = as_id_list(
            tokenizer.encode(f"{prompt_text}{response}{eos}", add_special_tokens=False)
        )[:max_len]
    else:
        prompt_ids = as_id_list(
            tokenizer.apply_chat_template(prompt_msgs, tokenize=True, add_generation_prompt=True)
        )
        full_ids = as_id_list(
            tokenizer.apply_chat_template(full_msgs, tokenize=True, add_generation_prompt=False)
        )[:max_len]

    if len(prompt_ids) >= len(full_ids):
        return 0.0
    input_ids = torch.tensor([full_ids], dtype=torch.long, device=model.device)
    n_asst = len(full_ids) - len(prompt_ids)
    with torch.no_grad(), torch.amp.autocast("cuda", dtype=compute_dtype):
        logits = model(input_ids=input_ids, logits_to_keep=n_asst + 1).logits[:, :-1, :]
        log_probs = F.log_softmax(logits.float(), dim=-1)
        targets = input_ids[:, len(prompt_ids):]
        tok_lp = log_probs.gather(-1, targets.unsqueeze(-1)).squeeze(-1)[0]

    return float(tok_lp.sum().item())


def main() -> None:
    parser = argparse.ArgumentParser(description="Precompute offline DPO reference logprobs")
    parser.add_argument("--config", required=True)
    args = parser.parse_args()

    import torch
    import yaml
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

    cfg = yaml.safe_load(Path(args.config).read_text(encoding="utf-8"))
    dpo_cfg = cfg["dpo"]
    sft_dir = cfg["sft"]["output_dir"]
    sys_prompt = cfg["system_prompt"]

    tokenizer = AutoTokenizer.from_pretrained(cfg["base_model"], use_fast=True)
    compute_dtype = torch.bfloat16 if cfg.get("use_bf16", True) else torch.float16
    if bool(cfg.get("load_in_4bit", False)):
        bnb_config = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type=cfg.get("bnb_4bit_quant_type", "nf4"),
            bnb_4bit_use_double_quant=True,
            bnb_4bit_compute_dtype=compute_dtype,
        )
        base = AutoModelForCausalLM.from_pretrained(
            cfg["base_model"], quantization_config=bnb_config, device_map={"": 0}, use_kernels=False
        )
    else:
        base = AutoModelForCausalLM.from_pretrained(
            cfg["base_model"], torch_dtype=compute_dtype, device_map={"": 0}, use_kernels=False
        )
    model = PeftModel.from_pretrained(base, sft_dir)
    model.eval()

    rows = [
        json.loads(line)
        for line in Path(dpo_cfg["dataset_path"]).read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    out_path = Path(dpo_cfg["ref_cache_path"])
    out_path.parent.mkdir(parents=True, exist_ok=True)
    max_len = int(dpo_cfg["max_seq_len"])
    enable_thinking = bool(cfg.get("enable_thinking", False))
    t0 = time.perf_counter()

    with out_path.open("w", encoding="utf-8") as fh:
        for i, row in enumerate(rows, start=1):
            ctx = str(row.get("context") or "").strip()
            user_prompt = f"{ctx}\n\nCMDR: {row['prompt']}" if ctx else row["prompt"]
            ref_chosen = sequence_logprob(
                model, tokenizer, sys_prompt, user_prompt, row["chosen"], max_len, compute_dtype, enable_thinking
            )
            ref_rejected = sequence_logprob(
                model, tokenizer, sys_prompt, user_prompt, row["rejected"], max_len, compute_dtype, enable_thinking
            )
            cached = {
                **row,
                "ref_chosen_logp": ref_chosen,
                "ref_rejected_logp": ref_rejected,
            }
            fh.write(json.dumps(cached, ensure_ascii=False) + "\n")
            if i % 50 == 0 or i == len(rows):
                print(f"Precomputed {i}/{len(rows)} reference logprob pairs ({time.perf_counter() - t0:.1f}s)...")

    print(f"Cached {len(rows)} offline reference logprob pairs to {out_path}")


if __name__ == "__main__":
    main()
