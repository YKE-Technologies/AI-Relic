"""Stage 3A: Native BF16 / Optional 4-bit NF4 LoRA SFT Trainer for RTX 3070 8 GB (Ampere).

Uses assistant-only `logits_to_keep` projection + Ampere native `bf16` autocast +
native PyTorch `AdamW` (eliminating Windows WDDM bitsandbytes stalls completely).
"""

from __future__ import annotations

import argparse
import json
import math
import time
from pathlib import Path
from typing import Any


def load_yaml(path: str) -> dict:
    import yaml

    return yaml.safe_load(Path(path).read_text(encoding="utf-8"))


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


def main() -> None:
    parser = argparse.ArgumentParser(description="LoRA SFT training on RTX 3070 8 GB")
    parser.add_argument("--config", required=True)
    parser.add_argument("--max-steps", type=int, default=-1, help="Optional cap for fast smoke tests")
    args = parser.parse_args()

    import torch
    import torch.nn.functional as F
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

    cfg = load_yaml(args.config)
    sft_cfg = cfg["sft"]
    lora_cfg = cfg["lora"]
    sys_prompt = cfg["system_prompt"]

    tokenizer = AutoTokenizer.from_pretrained(cfg["base_model"], use_fast=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    rows = [
        json.loads(line)
        for line in Path(sft_cfg["dataset_path"]).read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]

    max_len = int(sft_cfg["max_seq_len"])
    enable_thinking = bool(cfg.get("enable_thinking", False))
    encoded: list[tuple[list[int], int]] = []
    skipped_truncated = 0
    for row in rows:
        msgs = row["messages"]
        ctx = row.get("context", "").strip()
        user_content = msgs[0]["content"]
        if ctx:
            user_content = f"{ctx}\n\nCMDR: {user_content}"
        asst_content = msgs[1]["content"]

        prompt_msgs = [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_content},
        ]
        full_msgs = prompt_msgs + [{"role": "assistant", "content": asst_content}]

        if enable_thinking:
            # Render prompt without auto-injected <think> prefix when asst_content already wraps <think>...</think>
            prompt_text = tokenizer.apply_chat_template(
                prompt_msgs,
                tokenize=False,
                add_generation_prompt=True,
                enable_thinking=False,
            )
            prompt_text = prompt_text.replace("<think>\n\n</think>\n\n", "")
            eos = tokenizer.eos_token or ""
            full_text = f"{prompt_text}{asst_content}{eos}"
            prompt_ids = as_id_list(tokenizer.encode(prompt_text, add_special_tokens=False))
            full_ids = as_id_list(tokenizer.encode(full_text, add_special_tokens=False))[:max_len]
        else:
            prompt_ids = as_id_list(
                tokenizer.apply_chat_template(prompt_msgs, tokenize=True, add_generation_prompt=True)
            )
            full_ids = as_id_list(
                tokenizer.apply_chat_template(full_msgs, tokenize=True, add_generation_prompt=False)
            )[:max_len]

        if len(prompt_ids) >= len(full_ids) - 4:
            skipped_truncated += 1
            continue
        encoded.append((full_ids, len(prompt_ids)))

    print(f"Prepared {len(encoded)} SFT examples (skipped {skipped_truncated} over-budget, max_len={max_len})")

    use_bf16 = bool(cfg.get("use_bf16", True))
    compute_dtype = torch.bfloat16 if use_bf16 else torch.float16
    load_4bit = bool(cfg.get("load_in_4bit", False))

    if load_4bit:
        bnb_config = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type=cfg.get("bnb_4bit_quant_type", "nf4"),
            bnb_4bit_use_double_quant=bool(cfg.get("bnb_4bit_use_double_quant", True)),
            bnb_4bit_compute_dtype=compute_dtype,
        )
        model = AutoModelForCausalLM.from_pretrained(
            cfg["base_model"],
            quantization_config=bnb_config,
            device_map={"": 0},
            use_kernels=False,
        )
        model.config.use_cache = False
        model = prepare_model_for_kbit_training(
            model,
            use_gradient_checkpointing=bool(sft_cfg.get("gradient_checkpointing", True)),
            gradient_checkpointing_kwargs={"use_reentrant": False},
        )
    else:
        model = AutoModelForCausalLM.from_pretrained(
            cfg["base_model"],
            torch_dtype=compute_dtype,
            device_map={"": 0},
            use_kernels=False,
        )
        model.config.use_cache = False
        if bool(sft_cfg.get("gradient_checkpointing", True)):
            model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
            model.enable_input_require_grads()

    peft_config = LoraConfig(
        r=int(lora_cfg["r"]),
        lora_alpha=int(lora_cfg["alpha"]),
        lora_dropout=float(lora_cfg["dropout"]),
        target_modules=list(lora_cfg["target_modules"]),
        bias="none",
        task_type="CAUSAL_LM",
    )
    model = get_peft_model(model, peft_config)
    model.print_trainable_parameters()
    model.train()

    grad_accum = int(sft_cfg["grad_accum"])
    epochs = int(sft_cfg["epochs"])
    base_lr = float(sft_cfg["learning_rate"])
    warmup_ratio = float(sft_cfg.get("warmup_ratio", 0.05))

    total_opt_steps = math.ceil(len(encoded) / grad_accum) * epochs
    if args.max_steps > 0:
        total_opt_steps = min(total_opt_steps, args.max_steps)
    warmup_steps = max(2, int(total_opt_steps * warmup_ratio))

    trainable_params = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(trainable_params, lr=base_lr, weight_decay=0.01)

    def lr_for_step(step_idx: int) -> float:
        if step_idx < warmup_steps:
            return base_lr * float(step_idx + 1) / float(max(1, warmup_steps))
        progress = float(step_idx - warmup_steps) / float(max(1, total_opt_steps - warmup_steps))
        return base_lr * 0.5 * (1.0 + math.cos(math.pi * min(1.0, progress)))

    opt_step = 0
    t_start = time.perf_counter()
    torch.cuda.reset_peak_memory_stats()

    for epoch in range(epochs):
        epoch_loss = 0.0
        accum_loss = 0.0
        accum_count = 0
        optimizer.zero_grad(set_to_none=True)

        for idx, (full_ids, prompt_len) in enumerate(encoded, start=1):
            input_ids = torch.tensor([full_ids], dtype=torch.long, device=model.device)
            n_asst = len(full_ids) - prompt_len
            with torch.amp.autocast("cuda", dtype=compute_dtype):
                out = model(input_ids=input_ids, logits_to_keep=n_asst + 1)
                logits = out.logits[:, :-1, :].float()
                targets = input_ids[:, prompt_len:]
                loss = F.cross_entropy(logits.reshape(-1, logits.size(-1)), targets.reshape(-1))

            (loss / grad_accum).backward()
            val = float(loss.item())
            epoch_loss += val
            accum_loss += val
            accum_count += 1
            del out, logits, targets, input_ids, loss

            if idx % grad_accum == 0 or idx == len(encoded):
                cur_lr = lr_for_step(opt_step)
                for pg in optimizer.param_groups:
                    pg["lr"] = cur_lr
                torch.nn.utils.clip_grad_norm_(trainable_params, 1.0)
                optimizer.step()
                optimizer.zero_grad(set_to_none=True)
                opt_step += 1

                if opt_step % 5 == 0 or opt_step <= 3 or opt_step == total_opt_steps:
                    peak_gb = torch.cuda.max_memory_allocated() / (1024**3)
                    resv_gb = torch.cuda.memory_reserved() / (1024**3)
                    elapsed = time.perf_counter() - t_start
                    print(
                        f"SFT step {opt_step}/{total_opt_steps} (ep {epoch+1}/{epochs}) | "
                        f"loss={accum_loss / max(1, accum_count):.4f} | lr={cur_lr:.2e} | "
                        f"peak={peak_gb:.2f} GB resv={resv_gb:.2f} GB | elapsed={elapsed:.0f}s"
                    )
                accum_loss = 0.0
                accum_count = 0

                if args.max_steps > 0 and opt_step >= args.max_steps:
                    break

        if args.max_steps > 0 and opt_step >= args.max_steps:
            break
        out_dir_ep = Path(sft_cfg["output_dir"])
        out_dir_ep.mkdir(parents=True, exist_ok=True)
        model.save_pretrained(str(out_dir_ep))
        tokenizer.save_pretrained(str(out_dir_ep))
        print(
            f"Epoch {epoch + 1}/{epochs} complete | mean_loss={epoch_loss / max(1, len(encoded)):.4f} | "
            f"peak_vram={torch.cuda.max_memory_allocated() / (1024**3):.2f} GB | saved checkpoint"
        )

    out_dir = Path(sft_cfg["output_dir"])
    if args.max_steps <= 0:
        out_dir.mkdir(parents=True, exist_ok=True)
        model.save_pretrained(str(out_dir))
        tokenizer.save_pretrained(str(out_dir))
        print(f"Saved SFT LoRA adapter to {out_dir}")
    else:
        print(f"Smoke test passed ({opt_step} steps, peak_vram={torch.cuda.max_memory_allocated() / (1024**3):.2f} GB).")


if __name__ == "__main__":
    main()
