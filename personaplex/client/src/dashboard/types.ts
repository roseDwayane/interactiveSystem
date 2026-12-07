/* What every Assistant dashboard can do, and what it is given when it is made. */
import type { InputState, Mode } from "../nexus/types";

export type DashHeader = { eyebrow?: string; title?: string; sub?: string; run?: string; system?: string; viewTitle?: string };
export type Dashboard = {
  setActive(on: boolean): void;
  pause(): void; resume(): void; togglePause(): boolean; readonly paused: boolean;
  next(): void; prev(): void;
  setHeader(h: DashHeader): void;
  dispose(): void;
  /** For a dashboard that opens a page on top of itself: closes it, and says whether there was
      one. `back` asks this first, and leaves Assistant only when the answer is false. */
  closeDetail?(): boolean;
  /** Opens the page with this id (CardData.pages), or leaves it open if it is. False when the
      dashboard has no such page or cannot open one now. It does not take the keyboard focus. */
  openDetail?(page: string): boolean;
};

/** What the SYSTEM dashboard shows: NEXUS's own state on this computer (Story 9, CP2 D3). A camera
    that is off, speech recognition that is not supported and a closed connection are ordinary
    values, not errors. */
export type SystemStatus = {
  mode: Mode;
  camera: InputState["camera"];
  speech: InputState["speech"];
  connection: "connected" | "connecting" | "disconnected";
};

/** Reads the status when asked. Throws when it cannot be read; the dashboard then shows that the
    data is unavailable. */
export type SystemStatusReader = { read(): SystemStatus };

/** Given to every dashboard when it is made, not when it is registered. */
export type DashboardDeps = { systemStatus: SystemStatusReader };
