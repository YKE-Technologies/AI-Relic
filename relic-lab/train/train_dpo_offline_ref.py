"""Stage 3C: Single-Model-VRAM Offline-Ref Direct Preference Optimization (DPO).

Supports native Ampere bf16 LoRA (`load_in_4bit: false`) or 4-bit NF4 (`load_in_4bit: true`)
with assistant-only `logits_to_keep` and native PyTorch `AdamW`.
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


def trainable_seq_logprob(
    model,
    tokenizer,
    system: str,
    prompt: str,
    response: str,
    max_len: int,
    enable_thinking: bool = False,
):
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
        return torch.tensor(0.0, device=model.device, requires_grad=True)
    input_ids = torch.tensor([full_ids], dtype=torch.long, device=model.device)
    n_asst = len(full_ids) - len(prompt_ids)
    logits = model(input_ids=input_ids, logits_to_keep=n_asst + 1).logits[:, :-1, :]
    log_probs = F.log_softmax(logits.float(), dim=-1)
    targets = input_ids[:, len(prompt_ids):]
    tok_lp = log_probs.gather(-1, targets.unsqueeze(-1)).squeeze(-1)[0]
    return tok_lp.sum()


def main() -> None:
    parser = argparse.ArgumentParser(description="Single-model-VRAM Offline-Ref DPO trainer")
    parser.add_argument("--config", required=True)
    args = parser.parse_args()

    import torch
    import torch.nn.functional as F
    import yaml
    from peft import PeftModel, prepare_model_for_kbit_training
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

    cfg = yaml.safe_load(Path(args.config).read_text(encoding="utf-8"))
    dpo_cfg = cfg["dpo"]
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
        base.config.use_cache = False
        base = prepare_model_for_kbit_training(
            base,
            use_gradient_checkpointing=bool(dpo_cfg.get("gradient_checkpointing", True)),
            gradient_checkpointing_kwargs={"use_reentrant": False},
        )
    else:
        base = AutoModelForCausalLM.from_pretrained(
            cfg["base_model"], torch_dtype=compute_dtype, device_map={"": 0}, use_kernels=False
        )
        base.config.use_cache = False
        if bool(dpo_cfg.get("gradient_checkpointing", True)):
            base.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
            base.enable_input_require_grads()

    model = PeftModel.from_pretrained(base, cfg["sft"]["output_dir"], is_trainable=True)
    model.train()

    rows = [
        json.loads(line)
        for line in Path(dpo_cfg["ref_cache_path"]).read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]

    trainable_params = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(trainable_params, lr=float(dpo_cfg["learning_rate"]), weight_decay=0.01)
    beta = float(dpo_cfg["beta"])
    grad_accum = int(dpo_cfg["grad_accum"])
    max_len = int(dpo_cfg["max_seq_len"])
    epochs = int(dpo_cfg["epochs"])
    enable_thinking = bool(cfg.get("enable_thinking", False))

    step = 0
    t0 = time.perf_counter()
    torch.cuda.reset_peak_memory_stats()

    for epoch in range(epochs):
        total_loss = 0.0
        wins = 0
        optimizer.zero_grad(set_to_none=True)
        for idx, row in enumerate(rows, start=1):
            ctx = str(row.get("context") or "").strip()
            user_prompt = f"{ctx}\n\nCMDR: {row['prompt']}" if ctx else row["prompt"]
            with torch.amp.autocast("cuda", dtype=compute_dtype):
                pi_w = trainable_seq_logprob(
                    model, tokenizer, sys_prompt, user_prompt, row["chosen"], max_len, enable_thinking
                )
                pi_l = trainable_seq_logprob(
                    model, tokenizer, sys_prompt, user_prompt, row["rejected"], max_len, enable_thinking
                )
            ref_w = torch.tensor(float(row["ref_chosen_logp"]), device=model.device)
            ref_l = torch.tensor(float(row["ref_rejected_logp"]), device=model.device)

            margin = beta * ((pi_w - ref_w) - (pi_l - ref_l))
            if float(margin.item()) > 0.0:
                wins += 1
            loss = -F.logsigmoid(margin) / grad_accum
            loss.backward()
            total_loss += float(loss.item()) * grad_accum
            del pi_w, pi_l, ref_w, ref_l, margin, loss

            if idx % grad_accum == 0 or idx == len(rows):
                torch.nn.utils.clip_grad_norm_(trainable_params, 1.0)
                optimizer.step()
                optimizer.zero_grad(set_to_none=True)
                step += 1
                if step % 5 == 0 or step <= 2:
                    print(
                        f"DPO step {step} (ep {epoch+1}/{epochs}, row {idx}/{len(rows)}) | "
                        f"running_loss={total_loss / idx:.4f} | win_rate={100.0 * wins / idx:.1f}% | "
                        f"peak={torch.cuda.max_memory_allocated() / (1024**3):.2f} GB | elapsed={time.perf_counter()-t0:.0f}s"
                    )

        print(
            f"Epoch {epoch + 1}/{epochs} | mean DPO loss = {total_loss / max(1, len(rows)):.4f} "
            f"| margin_win_rate = {100.0 * wins / max(1, len(rows)):.1f}% | steps = {step}"
        )

    out_dir = Path(dpo_cfg["output_dir"])
    out_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(str(out_dir))
    tokenizer.save_pretrained(str(out_dir))
    print(f"Saved DPO LoRA adapter to {out_dir}")


if __name__ == "__main__":
    main()
