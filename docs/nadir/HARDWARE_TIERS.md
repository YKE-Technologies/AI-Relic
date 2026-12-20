# Nadir 6-Tier Hardware & Capability Ladder (From Today's PC to Full Server Rack)

A realistic, price-honest progression from **`$0` on your current machine** up to a **sovereign multi-GPU rackmount server**. Every single tier uses the **exact same AI-Relic HTTP contract (`POST /v1/chat/completions` + Bearer token), SQLite Lore Vault, and UI tools**, so nothing you build at Tier 1 is ever thrown away when you upgrade.

---

## Overview Comparison

| Tier | Hardware Envelope | Est. Cost (Used / DIY) | Nadir Brain (LLM) | Speed | Voice Stack | Vision ("Eyes") | Concurrent Users |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 1** | **Current PC While Gaming** (Ryzen 9 5900X CPU; RTX 3070 reserved for Elite) | **`$0`** | `Qwen3.5-4B` (`Q4_K_M`, ~2.5 GB RAM) | `8–12 tok/s` | `Kokoro-82M` + `whisper.cpp` (CPU) | On-demand `768×432` (~2–4s) | 1 (you, local) |
| **Tier 2** | **Dedicated 12 GB Side-GPU** (Add used RTX 3060 12 GB in PC or tiny side box) | **`$180–$350`** | `Qwen3.5-4B` (`Q8_0`) or `Qwen3-8B` (`Q4_K_M`) | `45–75 tok/s` | `Kokoro-82M` + `whisper.cpp` (instant) | On-demand `1024×576` (~200 ms) | 1–2 (Tailscale) |
| **Tier 3** | **Budget 24/7 Mini-Server** (Used dual-3060 24 GB tower OR Mac Mini M2/M4 24–32 GB) | **`$500–$850`** | `14B` (`Q4_K_M`, ~9 GB) + `16k–32k` ctx | `25–55 tok/s` | `Kokoro-82M` or `Chatterbox` (cloned voice) | Low-FPS ambient watch (1 frame / 10s) | 3–6 YTEC pilots |
| **Tier 4** | **Single 24 GB Enthusiast Node** (Used RTX 3090 24 GB in tower or 4U case) | **`$1,100–$1,500`** | `14B` (`Q6_K`/`Q8_0`) or `27B–32B` (`Q4_K_M`) | `50–95 tok/s` | GPU `Chatterbox` / `Sesame CSM-1B` | `< 80 ms` vision + live 1 frame / 5s watch | 5–15 YTEC pilots |
| **Tier 5** | **48 GB 4U Rackmount Node** (2× Used RTX 3090 48 GB VRAM + 64–128 GB RAM) | **`$2,400–$3,800`** | `32B` (`Q8_0`) or `70B` (`Q4_K_M`) + dedicated 4B Vision + Voice *all resident* | `40–90 tok/s` | Dedicated GPU `Sesame CSM-1B` (zero swap) | Simultaneous multi-pilot ambient watch | Full squadron (10–25) |
| **Tier 6** | **Full Multi-Node Sovereign Rack** (96–192 GB VRAM: 4× 3090/4090 or 2× Pro 48–96 GB + NAS + UPS) | **`$6,000–$15,000+`** | `70B–120B+` dense or `235B+` MoE (`Qwen3-235B-A22B`) + full coding & ops swarm | `60–120+ tok/s` | Full-duplex conversational voice + custom cloning | Multi-stream real-time cockpit watch + VLM training | Whole squadron + self-hosted Supabase + VSCodium coding |

---

## Tier-by-Tier Breakdown

### Tier 1 — Current PC While Gaming (`$0`)
- **Setup:** Your Ryzen 9 5900X runs Nadir (`Qwen3.5-4B Q4_K_M`), SQLite Lore Vault (`93 ms`), `Kokoro-82M` TTS, and `whisper.cpp` PTT on CPU while your RTX 3070 stays 100% dedicated to Elite Dangerous Odyssey.
- **Training:** Close Elite Dangerous to train `4B` QLoRA SFT + Offline-Ref DPO on the RTX 3070 (`6.7 GB` peak VRAM).
- **Limit:** `8–12 tok/s` CPU speed means `<think>` must stay concise (`60–120` tokens) and vision is strictly on-demand snapshots.

### Tier 2 — Dedicated 12 GB Side-GPU (`~$180–$350`)
- **Best Bang-for-Buck Step:** A used **RTX 3060 12 GB** (`~$180–$230`) has *more VRAM* than an RTX 3070 (`12 GB` vs `8 GB`) and sips only ~170 W. Dropped into a spare PCIe slot (if your PSU/case allows) or a cheap `$120` used office PC, it completely isolates Nadir from Elite Dangerous.
- **Unlock:** Nadir jumps from `10 tok/s` CPU to **`50–70 tok/s` GPU** *while you play Elite Dangerous*, and on-demand vision drops from `3s` to `~200 ms`.

### Tier 3 — Budget 24/7 Always-On Mini-Server (`~$500–$850`)
- **Why this tier exists:** When GPU/rack prices are brutal, a used tower with **2× RTX 3060 12 GB (24 GB total)** or a **24–32 GB Unified Memory Mac Mini** sits silently in a closet 24/7 drawing `< 60 W` idle over Tailscale.
- **Unlock:** Moves Nadir into the **`14B` reasoning tier** (`Qwen3-14B`), enables shared 24/7 squadron access without keeping your gaming PC awake, and unlocks `Chatterbox` custom voice cloning.

### Tier 4 — The Used RTX 3090 24 GB Sweet Spot (`~$1,100–$1,500`)
- **The Realism Milestone:** A single used **RTX 3090 (24 GB GDDR6X, 936 GB/s bandwidth)** is still the undisputed value king of home AI hardware — and matches your existing `relic-lab/configs/rack_3090_24gb_14b.yaml`.
- **Unlock:** You can **train** `14B` QLoRA + online GRPO/RLVR locally, **serve** `14B Q8_0` or `27B–32B Q4_K_M` at blazing speed, run `vLLM` batched serving for YTEC colleagues, and encode `1024×576` Elite cockpit frames in `< 80 ms` for real ambient co-pilot watch.
- **Rack Transition Tip:** Build Tier 4 inside a **$150–$200 4U rackmount chassis** (e.g. Rosewill RSV-L4500U / Sliger) on a regular shelf today, so when you buy a rack frame later, you just slide it onto rails with zero rebuild!

### Tier 5 — 48 GB 4U Rackmount Node (`~$2,400–$3,800`)
- **Setup:** 2× used RTX 3090 (48 GB VRAM total, optional NVLink) + 64–128 GB RAM + 1200W+ PSU inside a 4U rack chassis.
- **Unlock:** **Zero model swapping.** You can hold a `32B` Nadir brain + a dedicated `4B` vision watcher + `Sesame CSM-1B` expressive voice + `qwen2.5-coder:32b` for VSCodium in VRAM *all at the same time*. Also unlocks full VLM visual LoRA training on Elite Dangerous screenshots and fast online GRPO.
- **Practical Note:** Plan for `~700–900 W` peak draw under training and good rack airflow.

### Tier 6 — Full Multi-Node Sovereign Rack (`$6,000–$15,000+`)
- **Setup:** 96–192 GB VRAM across 1–2 compute nodes + dedicated storage NAS (for Lore Vaults, datasets, checkpoints, backups) + UPS battery backup + Proxmox/Docker + Tailscale/Cloudflare Tunnel edge.
- **Unlock:** Frontier-class open-weight models (`70B–120B+` dense or `235B+` MoE), self-hosted YTEC Supabase instance on the same rack (100% sovereign infrastructure), full-duplex real-time voice + live cockpit vision for the whole squadron, and an in-house coding model that rivals cloud IDE agents.
- **Practical Note:** Requires a dedicated 15A–20A wall circuit, UPS, and active room ventilation.

---

## Smartest Upgrade Path (Zero Wasted Money)

1. **Right now (Tier 1, `$0`):** Finish validating Nadir v2 (`Qwen3.5-4B` thinking) + `Kokoro-82M` voice + on-demand vision snapshots on your current PC.
2. **First real spend (Skip straight to Tier 4 inside a 4U rack case, `~$1,200–$1,400` used):** Rather than spending `$500–$800` on an intermediate box you'll outgrow, buying **one used RTX 3090 24 GB** inside a **4U rackmount chassis** with a `1200W` PSU gives you an immediate 14B/32B + fast vision + voice server *and* leaves an open PCIe slot to drop in a second 3090 later for Tier 5 (`48 GB`) without replacing the case, board, or PSU.
