"""PersonaPlex real-time server on MLX, protocol-compatible with the PersonaPlex web UI.

    python server.py -q 4            # then open http://localhost:8998

Browsers allow microphone access on http://localhost, so no certificate is needed locally.
Pass --ssl DIR (containing cert.pem and key.pem) to serve https instead.
"""

import argparse
import asyncio
import concurrent.futures
import os
import ssl
import tarfile
import time
from pathlib import Path

import aiohttp
import mlx.core as mx
import numpy as np

import sentencepiece
import sphn
from aiohttp import web
from huggingface_hub import hf_hub_download
from moshi_mlx.utils.sampling import Sampler

from gen import (FRAME_SIZE, SAMPLE_RATE, MimiCodec, PersonaPlexGen, load_model, load_voice_prompt,
                 wrap_with_system_tags)
from speaker_service import add_speaker_args, install_speaker_routes, make_speaker_service

HF_REPO = "nvidia/personaplex-7b-v1"
HERE = Path(__file__).resolve().parent


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


LOCAL_DIST = HERE.parent / "client" / "dist"


def get_static_dir(static: str | None) -> str:
    """Pick the web UI to serve.

    --static DIR   serve that directory
    --static hf    serve the stock PersonaPlex UI from the HF release (dist.tgz)
    (default)      serve ../client/dist (the particle-head UI) if it has been built, else the HF UI
    """
    if static and static != "hf":
        if not (Path(static) / "index.html").exists():
            raise SystemExit(f"--static {static}: no index.html there")
        return static
    if static != "hf" and (LOCAL_DIST / "index.html").exists():
        return str(LOCAL_DIST)
    if static != "hf":
        log(f"{LOCAL_DIST} not built (run `npm run build` in client/), falling back to the HF UI")
    tgz = Path(hf_hub_download(HF_REPO, "dist.tgz"))
    dist = tgz.parent / "dist"
    if not dist.exists():
        with tarfile.open(tgz, "r:gz") as tar:
            tar.extractall(path=tgz.parent)
    return str(dist)


class ServerState:
    def __init__(self, args, speakers=None):
        # All MLX work happens on this single thread.
        self.pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)
        self.args = args
        self.speakers = speakers  # SpeakerService or None: who is talking (NEXUS identity gate)
        self.lock = asyncio.Lock()
        self.voices_dir = Path(args.weights_dir) / "voices"
        self.mimi_file = hf_hub_download(HF_REPO, "tokenizer-e351c8d8-checkpoint125.safetensors")
        self.tok = sentencepiece.SentencePieceProcessor(hf_hub_download(HF_REPO, "tokenizer_spm_32k_3.model"))
        self._voice_cache = {}
        self.pool.submit(self._load).result()

    def _load(self):
        a = self.args
        name = f"model.q{a.quantized}.safetensors" if a.quantized else "model.bf16.safetensors"
        log(f"loading {Path(a.weights_dir) / name}")
        model = load_model(Path(a.weights_dir) / name, a.quantized)
        self.gen = PersonaPlexGen(model, Sampler(top_k=25, temp=0.7), Sampler(top_k=250, temp=0.8))
        self.gen.warmup()
        self.mimi = MimiCodec(self.mimi_file, backend=a.mimi)
        log(f"model ready (mimi backend: {a.mimi})")

    def _voice(self, name: str):
        stem = Path(name).stem or "NATF2"
        if stem not in self._voice_cache:
            path = self.voices_dir / f"{stem}.npz"
            if not path.exists():
                raise FileNotFoundError(f"voice prompt {stem} not found in {self.voices_dir}")
            self._voice_cache[stem] = load_voice_prompt(path)
        return self._voice_cache[stem]

    # ---- worker-thread functions
    def _start_session(self, voice, prompt_tokens, seed):
        if seed is not None and seed != -1:
            mx.random.seed(seed)
        self.gen.reset()
        t = time.perf_counter()
        self.gen.step_system_prompts(voice, prompt_tokens)
        self.mimi.reset()
        return time.perf_counter() - t

    def _process_frame(self, frame: np.ndarray):
        out = self.gen.step(input_tokens=self.mimi.encode(frame))
        if out is None:
            return None, None
        return self.mimi.decode(out[1:9]), int(out[0])

    # ---- websocket handler
    async def handle_chat(self, request):
        ws = web.WebSocketResponse()
        await ws.prepare(request)
        loop = asyncio.get_running_loop()
        q = request.query
        voice_name = q.get("voice_prompt", "NATF2.pt")
        text_prompt = q.get("text_prompt", "")
        seed = int(q["seed"]) if "seed" in q else None
        try:
            voice = self._voice(voice_name)
        except FileNotFoundError as e:
            log(str(e))
            await ws.close()
            return ws
        prompt_tokens = self.tok.encode(wrap_with_system_tags(text_prompt)) if text_prompt else None
        log(f"connection: voice={voice_name} text_prompt={text_prompt!r}")

        close = False
        async with self.lock:
            dt = await loop.run_in_executor(self.pool, self._start_session, voice, prompt_tokens, seed)
            log(f"system prompts done in {dt:.2f}s")
            if ws.closed:
                return ws
            opus_writer = sphn.OpusStreamWriter(SAMPLE_RATE)
            opus_reader = sphn.OpusStreamReader(SAMPLE_RATE)
            await ws.send_bytes(b"\x00")
            spk_stop = asyncio.Event()
            spk_task = asyncio.create_task(self.speakers.poll_loop(spk_stop)) if self.speakers else None

            async def recv_loop():
                nonlocal close
                try:
                    async for msg in ws:
                        if msg.type != aiohttp.WSMsgType.BINARY:
                            if msg.type in (aiohttp.WSMsgType.ERROR, aiohttp.WSMsgType.CLOSE,
                                            aiohttp.WSMsgType.CLOSED):
                                break
                            continue
                        data = msg.data
                        if len(data) > 0 and data[0] == 1:
                            opus_reader.append_bytes(data[1:])
                finally:
                    close = True

            async def compute_loop():
                buf = np.zeros(0, dtype=np.float32)
                times, n = [], 0
                while not close:
                    pcm = opus_reader.read_pcm()
                    if pcm.shape[-1] == 0:
                        await asyncio.sleep(0.001)
                        continue
                    if self.speakers is not None:
                        self.speakers.feed(pcm, SAMPLE_RATE)
                    buf = np.concatenate([buf, pcm])
                    while buf.shape[-1] >= FRAME_SIZE and not close:
                        frame, buf = buf[:FRAME_SIZE], buf[FRAME_SIZE:]
                        t = time.perf_counter()
                        out_pcm, text = await loop.run_in_executor(self.pool, self._process_frame, frame)
                        times.append(time.perf_counter() - t)
                        n += 1
                        if out_pcm is not None:
                            opus_writer.append_pcm(out_pcm)
                        if text is not None and text not in (0, 3):
                            piece = self.tok.id_to_piece(text).replace("▁", " ")
                            await ws.send_bytes(b"\x02" + piece.encode("utf8"))
                        if n % 125 == 0:  # every 10 s of audio
                            ms = np.array(times) * 1000
                            log(f"frames={n} step ms: mean={ms.mean():.1f} p95={np.percentile(ms, 95):.1f} "
                                f"max={ms.max():.1f} (budget 80) backlog={buf.shape[-1] / SAMPLE_RATE:.2f}s")
                            times = []

            async def send_loop():
                while not close:
                    await asyncio.sleep(0.001)
                    msg = opus_writer.read_bytes()
                    if len(msg) > 0:
                        await ws.send_bytes(b"\x01" + msg)

            tasks = [asyncio.create_task(f()) for f in (recv_loop, compute_loop, send_loop)]
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            close = True
            for t in tasks:
                t.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            if spk_task is not None:
                spk_stop.set()
                await spk_task
            await ws.close()
        log("session closed")
        return ws


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="localhost")
    ap.add_argument("--port", type=int, default=8998)
    ap.add_argument("-q", "--quantized", type=int, choices=[4, 8], default=None)
    ap.add_argument("--weights-dir", default=str(HERE.parent / "weights_mlx"))
    ap.add_argument("--ssl", default=None, help="directory with cert.pem and key.pem")
    ap.add_argument("--mimi", choices=["mlx", "rust"], default="mlx")
    ap.add_argument("--static", default=None,
                    help="web UI directory to serve; 'hf' for the stock UI (default: ../client/dist if built)")
    add_speaker_args(ap, HERE)
    args = ap.parse_args()

    static = get_static_dir(args.static)
    log(f"serving web UI from {static}")
    speakers = make_speaker_service(args)
    state = ServerState(args, speakers)
    app = web.Application(client_max_size=64 * 1024 * 1024)
    app.router.add_get("/api/chat", state.handle_chat)
    if speakers is not None:
        install_speaker_routes(app, speakers)

    async def root(_):
        return web.FileResponse(os.path.join(static, "index.html"), headers={"Cache-Control": "no-store"})
    app.router.add_get("/", root)
    app.router.add_static("/", path=static, follow_symlinks=True, name="static")

    ssl_ctx = None
    if args.ssl:
        ssl_ctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
        ssl_ctx.load_cert_chain(os.path.join(args.ssl, "cert.pem"), os.path.join(args.ssl, "key.pem"))
    proto = "https" if ssl_ctx else "http"
    log(f"Access the Web UI at {proto}://{args.host}:{args.port}")
    web.run_app(app, host=args.host, port=args.port, ssl_context=ssl_ctx, print=None)


if __name__ == "__main__":
    main()
