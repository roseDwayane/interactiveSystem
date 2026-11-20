"""Offline PersonaPlex inference with MLX: stream a user WAV in, write the agent WAV out.

    python offline.py --input-wav ../assets/test/input_assistant.wav --output-wav out.wav -q 4
"""

import argparse
import json
import time
from pathlib import Path

import mlx.core as mx
import numpy as np

import sentencepiece
import sphn
from huggingface_hub import hf_hub_download
from moshi_mlx.utils.sampling import Sampler

from gen import (FRAME_SIZE, SAMPLE_RATE, MimiCodec, PersonaPlexGen, load_model, load_voice_prompt,
                 wrap_with_system_tags)

HF_REPO = "nvidia/personaplex-7b-v1"
DEFAULT_PROMPT = ("You are a wise and friendly teacher. Answer questions or provide advice "
                  "in a clear and engaging way.")
HERE = Path(__file__).resolve().parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input-wav", required=True)
    ap.add_argument("--output-wav", required=True)
    ap.add_argument("--output-text", default=None)
    ap.add_argument("--voice-prompt", default="NATF2", help="NATF0..3, NATM0..3, VARF0..4, VARM0..4")
    ap.add_argument("--text-prompt", default=DEFAULT_PROMPT)
    ap.add_argument("-q", "--quantized", type=int, choices=[4, 8], default=None)
    ap.add_argument("--weights-dir", default=str(HERE.parent / "weights_mlx"))
    ap.add_argument("--seed", type=int, default=42424242)
    ap.add_argument("--temp-audio", type=float, default=0.8)
    ap.add_argument("--temp-text", type=float, default=0.7)
    ap.add_argument("--topk-audio", type=int, default=250)
    ap.add_argument("--topk-text", type=int, default=25)
    ap.add_argument("--mimi", choices=["mlx", "rust"], default="mlx")
    args = ap.parse_args()
    mx.random.seed(args.seed)

    wdir = Path(args.weights_dir)
    name = f"model.q{args.quantized}.safetensors" if args.quantized else "model.bf16.safetensors"
    print(f"loading {wdir / name}")
    model = load_model(wdir / name, args.quantized)
    tok = sentencepiece.SentencePieceProcessor(hf_hub_download(HF_REPO, "tokenizer_spm_32k_3.model"))
    mimi_file = hf_hub_download(HF_REPO, "tokenizer-e351c8d8-checkpoint125.safetensors")
    mimi = MimiCodec(mimi_file, backend=args.mimi)

    gen = PersonaPlexGen(model, Sampler(top_k=args.topk_text, temp=args.temp_text),
                         Sampler(top_k=args.topk_audio, temp=args.temp_audio))
    gen.warmup()
    voice = load_voice_prompt(wdir / "voices" / f"{Path(args.voice_prompt).stem}.npz")
    prompt = tok.encode(wrap_with_system_tags(args.text_prompt)) if args.text_prompt else None

    t0 = time.perf_counter()
    gen.step_system_prompts(voice, prompt)
    print(f"system prompts: {time.perf_counter() - t0:.2f}s")

    pcm, sr = sphn.read(args.input_wav)
    pcm = sphn.resample(pcm, src_sample_rate=sr, dst_sample_rate=SAMPLE_RATE)[0:1]
    total = pcm.shape[-1]
    n_frames = -(-total // FRAME_SIZE)
    pcm = np.pad(pcm, [(0, 0), (0, n_frames * FRAME_SIZE - total)]).astype(np.float32)

    out_frames, text = [], []
    t0 = time.perf_counter()
    for i in range(n_frames):
        out = gen.step(input_tokens=mimi.encode(pcm[0, i * FRAME_SIZE:(i + 1) * FRAME_SIZE]))
        if out is None:
            continue
        out_frames.append(mimi.decode(out[1:9]))
        t = int(out[0])
        if t not in (0, 3):
            piece = tok.id_to_piece(t).replace("▁", " ")
            text.append(piece)
            print(piece, end="", flush=True)
        else:
            text.append(["EPAD", "BOS", "EOS", "PAD"][t])
    dt = time.perf_counter() - t0
    print(f"\n{n_frames} frames in {dt:.1f}s = {dt / n_frames * 1000:.1f} ms/frame "
          f"({n_frames * 0.08 / dt:.2f}x real-time, includes Mimi)")

    out = np.concatenate(out_frames)[:total]
    out = np.pad(out, (0, total - out.shape[-1]))
    sphn.write_wav(args.output_wav, out.astype(np.float32), SAMPLE_RATE)
    print(f"wrote {args.output_wav}")
    if args.output_text:
        with open(args.output_text, "w") as f:
            json.dump(text, f, ensure_ascii=False)


if __name__ == "__main__":
    main()
