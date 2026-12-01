/* The PersonaPlex voice session. Queue.tsx owns it and registers it here while the page shows it. */
import { nexusBus } from "./bus";
import { visualBus } from "../particles/visualBus";
import type { VoiceSessionPort } from "./ports";

type Session = Omit<VoiceSessionPort, "ended">;
let session: Session | null = null;

/* Conversation.tsx only reports its status, and "disconnected" can also mean that there is no
   conversation yet or that it is still opening. So remember whether this one has opened. Only a new
   status counts: the bus also reports other changes, and after a reconnect is requested, the old
   conversation's status is still there. */
let lastStatus = visualBus.get().socketStatus;
let opened = false;
visualBus.subscribe(({ socketStatus }) => {
  if (socketStatus !== lastStatus && socketStatus !== "disconnected") opened = true;
  lastStatus = socketStatus;
});

/** Returns a function that takes it away again. The session must not log the reconnect itself. */
export function registerVoiceSession(added: Session) {
  session = added;
  return () => { if (session === added) session = null; };
}

export const voiceSession: VoiceSessionPort = {
  prompt: () => session?.prompt() ?? null,
  setPrompt(text) { session?.setPrompt(text); },
  reconnect() {
    if (!session) return;
    opened = false;
    session.reconnect();
    nexusBus.log("VOICE", "RECONNECTING WITH NEW PERSONA");
  },
  ended: () => session !== null && opened && visualBus.get().socketStatus === "disconnected",
};
