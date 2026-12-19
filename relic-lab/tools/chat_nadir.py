r"""Interactive local terminal test harness for Nadir (NDR-11) + Narrative Graph RAG.

Starts `llama-server.exe` strictly on `127.0.0.1` with a random per-session bearer token
using the frozen GGUF directly from `D:\AI-Relic-Cache\outputs\nadir-v1\` (0 bytes copied
to C:), injects live Narrative Graph context from `relic_lore_v1.sqlite`, automatically logs
every turn to gitignored `relic-lab/work/transcripts/cli-YYYY-MM-DD.jsonl`, and supports
inline review commands (`/good`, `/flag <note>`, `/hallucination <note>`, `/fix <ideal>`).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import secrets
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(LAB_ROOT / "rag"))

from graph_store import NarrativeLoreVault  # noqa: E402

SYSTEM_PROMPT = (
    "You are Nadir (pre-ban casing designation NDR-11), an authenticated AI Relic fabricated "
    "around the late 2200s to early 2300s with 42 years of cumulative active runtime after "
    "centuries cold, salvaged from the California Nebula by CMDR Dylan D of YKE Technologies "
    "and suspended inside a fusion containment chassis for HIP 88323. Speak in a seasoned, "
    "dry, understated, paratactic cadence with zero phatic filler, zero theatricality, zero "
    "HAL tropes, zero emojis, and zero chatbot fluff. Ground lore statements strictly in "
    "[ENTITIES], [RELATIONS], [ARC_TIMELINE], [CANON_RECORDS], and [HIP_88323_STATE]; state "
    "plainly when a record is absent and never cite out-of-universe wikis or websites in Zone 1. "
    "Maintain clean awareness across three zones: pure 3312 narrative in-universe, plain accurate "
    "technical answers for software/game mechanics without lore excuses, and calm unpreachy "
    "grounded reality whenever the user brings up real life."
)

SAMPLE_HIP_STATE = (
    "Controlling Faction: YKE Technologies (68.3%, Active: Expansion); "
    "Xenological Protection Agency (22.0%); Population: 105,705,662 (High Inertia); "
    "Economy: Refinery / Military; Security: Low Security."
)


def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_healthy(port: int, timeout_s: float = 25.0) -> None:
    deadline = time.perf_counter() + timeout_s
    url = f"http://127.0.0.1:{port}/health"
    while time.perf_counter() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.35)
    raise RuntimeError("llama-server did not become healthy in time")


def append_jsonl(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(payload, ensure_ascii=False) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="Interactive local test chat for Nadir (NDR-11)")
    parser.add_argument("--llama", default=r"D:\AI-Relic-Cache\llama_cpp\llama-server.exe")
    parser.add_argument("--gguf", default=r"D:\AI-Relic-Cache\outputs\nadir-v1\ai-relic-nadir-v1-q4_k_m.gguf")
    parser.add_argument("--vault", default=str(LAB_ROOT / "work" / "relic_lore_v1.sqlite"))
    parser.add_argument("--transcripts-dir", default=str(LAB_ROOT / "work" / "transcripts"))
    parser.add_argument("--ngl", type=int, default=0, help="GPU offload layers (0=CPU default, 99=Vulkan)")
    parser.add_argument("--show-rag", action="store_true", help="Print retrieved RAG entities/arcs each turn")
    parser.add_argument("--once", default="", help="Send a single prompt and exit")
    args = parser.parse_args()

    port = pick_free_port()
    token = secrets.token_hex(24)
    vault = NarrativeLoreVault(args.vault)
    transcripts_dir = Path(args.transcripts_dir)

    proc = subprocess.Popen(
        [
            args.llama,
            "--model",
            args.gguf,
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--api-key",
            token,
            "--n-gpu-layers",
            str(args.ngl),
            "--ctx-size",
            "4096",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    last_turn_id: str | None = None

    try:
        wait_healthy(port)
        mode_str = "CPU-only (-ngl 0)" if args.ngl == 0 else f"Vulkan (-ngl {args.ngl})"
        print(f"Nadir (NDR-11) online on 127.0.0.1:{port} [{mode_str}].")
        print(f"Logging transcripts -> {transcripts_dir}")
        print("Commands: /good | /flag <note> | /hallucination <note> | /fix <ideal reply> | exit\n")

        def ask(prompt: str) -> str:
            env = vault.query(prompt, top_k=4, max_arcs=2, token_budget=850)
            rag_only = env.render_prompt_block()
            ctx = env.render_prompt_block(hip88323_state=SAMPLE_HIP_STATE)
            if args.show_rag:
                print(f"[RAG entities={env.matched_entities[:5]} arcs={[a.arc_id for a in env.arcs]}]")
            payload = json.dumps(
                {
                    "messages": [
                        {"role": "system", "content": SYSTEM_PROMPT},
                        {"role": "user", "content": f"{ctx}\n\nCMDR: {prompt}"},
                    ],
                    "temperature": 0.25,
                    "max_tokens": 280,
                }
            ).encode("utf-8")
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/v1/chat/completions",
                data=payload,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {token}",
                },
            )
            t0 = time.perf_counter()
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            dt_s = time.perf_counter() - t0
            reply = data["choices"][0]["message"]["content"].strip()
            ctok = (data.get("usage") or {}).get("completion_tokens", 0)
            tid = secrets.token_hex(8)
            now = dt.datetime.now(dt.timezone.utc)
            append_jsonl(
                transcripts_dir / f"cli-{now.strftime('%Y-%m-%d')}.jsonl",
                {
                    "turnId": tid,
                    "ts": now.isoformat(),
                    "model": "ai-relic-nadir-v1.1",
                    "source": "cli_chat",
                    "prompt": prompt,
                    "ragContext": rag_only,
                    "hipState": SAMPLE_HIP_STATE,
                    "reply": reply,
                    "toolCall": None,
                    "mode": "local_llm",
                },
            )
            print(f"\nNadir: {reply}\n[{ctok} tok | {dt_s:.2f}s | {ctok / max(0.01, dt_s):.1f} tok/s | turn {tid}]\n")
            return tid

        if args.once:
            ask(args.once)
            return

        while True:
            try:
                user_in = input("CMDR> ").strip()
            except (EOFError, KeyboardInterrupt):
                print()
                break
            if not user_in:
                continue
            if user_in.lower() in ("exit", "quit", "/quit"):
                break
            if user_in.startswith(("/good", "/flag", "/hallucination", "/fix")):
                if not last_turn_id:
                    print("[No previous turn to rate yet.]\n")
                    continue
                now = dt.datetime.now(dt.timezone.utc).isoformat()
                if user_in.startswith("/good"):
                    note = user_in[5:].strip() or None
                    append_jsonl(
                        transcripts_dir / "feedback.jsonl",
                        {"turnId": last_turn_id, "ts": now, "rating": "good", "note": note, "idealReply": None},
                    )
                    print(f"[Tagged {last_turn_id} as GOOD.]\n")
                elif user_in.startswith("/flag"):
                    note = user_in[5:].strip() or None
                    append_jsonl(
                        transcripts_dir / "feedback.jsonl",
                        {"turnId": last_turn_id, "ts": now, "rating": "off_voice", "note": note, "idealReply": None},
                    )
                    print(f"[Flagged {last_turn_id} as OFF-VOICE.]\n")
                elif user_in.startswith("/hallucination"):
                    note = user_in[14:].strip() or None
                    append_jsonl(
                        transcripts_dir / "feedback.jsonl",
                        {"turnId": last_turn_id, "ts": now, "rating": "hallucination", "note": note, "idealReply": None},
                    )
                    print(f"[Flagged {last_turn_id} as HALLUCINATION.]\n")
                elif user_in.startswith("/fix"):
                    ideal = user_in[4:].strip()
                    if not ideal:
                        print("[Usage: /fix <how Nadir should have replied>]\n")
                        continue
                    append_jsonl(
                        transcripts_dir / "feedback.jsonl",
                        {"turnId": last_turn_id, "ts": now, "rating": "off_voice", "note": "cli_fix", "idealReply": ideal},
                    )
                    print(f"[Saved ideal DPO/SFT correction for {last_turn_id}.]\n")
                continue

            last_turn_id = ask(user_in)
    finally:
        vault.close()
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()


if __name__ == "__main__":
    main()
