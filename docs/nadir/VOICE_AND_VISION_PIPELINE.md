# Nadir (`NDR-11`) — Local Voice & Multimodal Vision Pipeline

Pure technical architecture for Nadir's free, local, zero-VRAM audio stack (`Kokoro-82M` + `whisper.cpp` / `Moonshine`) and read-only multimodal vision pipeline (`Qwen3.5-4B` VLM + `mmproj`).

For Nadir's character, operational roles, proportional brevity, cadence, and register, see [`docs/nadir/persona/`](persona/README.md).

---

## 1. Local, Free, Zero-VRAM Voice Stack

Because Elite Dangerous Odyssey needs your RTX 3070's 8 GB VRAM, **both TTS and STT run on your Ryzen 9 5900X CPU** (zero VRAM stolen, zero FPS drop).

### Text-to-Speech (Nadir's Voice)

| Engine | License | Size | CPU Speed (RTF) | Voice Quality | Best Fit |
| :--- | :--- | ---: | :--- | :--- | :--- |
| **`Kokoro-82M` (ONNX)** | **Apache-2.0** | `~300 MB` | **1.5x–5x faster than real-time** (`0.2–0.5` RTF) | Near-cloud naturalness, 54 voices, supports **custom voice embedding blending** | **Primary Local Voice (Recommended)** |
| **`Piper` (ONNX)** | MIT (engine) | `20–130 MB` | **5x–100x faster than real-time** (`0.01–0.2` RTF) | Clean but noticeably more synthetic | Ultra-light laptop fallback |
| **`Chatterbox` / `Sesame CSM-1B`** | MIT / Apache-2.0 | `500 MB–2 GB` | Too slow on CPU (requires GPU) | Expressive zero-shot voice cloning & natural turn-taking | **Future Home Server Rack (24 GB+ GPU)** |

#### Custom Voice Identity & Containment DSP (No Cloud Needed)
- **Voice Embedding Blending:** Kokoro supports linear blending of voice vectors (e.g., `70%` deep calm British male + `30%` dry neutral voice) into a unique `nadir_voice.bin` embedding that matches no stock preset.
- **Diegetic Containment DSP (Web Audio API):** Passing Kokoro's clean WAV output through a subtle, toggleable Web Audio chain (gentle `300 Hz – 4.2 kHz` cockpit bandpass + faint warm chassis resonance + soft click-in/click-out squelch) places Nadir audibly inside the YTEC fusion containment core.

### Speech-to-Text (Hands-Free Cockpit Push-to-Talk)
- **`whisper.cpp` (`base.en` or `tiny.en`, MIT, `75–140 MB`)** or **`Moonshine` (ONNX, `~60 MB`):** Runs in `< 300 ms` on CPU.
- **Push-to-Talk (PTT) Only:** Bound to a global hotkey (or HOTAS button mapped via joystick software); never always-listening, zero hot-mic triggers in Discord voice wings.

---

## 2. End-to-End Cockpit Audio Flow (Zero GPU Contention)

```text
[HOTAS / Keybind PTT]
        │
        ▼ (~250 ms CPU)
  whisper.cpp / Moonshine STT
        │
        ▼ (~93 ms CPU)
  SQLite Lore Vault + Live HIP 88323 Telemetry + [UI CONTEXT]
        │
        ▼ (~8–12 tok/s CPU on Ryzen 5900X; or 80+ tok/s on future Rack GPU)
  Nadir v2 (Qwen3.5-4B Thinking) -> <think>...</think> stripped -> spoken reply
        │
        ▼ (~0.3s CPU, sentence-streamed)
  Kokoro-82M ONNX + Subtle Containment DSP -> Headset Audio
```

---

## 3. Multimodal Vision: Read-Only Screen Capture & VLM Fine-Tuning

Because **`Qwen/Qwen3.5-4B` is natively a Vision-Language Model (VLM)** and your local `llama.cpp` build (`mtmd.dll` / `llama-server --mmproj`) already supports multimodal projectors, giving Nadir sight requires zero external cloud APIs and zero game hooks.

### A. Event-Driven Keyframe Capture (Not 60 FPS Video)
- **Strictly Read-Only & EULA-Safe:** Captures the Elite Dangerous window via standard Windows Desktop Duplication (DXGI) or `CopyFromScreen`, identical to OBS Studio or Discord screenshare (no memory reading, no DLL injection, no input automation).
- **On-Demand Sight ("Look at this"):** Triggering Push-to-Talk with a visual question grabs **one downscaled frame (`768×432` or `1024×576` JPEG)** in `~15 ms` and attaches it to that turn.
- **Event-Triggered Sight:** Optionally capture a single frame on meaningful journal transitions (`Touchdown`, `ApproachBody`, `ScanOrganic`, `Interdicted`) rather than burning compute on idle frames.
- **Vision + Hard Telemetry Fusion:** VLMs are weak at reading tiny orange cockpit digits. Pairing the frame with live `Status.json` + journal JSON gives Nadir exact numbers from telemetry and focuses vision purely on what journals cannot report: **terrain flatness, Pulse Wave Analyzer core glow, exobiology silhouettes, radar hollow-vs-solid icons, cockpit damage/caustic effects, and lighting/atmosphere**.

### B. Visual Fine-Tuning Recipe
A VLM has three components: **Vision Encoder (ViT)** -> **Multimodal Projector (`mmproj`)** -> **Language Backbone (`Qwen3.5-4B`)**.
- **Training Recipe:** Freeze the Vision Encoder, and run QLoRA on the **Projector + Language Backbone** using `(screenshot + live Status.json/journal metadata + question) -> (<think>...</think> + grounded answer)` triples.
- **Target Domains:**
  - **Mining:** Distinguishing bright orange/black-grid Pulse Wave Analyzer motherlode core asteroids from duds, and reading surface/planetary terrain seams for the Rhino.
  - **Cockpit & Combat HUD:** Hollow vs solid radar triangles (CMDR vs NPC), caustic/heat visual warnings, subsystem target health, and shield ring state.
  - **Exploration & Exobiology:** Recognizing flat vs jagged landing terrain, crater walls, and visual flora silhouettes (`Tubus`, `Stratum`, `Bacterium`).
- **Built-In Data Flywheel:** Every in-game screenshot already paired with live `Status.json` and journal context becomes a ready-made labeled multimodal example.

### C. Hardware Latency: Local CPU vs Future Home Rack
- **Today (while Elite Dangerous uses your RTX 3070):** Running `Qwen3.5-4B` + `--mmproj` on CPU encodes one `768×432` frame in **~2–4 seconds** with **zero VRAM stolen from the game**. Ideal for on-demand *"look at this"* turns; not meant for continuous video.
- **Future Home Server Rack (24 GB+ GPU):** Encodes a `1024×576` frame in **`< 80 ms`** and replies at `80+ tok/s`, unlocking an optional low-FPS **ambient co-pilot watch mode** (1 frame every 5–10 seconds over Tailscale).
