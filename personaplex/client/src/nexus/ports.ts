/* What the application needs from the outside. The bus, the speaker client and NexusShell provide
   it. Each comment says what must stay as it was before these interfaces existed. */
import type { Dashboard } from "../dashboard/types";
import type { CardData } from "../world/cardCatalog";
import type { IdentityVerification } from "./identityRules";
import type { NavigationState, SpeakerEvidence } from "./types";

/** `get` returns the current state itself, not a copy: after a save it has the new values. */
export type NavigationRepository = {
  get(): NavigationState;
  save(state: NavigationState): void;
};

/** Saving notifies only if `identity` is another object. Counting must not: any notification can
    start the wait for the speaker service (see SessionStatus). */
export type IdentityRepository = {
  get(): IdentityVerification;
  save(verification: IdentityVerification): void;
};

export type WorldControls = {
  focus(index: number, options?: { quiet?: boolean }): void;
  open(): void;
  next(): void;
  prev(): void;
};

/** The views that exist now, or null. They can be replaced at any time. */
export type WorkViews = {
  world(): WorldControls | null;
  dashboard(): Dashboard | null;
  showCard(card: CardData): void;
};

/** The HUD's log. `hot` entries are shown highlighted. */
export type ActivityLog = { write(kind: string, text: string, hot?: boolean): void };

export type HelpPanel = { toggle(): void };

export type SpeakerStatus = {
  available: boolean;   // the speaker service answered
  ready: boolean;       // its model is loaded
  profiles: string[];
  evidence: SpeakerEvidence | null;   // the latest result, if it is complete
};

/** `subscribe` calls back at once, then after every message, even one that changes nothing. */
export type SpeakerSource = {
  get(): SpeakerStatus;
  subscribe(listener: (status: SpeakerStatus) => void): () => void;
};

/** Whether START was pressed. `onChange` calls back at once, then after every update of the shared
    state, not only when `booted` changes: any of them can start the wait for the speaker service. */
export type SessionStatus = {
  booted(): boolean;
  onChange(listener: () => void): () => void;
};

/** To start a conversation with another prompt, set the prompt first, then reconnect. Reconnecting
    also writes the VOICE entry, after it has asked for the new connection. Nothing here checks
    whether START was pressed. Without a voice session, the prompt is null and the rest does
    nothing. */
export type VoiceSessionPort = {
  prompt(): string | null;
  setPrompt(text: string): void;
  /** Always starts another conversation, which sends from the microphone, even if one has ended. */
  reconnect(): void;
  /** Asked for after the conversation has ended, it never starts another one. One that is open
      reconnects now, and one that is still opening does once it is open. A reconnect that has been
      asked for is not taken back if the conversation ends a moment later, before React draws it.
      Before the first one, this is `reconnect`. */
  reconnectWhenOpen(): void;
};

export type TimerHandle = number & { __brand: "timer" };

export type Scheduler = {
  schedule(run: () => void, ms: number): TimerHandle;
  cancel(handle: TimerHandle): void;
};

/* The SYSTEM dashboard's read-only status (Story 9). It is declared next to the Dashboard type,
   which every dashboard is made with, and is a port of the shell like the others here. */
export type { SystemStatus, SystemStatusReader } from "../dashboard/types";
