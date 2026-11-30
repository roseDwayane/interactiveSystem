"""A speaker service without the real model, plus helpers to run it and listen to it.

Audio is a synthetic 16 kHz tone. At that rate speaker_id.py does not resample, so torch is
never imported."""

import asyncio
import json
from contextlib import asynccontextmanager

import numpy as np
from aiohttp import WSMsgType, web
from aiohttp.test_utils import TestClient, TestServer

from speaker_id import SpeakerIdentifier
from speaker_service import SpeakerService, install_speaker_routes

RATE = 16000
# Seconds for one scenario, which only a hang uses up. It must stay below the service's 20 s
# heartbeat, because Subscriber does not expect pings.
TIMEOUT = 10


def tone(seconds: float) -> np.ndarray:
    """Loud enough to count as speech."""
    return (0.1 * np.sin(2 * np.pi * 220 * np.arange(round(seconds * RATE)) / RATE)).astype(np.float32)


def silence(seconds: float) -> np.ndarray:
    return np.zeros(round(seconds * RATE), dtype=np.float32)


def vector(score: float) -> np.ndarray:
    """A voice whose similarity to vector(1) is `score`."""
    return np.array([score, np.sqrt(1 - score ** 2)], dtype=np.float32)


class FakeVoice:
    """Replaces SpeakerIdentifier.embed: whatever is heard has the voice `vector`."""

    def __init__(self):
        self.vector = vector(1)
        self.heard: list[float] = []  # seconds of audio in each call

    def embed(self, pcm: np.ndarray) -> np.ndarray:
        self.heard.append(len(pcm) / RATE)
        return self.vector


def vector_service(profiles, threshold: float = 0.35) -> tuple[SpeakerService, FakeVoice]:
    """For tests of the real poll() and enrolment: only the model and its vectors are fake. As in
    the real service, poll() returns nothing until sid.load_model() or start() has run."""
    svc, voice = SpeakerService(profiles, threshold), FakeVoice()

    def load_model():
        svc.sid.model = voice
        return 0.0

    svc.sid.load_model = load_model
    svc.sid.embed = voice.embed
    svc.sid.hop = 0
    return svc, voice


def scripted_service(profiles, threshold: float = 0.35) -> SpeakerService:
    """For tests that decide what poll() returns: pass the results to conversation()."""
    svc, _ = vector_service(profiles, threshold)  # so that nothing can load the real model
    svc.ready = True
    return svc


def hear(svc: SpeakerService, sound: np.ndarray) -> dict | None:
    """Feed a sound and return what the real poll() makes of it, even if poll is scripted."""
    svc.feed(sound, RATE)
    return SpeakerIdentifier.poll(svc.sid)


@asynccontextmanager
async def conversation(svc: SpeakerService, results=()):
    """Run poll_loop as one conversation in which poll() returns `results` in order, then None.
    The block starts once every result has been broadcast, while the conversation is still open.
    Leaving the block ends the conversation and waits for poll_loop to finish.

    `results` is read one item per poll(), so it can also be a generator that calls hear()."""
    loop, remaining, done = asyncio.get_running_loop(), iter(results), object()
    stop, all_sent = asyncio.Event(), asyncio.Event()

    def poll():  # runs in the service's worker thread
        result = next(remaining, done)
        if result is not done:
            return result
        # poll_loop only asks again after broadcasting the previous result.
        loop.call_soon_threadsafe(all_sent.set)
        return None

    svc.sid.poll = poll
    running, waiting = asyncio.create_task(svc.poll_loop(stop)), asyncio.create_task(all_sent.wait())
    try:
        # poll_loop can only finish first by raising an error, which `await running` passes on.
        await asyncio.wait({running, waiting}, return_when=asyncio.FIRST_COMPLETED)
        if not running.done():
            yield
    finally:
        waiting.cancel()
        stop.set()
        await running


async def run_conversation(svc: SpeakerService, results=()):
    """Run one whole conversation; it has ended when this returns."""
    async with conversation(svc, results):
        pass


class Subscriber:
    """A browser's /api/speaker connection."""

    def __init__(self, ws):
        self.ws = ws

    async def received(self) -> list[dict]:
        """Every message since the last call. The service answers the ping only after sending
        what came before it, so nothing is missed and there is no need to sleep."""
        messages = []
        await self.ws.ping(b"barrier")
        while (frame := await self.ws.receive()).type != WSMsgType.PONG:
            assert frame.type == WSMsgType.TEXT, f"unexpected {frame}"
            messages.append(json.loads(frame.data))
        return messages

    async def next(self) -> dict:
        """Wait for one message, for work that the service finishes in its own time."""
        return await self.ws.receive_json()


async def subscribe(client: TestClient) -> tuple[Subscriber, list[dict]]:
    """Connect, and return the connection with the messages every new subscriber is sent."""
    subscriber = Subscriber(await client.ws_connect("/api/speaker", autoping=False))
    return subscriber, await subscriber.received()


def serve(svc: SpeakerService, scenario, all_routes: bool = False):
    """Run `await scenario(client)` against the service on 127.0.0.1 and return its result.
    By default only /api/speaker exists and the model is not loaded, so no startup status is
    broadcast. `all_routes` installs the service exactly as the real servers do."""
    async def run():
        app = web.Application()
        if all_routes:
            install_speaker_routes(app, svc)
        else:
            app.router.add_get("/api/speaker", svc.ws_subscribe)
        async with TestClient(TestServer(app, host="127.0.0.1")) as client:
            return await scenario(client)
    return asyncio.run(asyncio.wait_for(run(), TIMEOUT))
