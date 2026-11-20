"""Speaker identification for the relay: who is talking to PersonaPlex?

ECAPA-TDNN (speechbrain/spkrec-ecapa-voxceleb) turns ~2 s of speech into a 192-d embedding.
Enrolled people live in speakers.json as {name: embedding}. During a conversation the
microphone PCM is fed in continuously; every `hop` seconds the last `window` seconds of voiced
audio are embedded and compared (cosine) against the profiles.

Usage from Python:
    sid = SpeakerIdentifier(profiles_path)
    sid.load_model()                    # slow (first run downloads ~80 MB)
    sid.feed(pcm_float32, sample_rate)  # streaming
    result = sid.poll()                 # -> {"speaker": "Sam", "score": 0.61, ...} or None
    sid.enroll("Sam", pcm_float32, sample_rate)
"""

import json
import threading
import time
from pathlib import Path

import numpy as np

MODEL_RATE = 16000
MODEL_ID = "speechbrain/spkrec-ecapa-voxceleb"


def _frame_rms(x: np.ndarray, frame: int) -> np.ndarray:
    n = len(x) // frame
    if n == 0:
        return np.zeros(0, dtype=np.float32)
    f = x[: n * frame].reshape(n, frame)
    return np.sqrt((f * f).mean(axis=1))


def voiced_only(x: np.ndarray, rate: int, thresh: float = 0.01, frame_ms: int = 20) -> np.ndarray:
    """Crude energy VAD: keep 20 ms frames whose RMS is above `thresh`."""
    frame = rate * frame_ms // 1000
    rms = _frame_rms(x, frame)
    if len(rms) == 0:
        return x[:0]
    keep = rms > thresh
    f = x[: len(rms) * frame].reshape(len(rms), frame)
    return f[keep].reshape(-1)


def resample(x: np.ndarray, src: int, dst: int) -> np.ndarray:
    if src == dst:
        return x.astype(np.float32, copy=False)
    import torch
    import torchaudio.functional as AF
    t = torch.from_numpy(np.array(x, dtype=np.float32))  # copy: frombuffer() arrays are read-only
    return AF.resample(t, src, dst).numpy()


class SpeakerIdentifier:
    def __init__(self, profiles_path: Path, window: float = 3.0, hop: float = 0.5,
                 min_voiced: float = 1.2, threshold: float = 0.35, vad_thresh: float = 0.01,
                 cache_dir: Path | None = None, min_enroll: float = 4.0):
        self.profiles_path = Path(profiles_path)
        self.window, self.hop, self.min_voiced = window, hop, min_voiced
        self.threshold, self.vad_thresh = threshold, vad_thresh
        self.min_enroll = min_enroll
        self.cache_dir = cache_dir or (self.profiles_path.parent / "pretrained_models")
        self.model = None
        self.lock = threading.Lock()          # model + buffer
        self.profiles: dict[str, np.ndarray] = {}
        self.buf = np.zeros(0, dtype=np.float32)   # rolling PCM at MODEL_RATE
        self.last_eval = 0.0
        self.history: list[tuple[str, float]] = []  # recent (name, score) for smoothing
        self.current: dict | None = None
        self._load_profiles()

    # ---- model
    def load_model(self):
        from speechbrain.inference.speaker import EncoderClassifier
        t = time.perf_counter()
        self.model = EncoderClassifier.from_hparams(source=MODEL_ID, savedir=str(self.cache_dir),
                                                    run_opts={"device": "cpu"})
        self.model.eval()
        return time.perf_counter() - t

    def embed(self, pcm16k: np.ndarray) -> np.ndarray:
        import torch
        with torch.no_grad():
            wav = torch.from_numpy(np.ascontiguousarray(pcm16k, dtype=np.float32)).unsqueeze(0)
            e = self.model.encode_batch(wav).squeeze().cpu().numpy().astype(np.float32)
        return e / (np.linalg.norm(e) + 1e-8)

    # ---- profiles
    def _load_profiles(self):
        if self.profiles_path.exists():
            raw = json.loads(self.profiles_path.read_text())
            self.profiles = {k: np.asarray(v["embedding"], dtype=np.float32) for k, v in raw.items()}

    def _save_profiles(self, meta: dict | None = None):
        raw = {}
        if self.profiles_path.exists():
            raw = json.loads(self.profiles_path.read_text())
        for k, v in self.profiles.items():
            raw.setdefault(k, {})
            raw[k]["embedding"] = [float(x) for x in v]
            if meta and k in meta:
                raw[k].update(meta[k])
        raw = {k: v for k, v in raw.items() if k in self.profiles}
        self.profiles_path.write_text(json.dumps(raw, indent=1))

    def list_profiles(self) -> list[dict]:
        raw = json.loads(self.profiles_path.read_text()) if self.profiles_path.exists() else {}
        return [{"name": k, "seconds": v.get("seconds"), "enrolled_at": v.get("enrolled_at")} for k, v in raw.items()]

    def remove(self, name: str) -> bool:
        with self.lock:
            if name not in self.profiles:
                return False
            del self.profiles[name]
            self._save_profiles()
            return True

    def enroll(self, name: str, pcm: np.ndarray, rate: int) -> dict:
        """Average the embeddings of 2 s chunks of voiced audio. Needs >= 4 s of speech."""
        x = voiced_only(resample(pcm, rate, MODEL_RATE), MODEL_RATE, self.vad_thresh)
        secs = len(x) / MODEL_RATE
        if secs < self.min_enroll:
            raise ValueError(f"only {secs:.1f}s of speech detected; need at least {self.min_enroll:g}s (speak louder or longer)")
        chunk = 2 * MODEL_RATE
        embs = []
        with self.lock:
            for i in range(0, len(x) - chunk + 1, chunk):
                embs.append(self.embed(x[i:i + chunk]))
            if len(x) % chunk > MODEL_RATE:   # tail of at least 1 s
                embs.append(self.embed(x[-(len(x) % chunk):]))
            e = np.mean(embs, axis=0)
            e /= np.linalg.norm(e) + 1e-8
            # how well does this person separate from the others already enrolled?
            closest = max(((k, float(v @ e)) for k, v in self.profiles.items() if k != name), key=lambda kv: kv[1], default=None)
            self.profiles[name] = e
            self._save_profiles({name: {"seconds": round(secs, 1), "enrolled_at": time.strftime("%Y-%m-%d %H:%M")}})
        return {"name": name, "seconds": round(secs, 1), "chunks": len(embs), "closest_other": closest}

    # ---- streaming
    def feed(self, pcm: np.ndarray, rate: int):
        x = resample(pcm, rate, MODEL_RATE)
        with self.lock:
            self.buf = np.concatenate([self.buf, x])
            keep = int(self.window * MODEL_RATE)
            if len(self.buf) > keep:
                self.buf = self.buf[-keep:]

    def reset(self):
        with self.lock:
            self.buf = self.buf[:0]
            self.history.clear()
            self.current = None
            self.last_eval = 0.0

    def poll(self) -> dict | None:
        """Call every ~hop seconds (from a worker thread). Returns a new result dict or None."""
        now = time.monotonic()
        if now - self.last_eval < self.hop or self.model is None:
            return None
        self.last_eval = now
        with self.lock:
            window = self.buf.copy()
        voiced = voiced_only(window, MODEL_RATE, self.vad_thresh)
        voiced_secs = len(voiced) / MODEL_RATE
        if voiced_secs < self.min_voiced:
            # silence for a whole window: forget the smoothing history
            if voiced_secs < 0.2 and self.history:
                self.history.clear()
                self.current = {"speaker": None, "score": 0.0, "voiced": round(voiced_secs, 2), "t": time.time()}
                return self.current
            return None
        if not self.profiles:
            return {"speaker": None, "score": 0.0, "voiced": round(voiced_secs, 2), "t": time.time(), "no_profiles": True}
        with self.lock:
            e = self.embed(voiced)
            scores = {k: float(v @ e) for k, v in self.profiles.items()}
        best = max(scores, key=scores.get)
        self.history.append((best, scores[best]))
        self.history = self.history[-4:]
        # smoothed decision: average score of the most frequent recent name
        names = [n for n, _ in self.history]
        top = max(set(names), key=names.count)
        avg = float(np.mean([s for n, s in self.history if n == top]))
        speaker = top if avg >= self.threshold else None
        self.current = {"speaker": speaker, "score": round(avg, 3), "best": best, "scores": {k: round(v, 3) for k, v in scores.items()},
                        "voiced": round(voiced_secs, 2), "t": time.time()}
        return self.current
