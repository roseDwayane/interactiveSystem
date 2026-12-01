/* The PersonaPlex voice session. Queue.tsx owns it and registers it here while the page shows it. */
import { nexusBus } from "./bus";
import type { VoiceSessionPort } from "./ports";

let session: VoiceSessionPort | null = null;

/** Returns a function that takes it away again. The session must not log the reconnect itself. */
export function registerVoiceSession(added: VoiceSessionPort) {
  session = added;
  return () => { if (session === added) session = null; };
}

export const voiceSession: VoiceSessionPort = {
  prompt: () => session?.prompt() ?? null,
  setPrompt(text) { session?.setPrompt(text); },
  reconnect() {
    if (!session) return;
    session.reconnect();
    nexusBus.log("VOICE", "RECONNECTING WITH NEW PERSONA");
  },
};
