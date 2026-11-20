"""Convert the pre-computed PersonaPlex voice prompts (.pt, torch pickles) to .npz.

Run with the PyTorch venv (needs torch):
    ../.venv/bin/python convert_voices.py --out ../weights_mlx/voices
"""

import argparse
import tarfile
from pathlib import Path

import numpy as np
import torch
from huggingface_hub import hf_hub_download


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="../weights_mlx/voices")
    ap.add_argument("--hf-repo", default="nvidia/personaplex-7b-v1")
    args = ap.parse_args()

    tgz = Path(hf_hub_download(args.hf_repo, "voices.tgz"))
    src = tgz.parent / "voices"
    if not src.exists():
        with tarfile.open(tgz, "r:gz") as tar:
            tar.extractall(path=tgz.parent)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for pt in sorted(src.glob("*.pt")):
        state = torch.load(pt, map_location="cpu", weights_only=True)
        emb = state["embeddings"].float().numpy()  # [N, 1, 1, 4096], bf16 -> f32 is lossless
        cache = state["cache"][0].numpy().astype(np.int64)  # [17, CT]
        np.savez(out / f"{pt.stem}.npz", embeddings=emb, cache=cache)
        print(f"{pt.stem}: {emb.shape[0]} frames")


if __name__ == "__main__":
    main()
