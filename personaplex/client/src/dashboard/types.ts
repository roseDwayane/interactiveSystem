/* What every Assistant dashboard can do. */

export type DashHeader = { eyebrow?: string; title?: string; sub?: string; run?: string; system?: string; viewTitle?: string };
export type Dashboard = {
  setActive(on: boolean): void;
  pause(): void; resume(): void; togglePause(): boolean; readonly paused: boolean;
  next(): void; prev(): void;
  setHeader(h: DashHeader): void;
  dispose(): void;
};
