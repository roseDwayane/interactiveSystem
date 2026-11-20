# interactiveSystem · NEXUS

An interactive system that layers three visual modes (**Embodied → World → Assistant**) on one web page, driven by a continuous PersonaPlex full-duplex voice session plus head/hand tracking.

Full walkthrough (Traditional Chinese): **[HOW_TO_RUN.md](HOW_TO_RUN.md)**

## Layout

| Path | What it is |
|---|---|
| `nexus.sh` | Launcher: `build` / `local` / `remote` / `ui` |
| `personaplex/` | PersonaPlex (Moshi-based) voice model, MLX port (`personaplex_mlx/`), and the integrated NEXUS web client (`client/src/nexus/`) |
| `Humanoid_Particle_Shader/` | Prototype: particle humanoid (Embodied mode) |
| `World_Cards/` | Prototype: holographic card carousel (World mode) |
| `Closed_Loop_Discovery/` | Prototype: dashboard (Assistant mode) |
| `Head_Hand_Tracking/` | Prototype: MediaPipe head parallax + gestures |
| `tools/pack_hyperscan.py` | Packs the EyeGaze-Multimodal fusion trace for the HYPERSCANNING card |
| `minicpm-o/` | Local MiniCPM-o 4.5 WebRTC demo (Apple Silicon) |

Each prototype folder has its own `how2run.md`.

## Quick start

```bash
./nexus.sh build          # build personaplex/client
./nexus.sh local -q 8     # run the model locally on MLX (needs weights, below)
./nexus.sh ui             # UI only, no voice backend
# open http://localhost:8998
```

## Not in git (download / generate locally)

These are excluded by `.gitignore` because of size or privacy:

- **PersonaPlex MLX weights** → `personaplex/weights_mlx/` (`model.{bf16,q8,q4}.safetensors`, `voices/`). Produce them with `personaplex/personaplex_mlx/convert.py` and `convert_voices.py` (see `personaplex/personaplex_mlx/README.md`).
- **Speaker voiceprints** → `personaplex/personaplex_mlx/speakers.json`. Created when you enroll in the client's **Speakers** panel.
- **MiniCPM-o models and upstream repos** → run `bash minicpm-o/setup.sh` (clones the pinned `MiniCPM-V-CookBook` and `llama.cpp-omni`, then applies `minicpm-o/patches/`), then `bash minicpm-o/start.sh` (downloads the GGUF models).
- **Python venvs / node_modules**: `personaplex/.venv*`, `minicpm-o/.venv`, `*/node_modules`.
- **Demo screen recordings** (`*.MP4`).
