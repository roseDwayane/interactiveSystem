/* The PersonaPlex voice session. Queue.tsx owns it and registers it here while the page shows it. */
import { nexusBus } from "./bus";
import { visualBus } from "../particles/visualBus";
import type { VoiceSessionPort } from "./ports";

type Session = Omit<VoiceSessionPort, "reconnectWhenOpen"> & {
  /** The page shows its first conversation, whatever state it is in. */
  started(): boolean;
};
let session: Session | null = null;

/* Conversation.tsx only reports its status. "disconnected" can mean that the conversation is still
   opening or that it has ended, and React may never report one that opened and closed at once. So
   only a status that says it is open is proof. Without one, a request waits, and may wait forever.
   React can report an opening late, just before the close that ends it. The close is drawn at once,
   so the status is checked again after React has finished: by then it says disconnected. */
const isOpen = () => visualBus.get().socketStatus !== "disconnected";
let waiting = false;
visualBus.subscribe(() => {
  if (waiting && isOpen()) queueMicrotask(() => { if (waiting && isOpen()) voiceSession.reconnect(); });
});

/** Returns a function that takes it away again. The session must not log the reconnect itself. */
export function registerVoiceSession(added: Session) {
  session = added;
  return () => { if (session === added) { session = null; waiting = false; } };
}

export const voiceSession: VoiceSessionPort = {
  prompt: () => session?.prompt() ?? null,
  setPrompt(text) { session?.setPrompt(text); },
  reconnect() {
    if (!session) return;
    waiting = false;
    session.reconnect();
    nexusBus.log("VOICE", "RECONNECTING WITH NEW PERSONA");
  },
  reconnectWhenOpen() {
    if (!session) return;
    if (!session.started() || isOpen()) voiceSession.reconnect();
    else waiting = true;
  },
};
