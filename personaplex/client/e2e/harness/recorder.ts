/* Records what the real shell does to World and the dashboard. Import this before the shell:
   it replaces window.setTimeout to see the delays the shell asks for. */
import { nexusBus } from "../../src/nexus/bus";
import type { Intent, IntentSource, LogEntry } from "../../src/nexus/types";
import type { Action, Harness, KeyPress, Recording, Snapshot } from "./types";

/* Made up here instead of imported, so that moving the product's card data changes nothing.
   With two cards, a test can see which one was opened. */
const PROJECTS = {
  id: "TEST", status: "TEST", phase: "TEST", icon: "projects", title: "PROJECTS", summary: "", telemetry: [0, 1],
  stats: [["A", "1"], ["B", "2"]] as [[string, string], [string, string]], foot: ["A", "B"] as [string, string],
  dash: { eyebrow: "", sub: "", run: "", system: "" },
};
const CARDS = [PROJECTS, { ...PROJECTS, title: "MARKETS" }];

const options = new URLSearchParams(location.search);
export const hasWorld = options.get("world") !== "none";
export const hasDashboard = options.get("dashboard") !== "none";

const mounted = new Set<string>();
export const mount = (name: string) => { mounted.add(name); return () => { mounted.delete(name); }; };

export const view = {
  shownCard: null as string | null,
  onOpen: null as ((card: typeof PROJECTS) => void) | null,
  replaceWorld: null as Harness["replaceWorld"] | null,
  dashboard: null as { readonly paused: boolean } | null,
  replaceDashboard: null as Harness["replaceDashboard"] | null,
};

let actions: Action[] = [], delays: number[] = [];
let running: number | null = null;   // the delay whose callback is running now
let calling = false;                 // the shell is being called
const waiting = new Set<number>();   // the delays that have not ended

export function record(target: Action["target"], method: string, ...args: unknown[]) {
  const { mode, openedCard } = nexusBus.get();
  // copied: the shell could change an object after passing it
  actions.push({ target, method, args: structuredClone(args), after: running, mode, openedCard });
}

/* Only delays asked for while the shell handles an intent or World's callback belong to it; React
   and the browser set timers of their own. */
function callShell(call: () => void) {
  calling = true;
  try { call(); } finally { calling = false; }
}
const realSetTimeout = window.setTimeout.bind(window), realClearTimeout = window.clearTimeout.bind(window);
window.setTimeout = ((callback: TimerHandler, ms?: number, ...args: unknown[]) => {
  if (!calling || typeof callback !== "function") return realSetTimeout(callback, ms, ...args);
  const delay = ms ?? 0;
  delays.push(delay);
  const id = realSetTimeout(() => {
    running = delay;
    try { callback(...args); } finally { running = null; waiting.delete(id); }
  }, delay);
  waiting.add(id);
  return id;
}) as typeof window.setTimeout;
/* A cancelled delay has ended too. Otherwise the test would time out waiting for it, instead of
   showing which calls are missing. */
window.clearTimeout = ((id?: number) => {
  if (id !== undefined) waiting.delete(id);
  realClearTimeout(id);
}) as typeof window.clearTimeout;

const KINDS = ["GATE", "MODE", "DASH"];
let before: Snapshot, firstEntries: Set<LogEntry>, firstCommand: unknown;

function snapshot(): Snapshot {
  const { mode, openedCard, identity } = nexusBus.get();
  return {
    mode, openedCard, shownCard: view.shownCard, identity: { ...identity },
    help: document.getElementById("nhelp") !== null,
  };
}

/* The last part of a key press can only be read after every listener has run, so keep the event
   and read it later: then it does not matter whether the shell's listener ran before this one. */
type Pressed = Omit<Required<KeyPress>, "defaultPrevented" | "focus"> & { event: KeyboardEvent };
let pressed: Pressed[] = [];
window.addEventListener("keydown", (event) => {
  pressed.push({
    event, key: event.key, meta: event.metaKey, ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey,
    target: (event.target as HTMLElement).tagName,
    mode: nexusBus.get().mode, paused: view.dashboard?.paused ?? null, emitted: [], repeat: event.repeat,
  });
}, true);
nexusBus.onIntent((intent, source, text) => {
  pressed[pressed.length - 1]?.emitted.push({ intent: structuredClone(intent), source, text: text ?? null });
});

const describeElement = (element: Element | null) =>
  element ? element.tagName + (element.id ? `#${element.id}` : "") : "none";

const harness: Harness = {
  pressStart: () => { nexusBus.setBooted(true); },
  mounted: () => [...mounted].sort(),
  snapshot,
  paused: () => view.dashboard?.paused ?? null,
  emit: (intent: Intent, source: IntentSource) => callShell(() => nexusBus.emitIntent(intent, source)),
  finishOpening(title) {
    const { onOpen } = view, card = CARDS.find((one) => one.title === title);
    if (!onOpen || !card) throw new Error(`World cannot open ${title}`);
    callShell(() => onOpen(card));
  },
  replaceWorld(by) {
    if (!view.replaceWorld) throw new Error("There is no World to replace");
    view.replaceWorld(by);
  },
  replaceDashboard() {
    if (!view.replaceDashboard) throw new Error("There is no dashboard to replace");
    view.replaceDashboard();
  },
  start() {
    actions = []; delays = [];
    before = snapshot();
    firstEntries = new Set(nexusBus.get().log);
    firstCommand = nexusBus.get().lastCommand;
  },
  pending: () => waiting.size,
  finish(): Recording {
    const { log, lastCommand } = nexusBus.get();
    return {
      before, after: snapshot(), actions, delays,
      log: log.filter((entry) => !firstEntries.has(entry) && KINDS.includes(entry.k))
        .map(({ k, v, hot }) => ({ k, v, hot: hot ?? false })),
      command: lastCommand && lastCommand !== firstCommand
        ? { text: lastCommand.text, source: lastCommand.source, ok: lastCommand.ok } : null,
    };
  },
  startKeys() { pressed = []; },
  finishKeys: () => pressed.map(({ event, ...press }) => {
    if (event.eventPhase !== Event.NONE) throw new Error(`"${press.key}" is still being handled`);
    return { ...press, defaultPrevented: event.defaultPrevented, focus: describeElement(document.activeElement) };
  }),
};
Object.assign(window, { __harness: harness });
