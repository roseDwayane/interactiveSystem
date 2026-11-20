/* Watches what the model says. PersonaPlex streams word pieces; we stitch them into
   sentences so (a) the model's scripted confirmations can drive the UI and (b) the
   speech recogniser can discard echoes of the model's own voice. */

type SentenceListener = (sentence: string) => void;

const pieces: { t: number; s: string }[] = [];
let pending = "";
let flushTimer: number | null = null;
const listeners = new Set<SentenceListener>();

function flush() {
  const s = pending.trim();
  pending = "";
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (s) listeners.forEach((l) => l(s));
}

export const transcript = {
  push(piece: string) {
    const now = Date.now();
    pieces.push({ t: now, s: piece });
    while (pieces.length && now - pieces[0].t > 30000) pieces.shift();
    pending += piece;
    if (/[.!?。！？]\s*$/.test(pending)) flush();
    else {
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = window.setTimeout(flush, 1500);
    }
  },
  reset() { pieces.length = 0; pending = ""; if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; } },
  onSentence(l: SentenceListener) { listeners.add(l); return () => { listeners.delete(l); }; },
  /* model text from the last `seconds` seconds */
  recent(seconds: number): string {
    const cut = Date.now() - seconds * 1000;
    return pieces.filter((p) => p.t >= cut).map((p) => p.s).join("");
  },
  /* 0..1: how much of `text` also appears in what the model just said (echo detection) */
  echoScore(text: string, seconds = 12): number {
    const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
    if (words.length < 2) return 0;
    const recent = new Set((this.recent(seconds).toLowerCase().match(/[a-z']+/g) ?? []));
    const hit = words.filter((w) => recent.has(w)).length;
    return hit / words.length;
  },
};
