/* Shared types for the NEXUS shell: three visual modes, one continuous voice conversation. */

export type Mode = "embodied" | "world" | "assistant";

export type IdentityStatus = "unknown" | "verified" | "guest";
export type Identity = {
  status: IdentityStatus;
  name: string | null;   // enrolled speaker name once verified
  score: number;         // last cosine score from the speaker service
  method: "voice" | "manual" | "none";
};

export type IntentSource = "speech" | "model" | "gesture" | "key" | "ui";

export type Intent =
  | { kind: "enter_world" }
  | { kind: "open_card"; card: string }    // card title in upper case, e.g. "PROJECTS"
  | { kind: "focus_card"; card: string }
  | { kind: "next" }
  | { kind: "prev" }
  | { kind: "open"; page?: string }         // open whatever is focused; with a page, that page of the dashboard on screen
  | { kind: "back" }                        // one level up
  | { kind: "home" }                        // back to the embodied view
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "guest" }                       // skip voice verification
  | { kind: "show_help" };

export type InputState = {
  camera: "off" | "loading" | "on" | "error";
  speech: "off" | "on" | "unsupported" | "error";
  speechLang: string;
  cameraRequested: boolean;
  speechRequested: boolean;
};

export type LogEntry = { t: number; k: string; v: string; hot?: boolean };

export type NexusState = {
  mode: Mode;
  identity: Identity;
  inputs: InputState;
  openedCard: string | null;   // which World card the Assistant dashboard shows
  lastCommand: { text: string; source: IntentSource; ok: boolean; t: number } | null;
  lastModelLine: string;       // most recent sentence the model said
  log: LogEntry[];
  booted: boolean;             // START pressed (audio context + conversation live)
};

/** One result from the speaker service: who it named, if anyone. Two with the same conversation
    and number are the same result, sent again. */
export type SpeakerEvidence = {
  conversationId: string;
  seq: number;               // counts up from 1 within the conversation
  speaker: string | null;
  score: number;
};

/** Where the user is. The card stays set after leaving Assistant. */
export type NavigationState = Pick<NexusState, "mode" | "openedCard">;
