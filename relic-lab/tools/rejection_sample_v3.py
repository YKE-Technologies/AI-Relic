"""Plan 33 M33.2a — rejection-sampled distillation (inference only, overnight, game closed).

Samples k trajectories per verifiable task from a LOCAL llama-server, scores each with the
Plan 33 verifiers + style lint, keeps passing trajectories as SFT rows (preserving <think>),
and pairs best-pass vs worst-fail as DPO rows. Writes candidates for HUMAN REVIEW only;
nothing is trained automatically.

    python relic-lab/tools/rejection_sample_v3.py --endpoint http://127.0.0.1:48124/v1/chat/completions --k 6
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(LAB_ROOT))
sys.path.insert(0, str(LAB_ROOT / "eval"))

from eval.run_domain_eval import read_jsonl, score_reply  # noqa: E402
from verifiers.verify_style import shaped_reward, verify_style  # noqa: E402

TEMPERATURES = (0.2, 0.4, 0.6, 0.8, 0.9, 1.0, 0.5, 0.7)


def sample(endpoint: str, prompt: str, temperature: float) -> str:
    if not (endpoint.startswith("http://127.0.0.1") or endpoint.startswith("http://localhost")):
        raise SystemExit("Refusing non-loopback endpoint.")
    payload = {"temperature": temperature, "max_tokens": 768, "messages": [{"role": "user", "content": prompt}]}
    req = urllib.request.Request(endpoint, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as resp:
        return json.loads(resp.read().decode())["choices"][0]["message"].get("content", "")


def reward(task: dict, reply: str) -> tuple[float, bool]:
    res = score_reply(task, reply)
    style_ok = verify_style(reply, zone="Z2").passed
    fmt_ok = reply.count("```json") <= 1
    return shaped_reward(float(res["score"]), fmt_ok, style_ok), bool(res["passed"])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--endpoint", required=True)
    ap.add_argument("--k", type=int, default=6)
    ap.add_argument("--tasks", default=str(LAB_ROOT / "datasets" / "rlvr_tasks_v3.jsonl"))
    ap.add_argument("--out-dir", default=str(LAB_ROOT / "datasets"))
    args = ap.parse_args()
    k = max(1, min(8, args.k))
    sft, dpo = [], []
    for task in read_jsonl(Path(args.tasks)):
        if task.get("gate") == "memory_recall":
            continue
        scored = []
        for i in range(k):
            reply = sample(args.endpoint, task["prompt"], TEMPERATURES[i % len(TEMPERATURES)])
            r, ok = reward(task, reply)
            scored.append((r, ok, reply))
        passes = sorted([s for s in scored if s[1]], key=lambda s: s[0], reverse=True)
        fails = sorted([s for s in scored if not s[1]], key=lambda s: s[0])
        for j, (r, _, reply) in enumerate(passes):
            sft.append({"id": f"{task['id']}_rs{j}", "zone": "Z2", "gate": task["gate"], "reward": round(r, 4),
                        "messages": [{"role": "user", "content": task["prompt"]}, {"role": "assistant", "content": reply}]})
        if passes and fails:
            dpo.append({"id": f"{task['id']}_dpo", "category": f"verified_{task['gate']}", "zone": "Z2",
                        "prompt": task["prompt"], "chosen": passes[0][2], "rejected": fails[0][2]})
    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    (out / "sft_nadir_v3_verified.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in sft), encoding="utf-8")
    (out / "dpo_nadir_v3_verified.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in dpo), encoding="utf-8")
    print(json.dumps({"sft": len(sft), "dpo": len(dpo), "note": "Review before any training."}))


if __name__ == "__main__":
    main()
