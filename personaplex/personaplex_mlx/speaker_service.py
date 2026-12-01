"""Speaker identification as a service shared by server.py (local MLX model) and
remote_proxy.py (relay to a remote PersonaPlex).

Both servers see the microphone Opus stream; they decode it to PCM and call `feed()`.
Every 250 ms (while a conversation is open) the rolling window is embedded with ECAPA-TDNN
and compared with the enrolled profiles; results are pushed to browsers on /api/speaker.

    svc = SpeakerService(Path("speakers.json"), threshold=0.35)
    install_speaker_routes(app, svc)        # /api/speaker, /api/speakers, enroll, delete
    ...
    stop = asyncio.Event(); task = asyncio.create_task(svc.poll_loop(stop))
    svc.feed(pcm_float32, rate)             # from the mic stream
    stop.set(); await task
"""

import asyncio
import concurrent.futures
import itertools
import json
import time
import uuid
from pathlib import Path

import numpy as np
from aiohttp import web


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


class SpeakerService:
    def __init__(self, profiles: Path, threshold: float):
        from speaker_id import SpeakerIdentifier
        self.sid = SpeakerIdentifier(profiles, threshold=threshold)
        self.pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)  # the model is not thread-safe
        self.subscribers: set[web.WebSocketResponse] = set()
        self.ready = False
        self.last: dict | None = None  # the latest message with a result from an open conversation

    async def start(self):
        loop = asyncio.get_running_loop()
        log("loading speaker model (ECAPA-TDNN)…")
        dt = await loop.run_in_executor(self.pool, self.sid.load_model)
        self.ready = True
        log(f"speaker model ready in {dt:.1f}s; {len(self.sid.profiles)} enrolled: {', '.join(self.sid.profiles) or '(none)'}")
        await self.broadcast(self.status())

    def status(self) -> dict:
        return {"type": "status", "ready": self.ready, "profiles": list(self.sid.profiles)}

    async def broadcast(self, msg: dict):
        dead = []
        for ws in self.subscribers:
            try:
                await ws.send_str(json.dumps(msg))
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.subscribers.discard(ws)

    def feed(self, pcm: np.ndarray, rate: int):
        if pcm.shape[-1] > 0:
            self.sid.feed(pcm, rate)

    async def poll_loop(self, stop: asyncio.Event):
        """Evaluate the rolling window every 250 ms while a conversation is open.

        Each call is one conversation. Its messages carry its id and are numbered from 1, so a
        browser can tell a new result from one that is sent again."""
        loop = asyncio.get_running_loop()
        # random, so that a conversation after a restart cannot be mistaken for an earlier one
        conversation_id, numbers = uuid.uuid4().hex, itertools.count(1)

        def message(result: dict) -> dict:
            return {"type": "speaker", **result, "conversationId": conversation_id, "seq": next(numbers)}

        self.sid.reset()
        try:
            while not stop.is_set():
                await asyncio.sleep(0.25)
                if not self.ready:
                    continue
                res = await loop.run_in_executor(self.pool, self.sid.poll)
                if res is not None:
                    self.last = message(res)
                    await self.broadcast(self.last)
        finally:
            # Clear it first, so nobody who joins from now on gets it. Another conversation may be
            # open, and the latest result may be from that one.
            if self.last and self.last["conversationId"] == conversation_id:
                self.last = None
            await self.broadcast(message({"speaker": None, "score": 0.0, "voiced": 0.0, "t": time.time()}))

    # ---- http handlers
    async def ws_subscribe(self, request: web.Request):
        ws = web.WebSocketResponse(heartbeat=20)
        await ws.prepare(request)
        self.subscribers.add(ws)
        await ws.send_str(json.dumps(self.status()))
        if self.last:
            await ws.send_str(json.dumps(self.last))
        try:
            async for _ in ws:
                pass
        finally:
            self.subscribers.discard(ws)
        return ws

    async def list_profiles(self, _):
        return web.json_response({"ready": self.ready, "profiles": self.sid.list_profiles()})

    async def enroll(self, request: web.Request):
        """POST /api/speakers/enroll?name=Sam&rate=48000 with raw little-endian float32 mono PCM."""
        name = request.query.get("name", "").strip()
        rate = int(request.query.get("rate", "48000"))
        if not name:
            return web.json_response({"error": "name is required"}, status=400)
        if not self.ready:
            return web.json_response({"error": "speaker model still loading"}, status=503)
        body = await request.read()
        pcm = np.frombuffer(body, dtype="<f4")
        loop = asyncio.get_running_loop()
        try:
            res = await loop.run_in_executor(self.pool, self.sid.enroll, name, pcm, rate)
        except ValueError as e:
            return web.json_response({"error": str(e)}, status=400)
        log(f"enrolled {name}: {res['seconds']}s of speech, {res['chunks']} chunks, closest other={res['closest_other']}")
        await self.broadcast(self.status())
        return web.json_response(res)

    async def delete(self, request: web.Request):
        name = request.match_info["name"]
        ok = self.sid.remove(name)
        await self.broadcast(self.status())
        return web.json_response({"removed": ok}, status=200 if ok else 404)


def add_speaker_args(ap, here: Path):
    ap.add_argument("--speakers", default=str(here / "speakers.json"), help="enrolled voice profiles (JSON)")
    ap.add_argument("--speaker-threshold", type=float, default=0.35, help="cosine score needed to name a speaker")
    ap.add_argument("--no-speaker-id", action="store_true", help="disable speaker identification")


def make_speaker_service(args) -> "SpeakerService | None":
    if args.no_speaker_id:
        return None
    return SpeakerService(Path(args.speakers), args.speaker_threshold)


def install_speaker_routes(app: web.Application, svc: SpeakerService):
    """Load the model in the background on startup and expose the REST / websocket endpoints."""
    async def _load(_):
        asyncio.create_task(svc.start())  # UI is usable while the model loads
    app.on_startup.append(_load)
    app.router.add_get("/api/speaker", svc.ws_subscribe)
    app.router.add_get("/api/speakers", svc.list_profiles)
    app.router.add_post("/api/speakers/enroll", svc.enroll)
    app.router.add_delete("/api/speakers/{name}", svc.delete)
