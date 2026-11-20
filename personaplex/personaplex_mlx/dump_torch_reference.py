"""Record a PyTorch reference run for validating the MLX port (run with the torch venv).

Saves, for every LM step (system prompts + conversation): the model input tokens, and for
conversation steps: the user codes fed in, the tokens actually used (sampled or forced)
and the text/depformer logits.
"""

import argparse

import numpy as np
import sentencepiece
import torch
from huggingface_hub import hf_hub_download

from moshi.models import loaders
from moshi.models.lm import (LMGen, encode_from_sphn, load_audio, _iterate_audio)
from moshi.offline import wrap_with_system_tags, seed_all, _get_voice_prompt_dir

DEFAULT_PROMPT = ("You are a wise and friendly teacher. Answer questions or provide advice "
                  "in a clear and engaging way.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input-wav", required=True)
    ap.add_argument("--voice", default="NATF2")
    ap.add_argument("--text-prompt", default=DEFAULT_PROMPT)
    ap.add_argument("--max-steps", type=int, default=10**9)
    ap.add_argument("--out", required=True)
    ap.add_argument("--device", default="mps")
    args = ap.parse_args()
    seed_all(42424242)
    repo = loaders.DEFAULT_REPO
    dev = args.device

    mimi = loaders.get_mimi(hf_hub_download(repo, loaders.MIMI_NAME), dev)
    tok = sentencepiece.SentencePieceProcessor(hf_hub_download(repo, loaders.TEXT_TOKENIZER_NAME))
    lm = loaders.get_moshi_lm(hf_hub_download(repo, loaders.MOSHI_NAME), device=dev)
    lm.eval()
    gen = LMGen(lm, device=dev, audio_silence_frame_cnt=int(0.5 * mimi.frame_rate),
                sample_rate=mimi.sample_rate, frame_rate=mimi.frame_rate, return_logits=True)
    mimi.streaming_forever(1)
    gen.streaming_forever(1)

    all_inputs = []
    orig_prepare = gen.prepare_step_input

    def prepare(*a, **kw):
        r = orig_prepare(*a, **kw)
        if r is not None:
            all_inputs.append(r[0][0, :, 0].cpu().numpy().copy())
        return r
    gen.prepare_step_input = prepare

    voice_dir = _get_voice_prompt_dir(None, repo)
    gen.load_voice_prompt_embeddings(f"{voice_dir}/{args.voice}.pt")
    prompt_tokens = tok.encode(wrap_with_system_tags(args.text_prompt))
    gen.text_prompt_tokens = prompt_tokens
    with torch.no_grad():
        gen.reset_streaming()
        mimi.reset_streaming()
        gen.step_system_prompts(mimi)
        mimi.reset_streaming()
        n_prompt_steps = len(all_inputs)

        audio = load_audio(args.input_wav, mimi.sample_rate)
        user_codes, used, text_logits, audio_logits, outs = [], [], [], [], []
        for enc in encode_from_sphn(mimi, _iterate_audio(audio, sample_interval_size=gen._frame_size, pad=True), max_batch=1):
            for c in range(enc.shape[-1]):
                if len(user_codes) >= args.max_steps:
                    break
                codes = enc[:, :, c:c + 1]
                out, logits = gen.step(codes)
                state = gen._streaming_state
                tp = (state.offset - 1) % state.cache.shape[2]
                user_codes.append(codes[0, :, 0].cpu().numpy())
                used.append(state.cache[0, :, tp].cpu().numpy().copy())
                text_logits.append(logits[0][0, 0, 0].float().cpu().numpy())
                audio_logits.append(logits[1][0].float().cpu().numpy())
                outs.append(np.full(9, -9) if out is None else out[0, :, 0].cpu().numpy())

    np.savez(args.out, prompt_tokens=np.array(prompt_tokens), n_prompt_steps=n_prompt_steps,
             all_inputs=np.stack(all_inputs), user_codes=np.stack(user_codes), used=np.stack(used),
             text_logits=np.stack(text_logits).astype(np.float32),
             audio_logits=np.stack(audio_logits).astype(np.float32), outs=np.stack(outs))
    print(f"saved {args.out}: {n_prompt_steps} prompt steps, {len(user_codes)} conversation steps")
    text = "".join(tok.id_to_piece(int(o[0])).replace("▁", " ") for o in outs if o[0] not in (-9, 0, 3))
    print("text:", text)


if __name__ == "__main__":
    main()
