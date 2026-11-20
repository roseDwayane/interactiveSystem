/* Browser speech recognition (Web Speech API) for voice commands. Runs beside the
   PersonaPlex microphone stream: the full-duplex model hears everything, this only listens
   for commands. Chrome and Safari expose it; Firefox does not. */
import { nexusBus } from "./bus";

type SRResultEvent = { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string; confidence: number } }> };
type SRErrorEvent = { error: string; message?: string };
type SR = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  onresult: ((e: SRResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: SRErrorEvent) => void) | null;
  onstart: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
type SRCtor = new () => SR;

const Ctor: SRCtor | undefined =
  (window as unknown as { SpeechRecognition?: SRCtor }).SpeechRecognition ||
  (window as unknown as { webkitSpeechRecognition?: SRCtor }).webkitSpeechRecognition;

type TextListener = (text: string, isFinal: boolean) => void;
const listeners = new Set<TextListener>();

let rec: SR | null = null;
let wanted = false;
let restartTimer: number | null = null;
let lastInterim = "";
let startedAt = 0;
let quickEnds = 0;          // sessions that died within a second (no service / no network)
const MAX_QUICK_ENDS = 6;

function create(lang: string): SR {
  const r = new Ctor!();
  r.lang = lang;
  r.continuous = true;
  r.interimResults = true;
  r.maxAlternatives = 1;
  r.onstart = () => { startedAt = performance.now(); nexusBus.setInputs({ speech: "on" }); };
  r.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      const text = res[0].transcript.trim();
      if (!text) continue;
      quickEnds = 0;
      if (res.isFinal) { lastInterim = ""; listeners.forEach((l) => l(text, true)); }
      else if (text !== lastInterim) { lastInterim = text; listeners.forEach((l) => l(text, false)); }
    }
  };
  r.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      wanted = false;
      nexusBus.setInputs({ speech: "error" });
      nexusBus.log("ASR", `BLOCKED · ${e.error}`, true);
    } else if (e.error !== "no-speech" && e.error !== "aborted") {
      nexusBus.log("ASR", `ERROR · ${e.error}`);
    }
  };
  r.onend = () => {
    // Chrome ends continuous sessions every so often: start again while still wanted.
    // Sessions that keep dying immediately mean the service is unreachable: give up.
    if (performance.now() - startedAt < 1000) quickEnds++;
    if (wanted && quickEnds >= MAX_QUICK_ENDS) {
      wanted = false; quickEnds = 0;
      nexusBus.setInputs({ speech: "error" });
      nexusBus.log("ASR", "UNAVAILABLE · recogniser keeps stopping (offline?)", true);
      return;
    }
    if (wanted) {
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = window.setTimeout(() => { try { rec?.start(); } catch { /* already started */ } }, quickEnds ? 1000 : 250);
    } else {
      nexusBus.setInputs({ speech: "off" });
    }
  };
  return r;
}

export const speech = {
  supported: !!Ctor,
  onText(l: TextListener) { listeners.add(l); return () => { listeners.delete(l); }; },
  start(lang?: string) {
    if (!Ctor) { nexusBus.setInputs({ speech: "unsupported" }); return; }
    const l = lang ?? nexusBus.get().inputs.speechLang;
    wanted = true; quickEnds = 0;
    if (rec && rec.lang !== l) { const old = rec; rec = null; old.onend = null; old.abort(); }
    if (!rec) rec = create(l);
    try { rec.start(); } catch { /* InvalidStateError when already running */ }
  },
  stop() {
    wanted = false;
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
    if (rec) { try { rec.stop(); } catch { /* ignore */ } }
    nexusBus.setInputs({ speech: "off" });
  },
  setLang(l: string) {
    nexusBus.setInputs({ speechLang: l });
    if (wanted) this.start(l);
  },
};
