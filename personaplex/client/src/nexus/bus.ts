/* The NEXUS bus: one small store for mode / identity / input status, plus an intent channel.
   Scenes and trackers read it directly every frame; React subscribes for the HUD. */
import type { Identity, InputState, Intent, IntentSource, Mode, NexusState } from "./types";

type Listener = (s: NexusState) => void;
type IntentListener = (intent: Intent, source: IntentSource, text?: string) => void;

const browserLang = (navigator.language || "en-US").toLowerCase().startsWith("zh") ? "zh-TW" : "en-US";

const state: NexusState = {
  mode: "embodied",
  identity: { status: "unknown", name: null, score: 0, method: "none" },
  inputs: { camera: "off", speech: "off", speechLang: browserLang, cameraRequested: false, speechRequested: false },
  openedCard: null,
  lastCommand: null,
  lastModelLine: "",
  log: [],
  booted: false,
};

const listeners = new Set<Listener>();
const intentListeners = new Set<IntentListener>();
// React compares by reference: hand subscribers a fresh snapshot so every change re-renders
const emit = () => { const snap = { ...state }; listeners.forEach((l) => l(snap)); };

export const nexusBus = {
  get: () => state,
  subscribe(l: Listener) { listeners.add(l); l({ ...state }); return () => { listeners.delete(l); }; },

  setMode(m: Mode) { if (state.mode !== m) { state.mode = m; emit(); } },
  setIdentity(patch: Partial<Identity>) { state.identity = { ...state.identity, ...patch }; emit(); },
  setInputs(patch: Partial<InputState>) { state.inputs = { ...state.inputs, ...patch }; emit(); },
  setOpenedCard(c: string | null) { state.openedCard = c; emit(); },
  setBooted(b: boolean) { state.booted = b; emit(); },
  setLastModelLine(s: string) { state.lastModelLine = s; emit(); },

  log(k: string, v: string, hot = false) {
    state.log = [...state.log.slice(-9), { t: Date.now(), k, v, hot }];
    emit();
  },

  /* Intents: anybody can emit, the shell decides what they mean in the current mode. */
  onIntent(l: IntentListener) { intentListeners.add(l); return () => { intentListeners.delete(l); }; },
  emitIntent(intent: Intent, source: IntentSource, text?: string) {
    intentListeners.forEach((l) => l(intent, source, text));
  },
  reportCommand(text: string, source: IntentSource, ok: boolean) {
    state.lastCommand = { text, source, ok, t: Date.now() };
    emit();
  },

  /* Set by the embodied layer: restart the PersonaPlex session with a different text prompt. */
  reconnectWith: null as null | ((prompt: string) => void),
};

// debugging aid: inspect the shell state from the devtools console
(window as unknown as { __nexus?: typeof nexusBus }).__nexus = nexusBus;
