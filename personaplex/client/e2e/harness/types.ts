/* What the recording page reports. Shared by the page and the tests that read it, so it must not
   use anything from the browser or Node. */
import type { Identity, Intent, IntentSource, Mode } from "../../src/nexus/types";

export type Action = {
  /** A name ending in "-2" is the object that took the place of the first one. */
  target: "world" | "world-2" | "dashboard" | "dashboard-2";
  method: string;
  args: unknown[];
  /** The delay the shell asked for, in ms, or null when it acted at once. */
  after: number | null;
  /** The shared state at the moment of the call. */
  mode: Mode;
  openedCard: string | null;
};

export type Snapshot = {
  mode: Mode;
  openedCard: string | null;
  /** The card the dashboard view was given. */
  shownCard: string | null;
  identity: Identity;
  help: boolean;
};

export type Recording = {
  before: Snapshot;
  after: Snapshot;
  actions: Action[];
  /** Every delay the shell asked for, even if nothing happened afterwards. */
  delays: number[];
  /** `hot` is how the HUD highlights an entry. */
  log: { k: string; v: string; hot: boolean }[];
  /** The HUD's command record, kept apart from the actions: it also depends on the source. */
  command: { text: string; source: IntentSource; ok: boolean } | null;
};

/** One keydown event and what the page did with it. */
export type KeyPress = {
  /** Read from the event, not copied from what the test asked for. */
  key: string;
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  /** The tag name of the element that received the key. */
  target: string;
  /** Before the key was handled. `paused` is null when there is no dashboard. */
  mode: Mode;
  paused: boolean | null;
  emitted: { intent: Intent; source: IntentSource; text: string | null }[];
  defaultPrevented: boolean;
  /** The element that has the focus afterwards. */
  focus: string;
  /** Only recorded for a key that is held down. */
  repeat?: boolean;
};

export type Harness = {
  /** What START does to the shared state. The home page, where it is pressed, does not exist here. */
  pressStart(): void;
  /** The stand-ins that are really on the page. */
  mounted(): string[];
  snapshot(): Snapshot;
  /** Whether the dashboard is paused, or null when there is none. */
  paused(): boolean | null;
  emit(intent: Intent, source: IntentSource): void;
  /** What World does when its opening animation has finished for this card. */
  finishOpening(title: string): void;
  /** Put another World in the place of the first one, or remove it. */
  replaceWorld(by: "world-2" | null): void;
  /** Put another dashboard, "dashboard-2", in the place of the first one. */
  replaceDashboard(): void;
  /** Forget everything recorded so far. */
  start(): void;
  /** Delays that have not run out yet. */
  pending(): number;
  finish(): Recording;
  /** Forget the keys pressed so far. */
  startKeys(): void;
  finishKeys(): Required<KeyPress>[];
};

/** What the SYSTEM recording page (system/main.tsx) lets a test do. */
export type SystemPage = {
  enterWorldAsGuest(): void; openSystem(): void; openOther(): void; mode(): string;
  /** Whether the status port can be read. At first it cannot; "wrong" gives a broken result without an error. */
  setReadable(on: boolean | "wrong"): void;
  /** How many times the port has been read. */
  reads(): number;
};
