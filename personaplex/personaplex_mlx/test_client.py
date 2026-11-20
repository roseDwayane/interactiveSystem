"""End-to-end test of the server over the web UI's websocket protocol, streaming a WAV
in real time (like a microphone) and recording what comes back.

    python test_client.py --input-wav ../assets/test/input_assistant.wav --output-wav out.wav
"""

import argparse
import asyncio
import time
import urllib.parse

import aiohttp
import numpy as np
import sphn

SR = 24000
CHUNK = 1920  # 80 ms


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="ws://localhost:8998/api/chat")
    ap.add_argument("--input-wav", required=True)
    ap.add_argument("--output-wav", required=True)
    ap.add_argument("--voice", default="NATF2.pt")
    ap.add_argument("--text-prompt", default="You are a wise and friendly teacher. Answer questions "
                                              "or provide advice in a clear and engaging way.")
    args = ap.parse_args()

    pcm, sr = sphn.read(args.input_wav)
    pcm = sphn.resample(pcm, src_sample_rate=sr, dst_sample_rate=SR)[0].astype(np.float32)
    q = urllib.parse.urlencode({"text_prompt": args.text_prompt, "voice_prompt": args.voice})
    writer = sphn.OpusStreamWriter(SR)
    reader = sphn.OpusStreamReader(SR)
    received, text = [], []
    first_audio_at = None

    async with aiohttp.ClientSession() as session:
        t_conn = time.perf_counter()
        async with session.ws_connect(f"{args.url}?{q}", max_msg_size=0) as ws:
            msg = await ws.receive()
            assert msg.type == aiohttp.WSMsgType.BINARY and msg.data == b"\x00", msg
            print(f"handshake after {time.perf_counter() - t_conn:.2f}s (system prompts)")
            t0 = time.perf_counter()

            async def send():
                for i in range(0, len(pcm), CHUNK):
                    writer.append_pcm(pcm[i:i + CHUNK])
                    data = writer.read_bytes()
                    if data:
                        await ws.send_bytes(b"\x01" + data)
                    # pace like a live microphone
                    await asyncio.sleep(max(0, t0 + (i + CHUNK) / SR - time.perf_counter()))
                await asyncio.sleep(1.0)
                await ws.close()

            async def recv():
                nonlocal first_audio_at
                async for m in ws:
                    if m.type != aiohttp.WSMsgType.BINARY:
                        break
                    kind, payload = m.data[0], m.data[1:]
                    if kind == 1:
                        reader.append_bytes(payload)
                        out = reader.read_pcm()
                        if out.shape[-1]:
                            if first_audio_at is None:
                                first_audio_at = time.perf_counter() - t0
                            received.append(out)
                    elif kind == 2:
                        text.append(payload.decode())

            await asyncio.gather(send(), recv())

    audio = np.concatenate(received) if received else np.zeros(0, np.float32)
    sphn.write_wav(args.output_wav, audio, SR)
    sent_s = len(pcm) / SR
    print(f"sent {sent_s:.1f}s of audio, received {len(audio) / SR:.1f}s "
          f"({len(audio) / SR / sent_s * 100:.0f}%), first audio after {first_audio_at:.2f}s")
    print("text:", "".join(text))


if __name__ == "__main__":
    asyncio.run(main())
