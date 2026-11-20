# PersonaPlex on Apple Silicon (MLX)

Real-time PersonaPlex on a Mac, built on Kyutai's `moshi_mlx`. PersonaPlex has the same
network as Moshi 7B, so the code here only ports the PersonaPlex parts: the
generation loop with teacher forcing, and the voice and text system prompts (see `gen.py`).

## Run

```bash
cd personaplex_mlx
source ../.venv-mlx/bin/activate
python server.py -q 8          # open http://localhost:8998
```

Offline (WAV in, WAV out):

```bash
python offline.py --input-wav ../assets/test/input_assistant.wav --output-wav out.wav -q 8 \
    --voice-prompt NATM1 --text-prompt "You enjoy having a good conversation."
```

## Measured on an M4 Pro (48 GB), per 80 ms frame

| weights | LM step | vs. PyTorch (text / audio KL) | notes |
|---|---|---|---|
| bf16 (15.4 GB) | 68 ms | 0.0004 / 0.0013 | too tight once Mimi is added |
| **q8 (8.2 GB)** | **40 ms** | **0.0006 / 0.0020** | **recommended**: about 51 ms/frame end to end in the server |
| q4 (4.8 GB) | 27 ms | 0.029 / 0.103 | fastest, with a clear quality loss |

Mimi codec: `--mimi mlx` (default, about 8 ms on the GPU) or `--mimi rust` (rustymimi, about 36 ms on the CPU,
slightly closer to the PyTorch codes).

## Files

- `gen.py`: `PersonaPlexGen`, a port of `moshi.models.lm.LMGen`, plus `MimiCodec`
- `convert.py`: PyTorch weights → `../weights_mlx/model.{bf16,q8,q4}.safetensors`
- `convert_voices.py`: voice prompts `.pt` → `.npz` (run with the PyTorch venv `../.venv`)
- `server.py`: web UI server using the same websocket protocol as `moshi.server`
- `offline.py`, `test_client.py`: offline inference and an end-to-end websocket test
- `dump_torch_reference.py` + `validate.py`: step-by-step comparison against the PyTorch model

## Validation

`validate.py` replays a PyTorch run, forcing the same sampled tokens, and checks two things.
First, the token bookkeeping: input tokens are identical at all 89 prompt steps and all
500 conversation steps. Second, it compares the text and audio logits.
