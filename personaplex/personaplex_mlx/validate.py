"""Validate the MLX port against a PyTorch reference run, and benchmark it.

    python validate.py --ref ../validation/torch_ref.npz --weights ../weights_mlx --quant bf16 q8 q4
"""

import argparse
import time
from pathlib import Path

import mlx.core as mx
import numpy as np
from moshi_mlx.utils.sampling import Sampler

from gen import PersonaPlexGen, load_model, load_voice_prompt


def softmax(x, t=1.0):
    x = x / t
    x = x - x.max(-1, keepdims=True)
    e = np.exp(x)
    return e / e.sum(-1, keepdims=True)


def kl(p_logits, q_logits, t):
    p, q = softmax(p_logits, t), softmax(q_logits, t)
    return float((p * (np.log(p + 1e-12) - np.log(q + 1e-12))).sum(-1).mean())


def compare(name, ref, got, t):
    ref, got = ref.astype(np.float64), got.astype(np.float64)
    cos = (ref * got).sum(-1) / (np.linalg.norm(ref, axis=-1) * np.linalg.norm(got, axis=-1))
    top1 = (ref.argmax(-1) == got.argmax(-1)).mean()
    print(f"  {name:12s} cos min/mean={cos.min():.5f}/{cos.mean():.5f}  "
          f"top1 agree={top1 * 100:.1f}%  KL(T={t})={kl(ref, got, t):.5f}")


def run_forced(model, ref, voice):
    gen = PersonaPlexGen(model, Sampler(top_k=25, temp=0.7), Sampler(top_k=250, temp=0.8))
    inputs = []
    orig = gen._prepare

    def prepare(*a, **kw):
        r = orig(*a, **kw)
        if r is not None:
            inputs.append(r[0])
        return r
    gen._prepare = prepare

    gen.reset()
    gen.step_system_prompts(voice, [int(x) for x in ref["prompt_tokens"]])
    n_prompt = int(ref["n_prompt_steps"])
    ok_prompt = len(inputs) == n_prompt and np.array_equal(np.stack(inputs), ref["all_inputs"][:n_prompt])
    print(f"  system-prompt steps: {len(inputs)} (ref {n_prompt}), input tokens identical: {ok_prompt}")

    text_l, audio_l, outs = [], [], []
    for i in range(len(ref["user_codes"])):
        used = ref["used"][i]
        out, logits = gen.step(input_tokens=ref["user_codes"][i], force_text=used[0],
                               force_audio=used[1:9], return_logits=True)
        text_l.append(logits[0])
        audio_l.append(logits[1])
        outs.append(np.full(9, -9) if out is None else out)
    all_in = np.stack(inputs)
    conv_ok = np.array_equal(all_in, ref["all_inputs"])
    outs_ok = np.array_equal(np.stack(outs), ref["outs"][:, :9])
    print(f"  conversation input tokens identical: {conv_ok}, output tokens identical: {outs_ok}")
    compare("text", ref["text_logits"], np.stack(text_l), 0.7)
    compare("audio cb1-8", ref["audio_logits"][:, :8], np.stack(audio_l), 0.8)


def benchmark(model, voice, prompt_tokens, user_codes, n=200):
    gen = PersonaPlexGen(model, Sampler(top_k=25, temp=0.7), Sampler(top_k=250, temp=0.8))
    gen.warmup()
    t = time.perf_counter()
    gen.step_system_prompts(voice, prompt_tokens)
    t_prompt = time.perf_counter() - t
    times = []
    for i in range(n):
        t = time.perf_counter()
        gen.step(input_tokens=user_codes[i % len(user_codes)])
        times.append(time.perf_counter() - t)
    times = np.array(times[10:]) * 1000
    print(f"  system prompts: {t_prompt:.2f}s | per step: mean {times.mean():.1f} ms, "
          f"p50 {np.median(times):.1f}, p95 {np.percentile(times, 95):.1f}, max {times.max():.1f} "
          f"(budget 80 ms) -> {80 / times.mean():.2f}x real-time")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref", required=True)
    ap.add_argument("--weights", default="../weights_mlx")
    ap.add_argument("--voice", default="NATF2")
    ap.add_argument("--quant", nargs="+", default=["bf16", "q8", "q4"])
    ap.add_argument("--no-validate", action="store_true")
    args = ap.parse_args()
    ref = dict(np.load(args.ref))
    voice = load_voice_prompt(Path(args.weights) / "voices" / f"{args.voice}.npz")
    mx.random.seed(0)
    for q in args.quant:
        bits = None if q == "bf16" else int(q[1:])
        print(f"== {q}")
        model = load_model(Path(args.weights) / f"model.{q}.safetensors", bits)
        if not args.no_validate:
            run_forced(model, ref, voice)
        benchmark(model, voice, [int(x) for x in ref["prompt_tokens"]], ref["user_codes"])
        del model
        mx.clear_cache()


if __name__ == "__main__":
    main()
