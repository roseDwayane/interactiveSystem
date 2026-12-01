/* Subscribes to the relay's /api/speaker websocket (who is talking right now).
   Silently idle when the page is not served by the relay (direct-to-remote mode). */
import type { SpeakerSource, SpeakerStatus } from "../nexus/ports";
import type { SpeakerEvidence } from "../nexus/types";

export type SpeakerResult = {
  speaker: string | null;   // enrolled name, or null when unknown / silent
  score: number;            // smoothed cosine score of the best match
  voiced: number;           // seconds of speech in the analysed window
  best?: string;
  scores?: Record<string, number>;
  no_profiles?: boolean;
  t: number;
  conversationId?: string;  // missing from a speaker service that was not restarted after an update
  seq?: number;             // counts up from 1 within the conversation
};
export type SpeakerState = {
  available: boolean;       // the relay answered on /api/speaker
  ready: boolean;           // model loaded
  profiles: string[];
  result: SpeakerResult | null;
};

type Listener = (s: SpeakerState) => void;
const state: SpeakerState = { available: false, ready: false, profiles: [], result: null };
const listeners = new Set<Listener>();
let ws: WebSocket | null = null;
let retry = 0;
let started = false;

const emit = () => listeners.forEach((l) => l(state));

function connect() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  try {
    ws = new WebSocket(`${proto}//${window.location.host}/api/speaker`);
  } catch {
    return;
  }
  ws.onopen = () => { retry = 0; state.available = true; emit(); };
  ws.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      if (m.type === "status") { state.ready = !!m.ready; state.profiles = m.profiles ?? []; }
      else if (m.type === "speaker") { state.result = m as SpeakerResult; }
      emit();
    } catch { /* ignore malformed frames */ }
  };
  ws.onclose = () => {
    // what it said may have changed by the time it opens again, so wait for its next status
    state.available = false; state.ready = false; state.profiles = []; state.result = null; emit();
    // 404 (no relay) closes immediately: back off up to 64 s so direct mode stays quiet
    retry = Math.min(retry + 1, 6);
    setTimeout(connect, 1000 * 2 ** retry);
  };
  ws.onerror = () => { /* onclose follows */ };
}

export const speakerClient = {
  get: () => state,
  subscribe(l: Listener) {
    if (!started) { started = true; connect(); }
    listeners.add(l); l(state);
    return () => { listeners.delete(l); };
  },
};

/* ---- for the identity gate ---- */

/** Only a complete result may identify anyone. The message is JSON from outside, so its fields may
    be missing or have other types, whatever SpeakerResult says. */
export function toEvidence(result: SpeakerResult | null): SpeakerEvidence | null {
  if (!result) return null;
  const { conversationId, seq, speaker, score } = result;
  if (typeof conversationId !== "string" || conversationId === "") return null;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 1) return null;
  if (typeof speaker !== "string" && speaker !== null) return null;
  if (!Number.isFinite(score)) return null;
  return { conversationId, seq, speaker, score };
}

const toStatus = ({ available, ready, profiles, result }: SpeakerState): SpeakerStatus =>
  ({ available, ready, profiles, evidence: toEvidence(result) });

export const speakerSource: SpeakerSource = {
  get: () => toStatus(state),
  subscribe: (listener) => speakerClient.subscribe((now) => { listener(toStatus(now)); }),
};

/* ---- enrollment helpers (REST on the relay) ---- */
export type Profile = { name: string; seconds?: number; enrolled_at?: string };

export async function listProfiles(): Promise<{ ready: boolean; profiles: Profile[] } | null> {
  try {
    const r = await fetch("/api/speakers");
    if (!r.ok) return null;
    return r.json();
  } catch { return null; }
}

export async function deleteProfile(name: string): Promise<boolean> {
  const r = await fetch(`/api/speakers/${encodeURIComponent(name)}`, { method: "DELETE" });
  return r.ok;
}

/* Record `seconds` of microphone audio as float32 PCM and send it to the relay. */
export async function recordAndEnroll(
  name: string, seconds: number, onProgress: (elapsed: number, level: number) => void,
): Promise<{ ok: true; seconds: number; closest_other: [string, number] | null } | { ok: false; error: string }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 }, video: false });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  let total = 0;
  const target = seconds * ctx.sampleRate;
  await new Promise<void>((resolve) => {
    proc.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(d));
      total += d.length;
      let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i];
      onProgress(Math.min(seconds, total / ctx.sampleRate), Math.sqrt(s / d.length));
      if (total >= target) resolve();
    };
    src.connect(proc); proc.connect(ctx.destination);
  });
  proc.disconnect(); src.disconnect();
  stream.getTracks().forEach((t) => t.stop());
  const rate = ctx.sampleRate;
  await ctx.close();

  const pcm = new Float32Array(total);
  let off = 0; for (const c of chunks) { pcm.set(c, off); off += c.length; }
  try {
    const r = await fetch(`/api/speakers/enroll?name=${encodeURIComponent(name)}&rate=${rate}`, {
      method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: pcm.buffer,
    });
    const j = await r.json();
    if (!r.ok) return { ok: false, error: j.error ?? `HTTP ${r.status}` };
    return { ok: true, seconds: j.seconds, closest_other: j.closest_other };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}
