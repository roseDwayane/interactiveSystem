"""PersonaPlex inference on Apple Silicon with MLX.

The network itself is architecturally identical to Kyutai's Moshi 7B (moshiko), so we
reuse `moshi_mlx.models.Lm`. What PersonaPlex adds is the generation logic: a token
ring-buffer with a "provided" mask that lets any stream be teacher-forced, which is
used to inject the voice prompt, the text (role) prompt and silences before the
conversation starts. `PersonaPlexGen` is a line-by-line port of `moshi.models.lm.LMGen`
from the PyTorch package, with two shortcuts that do not change the output:

* Only the first 8 depformer steps (agent audio) are computed. PersonaPlex's depformer
  has 16 steps, but steps 8..15 predict the *user* stream, which is always provided
  from the microphone, so their samples are discarded. The depformer is causal over
  steps, so dropping the trailing ones does not affect the first 8.
* When text and all agent audio codebooks are provided (every system-prompt step),
  sampling and the depformer are skipped: only the main transformer runs, to fill
  its KV cache.
"""

from __future__ import annotations

import time
from pathlib import Path
from typing import Optional

import mlx.core as mx
import mlx.nn as nn
import numpy as np
from moshi_mlx.models.lm import Lm, config_v0_1
from moshi_mlx.utils.sampling import Sampler

TEXT_CARD = 32000
CARD = 2048
DELAYS = [0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1]
NUM_CODEBOOKS = len(DELAYS)  # 1 text + 8 agent audio + 8 user audio
AUDIO_PER_STREAM = 8
MAX_DELAY = max(DELAYS)
CT = MAX_DELAY + 3  # ring buffer length, same as the PyTorch implementation
CONTEXT = 3000  # main transformer KV-cache length (PyTorch: context=3000)

ZERO_TEXT = 3  # text padding token
UNGENERATED = -2
SILENCE_TOKENS = np.array([948, 243, 1178, 546, 1736, 1030, 1978, 2008], dtype=np.int64)
SINE_TOKENS = np.array([430, 1268, 381, 1611, 1095, 1495, 56, 472], dtype=np.int64)
INITIAL = np.array([TEXT_CARD] + [CARD] * (NUM_CODEBOOKS - 1), dtype=np.int64)

SAMPLE_RATE = 24000
FRAME_RATE = 12.5
FRAME_SIZE = int(SAMPLE_RATE / FRAME_RATE)  # 1920


def lm_config():
    cfg = config_v0_1()
    cfg.transformer.max_seq_len = CONTEXT
    return cfg


def load_model(weights: str | Path, quantized: Optional[int] = None) -> Lm:
    """Load converted weights (see convert.py). `quantized` must match the file."""
    model = Lm(lm_config())
    model.set_dtype(mx.bfloat16)
    if quantized is not None:
        group_size = 32 if quantized == 4 else 64
        nn.quantize(model, bits=quantized, group_size=group_size)
    model.load_weights(str(weights), strict=True)
    mx.eval(model.parameters())
    return model


def wrap_with_system_tags(text: str) -> str:
    cleaned = text.strip()
    if cleaned.startswith("<system>") and cleaned.endswith("<system>"):
        return cleaned
    return f"<system> {cleaned} <system>"


def load_voice_prompt(path: str | Path) -> tuple[np.ndarray, np.ndarray]:
    """Load a voice prompt converted by convert_voices.py: (embeddings [N,1,1,D], cache [17,CT])."""
    data = np.load(path)
    return data["embeddings"], data["cache"]


class PersonaPlexGen:
    def __init__(
        self,
        model: Lm,
        text_sampler: Sampler,
        audio_sampler: Sampler,
        audio_silence_frame_cnt: int = int(0.5 * FRAME_RATE),
    ):
        self.model = model
        self.text_sampler = text_sampler
        self.audio_sampler = audio_sampler
        self.audio_silence_frame_cnt = audio_silence_frame_cnt
        self.reset()

    # ------------------------------------------------------------------ state
    def reset(self):
        for c in self.model.transformer_cache:
            c.reset()
        self.cache = np.full((NUM_CODEBOOKS, CT), UNGENERATED, dtype=np.int64)
        self.provided = np.zeros((NUM_CODEBOOKS, CT), dtype=bool)
        self.offset = 0

    # ------------------------------------------------------------ token logic
    def _prepare(self, input_tokens=None, moshi_tokens=None, text_token=None):
        """Port of LMGen.prepare_step_input. Returns None on the very first step."""
        cache, provided, off = self.cache, self.provided, self.offset
        if input_tokens is not None:
            for q in range(AUDIO_PER_STREAM):
                k = AUDIO_PER_STREAM + 1 + q
                wp = (off + DELAYS[k]) % CT
                cache[k, wp] = input_tokens[q]
                provided[k, wp] = True
        if moshi_tokens is not None:
            for q in range(AUDIO_PER_STREAM):
                k = 1 + q
                wp = (off + DELAYS[k]) % CT
                cache[k, wp] = moshi_tokens[q]
                provided[k, wp] = True
        if text_token is not None:
            wp = (off + DELAYS[0]) % CT
            cache[0, wp] = text_token
            provided[0, wp] = True
        for k, delay in enumerate(DELAYS):
            if off <= delay:
                cache[k, off % CT] = INITIAL[k]
                provided[k, off % CT] = True
        if off == 0:
            cache[:, 0] = INITIAL
            self.offset += 1
            return None
        mip = (off - 1) % CT
        tp = off % CT
        return cache[:, mip].copy(), provided[:, tp].copy(), cache[:, tp].copy(), mip, tp

    def _embed(self, tokens: np.ndarray) -> mx.array:
        m = self.model
        ids = mx.array(tokens.astype(np.int32)).reshape(NUM_CODEBOOKS, 1, 1)
        xs = m.text_emb(ids[0])
        for i, emb in enumerate(m.audio_embs):
            xs = xs + emb(ids[1 + i])
        return xs  # [1, 1, D]

    def _depformer(self, transformer_out, prev, provided_, target_, force_audio=None, return_logits=False):
        m = self.model
        for c in m.depformer_cache:
            c.reset()
        tokens, logits_out = [], []
        for cb, sl in enumerate(m.depformer.slices):
            xs = sl.linear_in(transformer_out) + sl.emb(prev.reshape(1, 1))
            xs = sl.transformer(xs, cache=m.depformer_cache)
            logits = sl.linear_out(xs)[:, 0]  # [1, card]
            if return_logits:
                logits_out.append(logits.astype(mx.float32))
            if force_audio is not None:
                tok = mx.array([int(force_audio[cb])], dtype=mx.int32)
            else:
                tok, _ = self.audio_sampler(logits.astype(mx.float32))
                tok = tok.reshape(1)
            tokens.append(tok)
            if provided_[1 + cb]:
                prev = mx.array([int(target_[1 + cb])], dtype=mx.int32)
            else:
                prev = tok
        audio = mx.concatenate(tokens)
        return audio, (mx.concatenate(logits_out) if return_logits else None)

    def _process(self, transformer_out, provided_, target_, mip, tp,
                 force_text=None, force_audio=None, return_logits=False):
        """Port of LMGen.process_transformer_output."""
        m = self.model
        need_text = not provided_[0]
        need_audio = not provided_[1 : 1 + AUDIO_PER_STREAM].all()
        text_logits = audio_logits = None
        sampled_text = sampled_audio = None
        if need_text or need_audio or return_logits:
            transformer_out = m.out_norm(transformer_out)
            text_logits = m.text_linear(transformer_out)[:, 0]  # [1, text_card]
            if force_text is not None:
                sampled_text = mx.array([int(force_text)], dtype=mx.int32)
            else:
                sampled_text, _ = self.text_sampler(text_logits.astype(mx.float32))
                sampled_text = sampled_text.reshape(1)
            if provided_[0]:
                next_text = mx.array([int(target_[0])], dtype=mx.int32)
            else:
                next_text = sampled_text
            sampled_audio, audio_logits = self._depformer(
                transformer_out, next_text, provided_, target_, force_audio, return_logits
            )
            to_eval = [sampled_text, sampled_audio]
            if return_logits:
                to_eval += [text_logits, audio_logits]
            mx.eval(*to_eval)
        else:
            mx.eval(transformer_out)

        self.provided[:, mip] = False
        if sampled_text is not None and not self.provided[0, tp]:
            self.cache[0, tp] = int(sampled_text.item())
        if sampled_audio is not None:
            sa = np.array(sampled_audio)
            for i in range(AUDIO_PER_STREAM):
                if not self.provided[1 + i, tp]:
                    self.cache[1 + i, tp] = sa[i]

        logits = None
        if return_logits:
            logits = (np.array(text_logits.astype(mx.float32))[0], np.array(audio_logits))

        if self.offset <= MAX_DELAY:
            self.offset += 1
            return None, logits
        idx = [(self.offset - MAX_DELAY + DELAYS[k]) % CT for k in range(1 + AUDIO_PER_STREAM)]
        out = np.array([self.cache[k, idx[k]] for k in range(1 + AUDIO_PER_STREAM)], dtype=np.int64)
        self.offset += 1
        return out, logits

    # ------------------------------------------------------------- public API
    def step(self, input_tokens=None, moshi_tokens=None, text_token=None,
             force_text=None, force_audio=None, return_logits=False):
        """One 80ms frame. Returns [text, a1..a8] tokens (or None while warming up the delays)."""
        prepared = self._prepare(input_tokens, moshi_tokens, text_token)
        if prepared is None:
            return (None, None) if return_logits else None
        input_, provided_, target_, mip, tp = prepared
        self.last_input = input_
        out = self.model.transformer(self._embed(input_), cache=self.model.transformer_cache)
        res, logits = self._process(out, provided_, target_, mip, tp, force_text, force_audio, return_logits)
        return (res, logits) if return_logits else res

    def step_embeddings(self, embeddings: mx.array):
        """Port of LMGen.step_embeddings, used to replay a pre-computed voice prompt."""
        dummy = INITIAL
        while True:
            prepared = self._prepare(
                input_tokens=dummy[1 : 1 + AUDIO_PER_STREAM],
                moshi_tokens=dummy[1 + AUDIO_PER_STREAM :],
                text_token=ZERO_TEXT,
            )
            if prepared is not None:
                break
        _, provided_, target_, mip, tp = prepared
        out = self.model.transformer(embeddings, cache=self.model.transformer_cache)
        self._process(out, provided_, target_, mip, tp)

    def step_system_prompts(self, voice_prompt: tuple[np.ndarray, np.ndarray],
                            text_prompt_tokens: Optional[list[int]], is_alive=None):
        """Voice prompt -> silence -> text prompt -> silence, as in LMGen.step_system_prompts."""
        embeddings, voice_cache = voice_prompt
        for e in embeddings:
            self.step_embeddings(mx.array(e).astype(mx.bfloat16))
        self.cache[...] = voice_cache
        self._silence()
        for tok in text_prompt_tokens or []:
            self.step(moshi_tokens=SILENCE_TOKENS, text_token=tok, input_tokens=SINE_TOKENS)
        self._silence()

    def _silence(self):
        for _ in range(self.audio_silence_frame_cnt):
            self.step(moshi_tokens=SILENCE_TOKENS, text_token=ZERO_TEXT, input_tokens=SINE_TOKENS)

    def warmup(self, n: int = 4):
        for _ in range(n):
            self.step(input_tokens=SINE_TOKENS)
        self.reset()


def timed(fn):
    t = time.perf_counter()
    r = fn()
    return r, time.perf_counter() - t


class MimiCodec:
    """Streaming Mimi encoder/decoder, one 80ms frame at a time.

    backend="mlx" runs on the GPU (~4 ms encode + ~4 ms decode per frame on an M4 Pro);
    backend="rust" uses rustymimi on the CPU (~18 ms + ~17 ms).
    """

    def __init__(self, weights: str, backend: str = "mlx"):
        self.backend = backend
        self.weights = weights
        if backend == "mlx":
            from moshi_mlx.models import mimi as mm
            self.mimi = mm.Mimi(mm.mimi_202407(32))
            self.mimi.load_pytorch_weights(weights, strict=True)
            self.mimi.warmup()
        elif backend != "rust":
            raise ValueError(f"unknown mimi backend {backend}")
        self.reset()

    def reset(self):
        if self.backend == "mlx":
            self.mimi.reset_all()
        else:
            import rustymimi
            self.mimi = rustymimi.Tokenizer(self.weights, num_codebooks=8)

    def encode(self, frame: np.ndarray) -> np.ndarray:
        """[FRAME_SIZE] float32 -> [8] int64"""
        x = frame.reshape(1, 1, FRAME_SIZE).astype(np.float32)
        if self.backend == "mlx":
            codes = self.mimi.encode_step(mx.array(x))[:, :AUDIO_PER_STREAM]
            return np.array(codes)[0, :, 0].astype(np.int64)
        return np.array(self.mimi.encode_step(x))[0, :AUDIO_PER_STREAM, 0].astype(np.int64)

    def decode(self, tokens: np.ndarray) -> np.ndarray:
        """[8] int -> [FRAME_SIZE] float32"""
        t = tokens.astype(np.uint32).reshape(1, AUDIO_PER_STREAM, 1)
        if self.backend == "mlx":
            return np.array(self.mimi.decode_step(mx.array(t)))[0, 0]
        return np.array(self.mimi.decode_step(t))[0, 0]
