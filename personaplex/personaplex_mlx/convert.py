"""Convert PersonaPlex PyTorch weights to moshi_mlx format, optionally quantized.

    python convert.py --out weights_mlx            # writes model.bf16/q8/q4.safetensors

Only the first 8 depformer steps are kept (see gen.py for why that is lossless).
"""

import argparse
from pathlib import Path

import mlx.core as mx
import mlx.nn as nn
from huggingface_hub import hf_hub_download
from mlx.utils import tree_flatten
from moshi_mlx.models.lm import Lm

from gen import lm_config

DEP_STEPS_IN_CKPT = 16
DEP_STEPS_USED = 8


def convert(pth_t: dict) -> dict:
    cfg = lm_config()
    mlx_t = {}
    mlx_t["out_norm.weight"] = pth_t["out_norm.alpha"][0, 0]
    mlx_t["text_emb.weight"] = pth_t["text_emb.weight"]
    mlx_t["text_linear.weight"] = pth_t["text_linear.weight"]
    for cb in range(cfg.audio_codebooks):
        mlx_t[f"audio_embs.{cb}.weight"] = pth_t[f"emb.{cb}.weight"]
    for k, v in pth_t.items():
        if k.startswith("transformer."):
            if k.endswith(".alpha"):
                v = v[0, 0]
            k = k.replace(".alpha", ".weight").replace(".in_proj_weight", ".in_proj.weight")
            mlx_t[k] = v
    for s in range(DEP_STEPS_USED):
        p = f"depformer.slices.{s}"
        mlx_t[f"{p}.linear_in.weight"] = pth_t[f"depformer_in.{s}.weight"]
        mlx_t[f"{p}.linear_out.weight"] = pth_t[f"linears.{s}.weight"]
        if s == 0:
            mlx_t[f"{p}.emb.weight"] = pth_t["depformer_text_emb.weight"]
        else:
            mlx_t[f"{p}.emb.weight"] = pth_t[f"depformer_emb.{s - 1}.weight"]
        for layer in range(cfg.depformer.transformer.num_layers):
            src = f"depformer.layers.{layer}"
            dst = f"{p}.transformer.layers.{layer}"
            mlx_t[f"{dst}.norm1.weight"] = pth_t[f"{src}.norm1.alpha"][0, 0]
            mlx_t[f"{dst}.norm2.weight"] = pth_t[f"{src}.norm2.alpha"][0, 0]
            mlx_t[f"{dst}.gating.linear_in.weight"] = pth_t[f"{src}.gating.{s}.linear_in.weight"]
            mlx_t[f"{dst}.gating.linear_out.weight"] = pth_t[f"{src}.gating.{s}.linear_out.weight"]
            # Per-step attention weights are stacked along dim 0 for all 16 steps.
            mlx_t[f"{dst}.self_attn.in_proj.weight"] = mx.split(
                pth_t[f"{src}.self_attn.in_proj_weight"], DEP_STEPS_IN_CKPT)[s]
            mlx_t[f"{dst}.self_attn.out_proj.weight"] = mx.split(
                pth_t[f"{src}.self_attn.out_proj.weight"], DEP_STEPS_IN_CKPT)[s]
    return mlx_t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="weights_mlx")
    ap.add_argument("--hf-repo", default="nvidia/personaplex-7b-v1")
    ap.add_argument("--bits", type=int, nargs="+", default=[0, 8, 4],
                    help="0 = bf16 (unquantized)")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    src = hf_hub_download(args.hf_repo, "model.safetensors")
    print(f"loading {src}")
    mlx_t = convert(mx.load(src))

    for bits in args.bits:
        model = Lm(lm_config())
        model.set_dtype(mx.bfloat16)
        model.load_weights(list(mlx_t.items()), strict=True)
        name = "model.bf16.safetensors"
        if bits:
            group_size = 32 if bits == 4 else 64
            nn.quantize(model, bits=bits, group_size=group_size)
            name = f"model.q{bits}.safetensors"
        params = dict(tree_flatten(model.parameters()))
        mx.eval(params)
        mx.save_safetensors(str(out / name), params)
        size = sum(v.nbytes for v in params.values()) / 1e9
        print(f"wrote {out / name} ({size:.2f} GB)")
        del model, params


if __name__ == "__main__":
    main()
