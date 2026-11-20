/* Tiny shared store between the audio pipeline (React hooks) and the particle scene.
   The scene reads analysers directly every frame, so nothing here goes through React state. */
import type { SocketStatus } from "../protocol/types";

export type VisualState = {
  serverAnalyser: AnalyserNode | null; // the model's voice (worklet output)
  micAnalyser: AnalyserNode | null;    // the user's microphone
  socketStatus: SocketStatus;
};

type Listener = (s: VisualState) => void;

const state: VisualState = { serverAnalyser: null, micAnalyser: null, socketStatus: "disconnected" };
const listeners = new Set<Listener>();

const emit = () => listeners.forEach((l) => l(state));

export const visualBus = {
  get: () => state,
  setServerAnalyser(a: AnalyserNode | null) { if (state.serverAnalyser !== a) { state.serverAnalyser = a; emit(); } },
  setMicAnalyser(a: AnalyserNode | null) { if (state.micAnalyser !== a) { state.micAnalyser = a; emit(); } },
  setSocketStatus(s: SocketStatus) { if (state.socketStatus !== s) { state.socketStatus = s; emit(); } },
  subscribe(l: Listener) { listeners.add(l); l(state); return () => { listeners.delete(l); }; },
};
