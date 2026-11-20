"""Serve the particle-head UI locally and relay /api/chat to a remote PersonaPlex server.

No model runs on this machine. Use it when the remote server sits behind an API key
(e.g. "Open this page once as /?api_key=<key>"): the proxy opens that page once to collect
any auth cookie, then forwards every websocket with the cookie and the api_key query parameter.

    python remote_proxy.py --remote https://personaplex.fixcollege.xyz --api-key YOUR_KEY
    # then open http://localhost:8998

Alternatively skip the proxy: serve client/dist with any static server and fill in the
Server / API key fields on the homepage; that works when the remote accepts ?api_key= on the
websocket itself and does not depend on a cookie.
"""

import argparse
import asyncio
import os
import time
from pathlib import Path
from urllib.parse import urlencode

import aiohttp
from aiohttp import web

from speaker_service import SpeakerService, add_speaker_args, install_speaker_routes, make_speaker_service

HERE = Path(__file__).resolve().parent
LOCAL_DIST = HERE.parent / "client" / "dist"
MIC_RATE = 24000  # PersonaPlex microphone stream (Opus, Mimi sample rate)


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


class Relay:
    def __init__(self, remote: str, api_key: str | None, speakers: "SpeakerService | None" = None):
        self.speakers = speakers
        self.remote = remote.rstrip("/")
        self.api_key = api_key
        self.jar: aiohttp.CookieJar | None = None
        self.session: aiohttp.ClientSession | None = None
        self.primed = False

    async def start(self):
        self.jar = aiohttp.CookieJar()  # needs the running loop
        self.session = aiohttp.ClientSession(cookie_jar=self.jar)

    async def stop(self):
        if self.session:
            await self.session.close()

    async def prime(self):
        """Visit /?api_key=… once so the remote can set its auth cookie (harmless if it does not)."""
        if self.primed or not self.api_key or not self.session:
            return
        try:
            async with self.session.get(f"{self.remote}/?api_key={self.api_key}", allow_redirects=True) as r:
                log(f"primed remote auth: HTTP {r.status}, cookies={len(list(self.jar))}")
                if r.status == 401:
                    body = (await r.text())[:120]
                    log(f"remote still says 401 — check the API key. Body: {body!r}")
        except Exception as e:  # network trouble: carry on, the ws attempt will report it
            log(f"priming failed: {e}")
        self.primed = True

    def ws_url(self, query: dict) -> str:
        q = dict(query)
        if self.api_key:
            q["api_key"] = self.api_key
        scheme = "wss" if self.remote.startswith("https") else "ws"
        return f"{scheme}://{self.remote.split('://', 1)[1]}/api/chat?{urlencode(q)}"

    async def handle_chat(self, request: web.Request):
        client = web.WebSocketResponse()
        await client.prepare(request)
        await self.prime()
        url = self.ws_url(dict(request.query))
        log(f"relay → {url.split('?')[0]} (voice={request.query.get('voice_prompt')})")
        try:
            upstream = await self.session.ws_connect(url, heartbeat=20, max_msg_size=0)
        except aiohttp.WSServerHandshakeError as e:
            log(f"upstream refused the websocket: HTTP {e.status} {e.message}")
            await client.close(code=1008, message=f"upstream HTTP {e.status}".encode())
            return client
        except Exception as e:
            log(f"upstream connect failed: {e}")
            await client.close(code=1011, message=str(e)[:100].encode())
            return client

        tap = None
        stop = asyncio.Event()
        poll_task = None
        if self.speakers is not None:
            import sphn
            tap = sphn.OpusStreamReader(MIC_RATE)
            poll_task = asyncio.create_task(self.speakers.poll_loop(stop))

        async def pump(src, dst, name):
            try:
                async for msg in src:
                    if msg.type == aiohttp.WSMsgType.BINARY:
                        await dst.send_bytes(msg.data)
                        if tap is not None and name == "client→remote" and len(msg.data) > 1 and msg.data[0] == 1:
                            tap.append_bytes(msg.data[1:])
                            self.speakers.feed(tap.read_pcm(), MIC_RATE)
                    elif msg.type == aiohttp.WSMsgType.TEXT:
                        await dst.send_str(msg.data)
                    elif msg.type in (aiohttp.WSMsgType.CLOSE, aiohttp.WSMsgType.CLOSING,
                                      aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                        break
            except Exception as e:
                log(f"{name} pump ended: {e}")
            finally:
                if not dst.closed:
                    await dst.close()

        await asyncio.gather(pump(client, upstream, "client→remote"), pump(upstream, client, "remote→client"))
        stop.set()
        if poll_task is not None:
            await poll_task
        log("session closed")
        return client


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--remote", required=True, help="remote PersonaPlex base URL, e.g. https://personaplex.fixcollege.xyz")
    ap.add_argument("--api-key", default=os.environ.get("PERSONAPLEX_API_KEY"), help="API key (or env PERSONAPLEX_API_KEY)")
    ap.add_argument("--host", default="localhost")
    ap.add_argument("--port", type=int, default=8998)
    ap.add_argument("--static", default=str(LOCAL_DIST), help="UI directory (default: ../client/dist)")
    add_speaker_args(ap, HERE)
    args = ap.parse_args()

    static = Path(args.static)
    if not (static / "index.html").exists():
        raise SystemExit(f"{static} has no index.html — run `npm run build` in client/ first")

    speakers = make_speaker_service(args)
    relay = Relay(args.remote, args.api_key, speakers)
    app = web.Application(client_max_size=64 * 1024 * 1024)
    app.on_startup.append(lambda _: relay.start())
    app.on_cleanup.append(lambda _: relay.stop())
    app.router.add_get("/api/chat", relay.handle_chat)
    if speakers is not None:
        install_speaker_routes(app, speakers)

    async def root(_):
        return web.FileResponse(static / "index.html", headers={"Cache-Control": "no-store"})
    app.router.add_get("/", root)
    app.router.add_static("/", path=str(static), follow_symlinks=True, name="static")

    log(f"UI from {static}; /api/chat → {relay.remote} (api key {'set' if args.api_key else 'NOT set'}); "
        f"speaker id {'off' if speakers is None else 'on, profiles in ' + args.speakers}")
    log(f"open http://{args.host}:{args.port}")
    web.run_app(app, host=args.host, port=args.port, print=None)


if __name__ == "__main__":
    main()
