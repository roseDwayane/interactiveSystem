/* Stand-ins for the ports, for unit tests. Time only moves when a test moves it. */
import type { Dashboard } from "../../dashboard/types";
import type { CardData } from "../../world/cardCatalog";
import { newVerification } from "../identityRules";
import type {
  ActivityLog, HelpPanel, IdentityRepository, NavigationRepository, Scheduler, SessionStatus, SpeakerSource,
  SpeakerStatus, TimerHandle, VoiceSessionPort, WorkViews, WorldControls,
} from "../ports";
import type { Identity, NavigationState } from "../types";

/** Like the bus, `get` returns the same object every time, and saving changes that object. */
export function fakeNavigation(start: NavigationState): NavigationRepository {
  const state = { ...start };
  return { get: () => state, save: (next) => { Object.assign(state, next); } };
}

/** Like the bus, `changed` is called only when the identity is another object. */
export function fakeIdentity(start: Identity, changed: () => void = () => {}): IdentityRepository {
  let current = newVerification(start);
  return {
    get: () => current,
    save(next) {
      const isNew = next.identity !== current.identity;
      current = next;
      if (isNew) changed();
    },
  };
}

export function fakeLog(): ActivityLog & { entries: { k: string; v: string; hot: boolean }[] } {
  const entries: { k: string; v: string; hot: boolean }[] = [];
  return { entries, write: (k, v, hot = false) => { entries.push({ k, v, hot }); } };
}

export function fakeHelp(open = false): HelpPanel & { open: boolean } {
  return { open, toggle() { this.open = !this.open; } };
}

/** Told about every call, with its arguments exactly as they were given. */
export type Recorder = (method: string, ...args: unknown[]) => void;

export function fakeWorld(record: Recorder): WorldControls {
  return {
    focus: (...args) => { record("focus", ...args); },
    open: (...args) => { record("open", ...args); },
    next: (...args) => { record("next", ...args); },
    prev: (...args) => { record("prev", ...args); },
  };
}

export function fakeDashboard(record: Recorder, paused = false): Dashboard {
  let now = paused;
  return {
    get paused() { return now; },
    pause: (...args) => { record("pause", ...args); now = true; },
    resume: (...args) => { record("resume", ...args); now = false; },
    togglePause: (...args) => { record("togglePause", ...args); now = !now; return now; },
    next: (...args) => { record("next", ...args); },
    prev: (...args) => { record("prev", ...args); },
    setActive: (...args) => { record("setActive", ...args); },
    setHeader: (...args) => { record("setHeader", ...args); },
    dispose: (...args) => { record("dispose", ...args); },
  };
}

/** A test may replace the views, or set them to null, at any time. */
export type FakeViews = WorkViews & {
  current: { world: WorldControls | null; dashboard: Dashboard | null };
  shown: CardData[];
};

export function fakeViews(current: FakeViews["current"]): FakeViews {
  const shown: CardData[] = [];
  return {
    current, shown, world: () => current.world, dashboard: () => current.dashboard,
    showCard: (card) => { shown.push(card); },
  };
}

/** Like speakerSource, every status is a new object, so one that was kept gets out of date. `set`
    also tells the subscribers when nothing changes, as every message does. */
export function fakeSpeaker(start: Partial<SpeakerStatus> = {}): SpeakerSource & { set(change?: Partial<SpeakerStatus>): void } {
  const status: SpeakerStatus = { available: false, ready: false, profiles: [], evidence: null, ...start };
  const listeners = new Set<(status: SpeakerStatus) => void>();
  return {
    get: () => ({ ...status }),
    subscribe(listener) { listeners.add(listener); listener({ ...status }); return () => { listeners.delete(listener); }; },
    set(change = {}) { Object.assign(status, change); listeners.forEach((listener) => { listener({ ...status }); }); },
  };
}

/** `update` stands for any update of the shared state. */
export function fakeSession(): SessionStatus & { start(): void; update(): void } {
  let booted = false;
  const listeners = new Set<() => void>();
  const update = () => { listeners.forEach((listener) => { listener(); }); };
  return {
    booted: () => booted,
    onChange(listener) { listeners.add(listener); listener(); return () => { listeners.delete(listener); }; },
    start() { booted = true; update(); },
    update,
  };
}

/** `type` stands for the prompt box: the user changes the prompt, and it is not a call. */
export function fakeVoice(record: Recorder, start: string | null = null): VoiceSessionPort & { type(text: string | null): void; end(): void } {
  let prompt = start, ended = false;
  return {
    prompt: () => prompt,
    setPrompt: (...args) => { record("setPrompt", ...args); [prompt] = args; },
    reconnect: (...args) => { record("reconnect", ...args); },
    ended: () => ended,
    type(text) { prompt = text; },
    end() { ended = true; },
  };
}

export type FakeScheduler = Scheduler & {
  /** Every delay that was asked for, in order, including cancelled ones. */
  delays: number[];
  /** The delay whose callback is running, or null. */
  running: number | null;
  /** How many have neither ended nor been cancelled. */
  waiting(): number;
  /** Move time forward. What is due runs in order of time, then in the order it was asked for. */
  pass(ms: number): void;
};

export function fakeScheduler(): FakeScheduler {
  let now = 0, last = 0;
  const timers = new Map<TimerHandle, { run: () => void; ms: number; due: number }>();
  return {
    delays: [],
    running: null,
    waiting: () => timers.size,
    schedule(run, ms) {
      const handle = ++last as TimerHandle;
      this.delays.push(ms);
      timers.set(handle, { run, ms, due: now + ms });
      return handle;
    },
    cancel(handle) { timers.delete(handle); },
    pass(ms) {
      const end = now + ms;
      for (;;) {
        // the sort keeps the order of timers that are due together
        const next = [...timers].filter(([, { due }]) => due <= end).sort(([, a], [, b]) => a.due - b.due)[0];
        if (!next) break;
        const [handle, timer] = next;
        timers.delete(handle);
        now = timer.due;
        this.running = timer.ms;
        try { timer.run(); } finally { this.running = null; }
      }
      now = end;
    },
  };
}
