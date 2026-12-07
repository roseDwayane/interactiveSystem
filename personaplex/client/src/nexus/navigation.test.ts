/* What navigation asks of its ports. Each recorded row must give its whole recording from
   modeMatrix.json, and the port calls that modeMapping.json lists for it. Saves are compared by what
   later calls see, not counted: the mode and the card may be saved together. */
import { describe, expect, test } from "vitest";
import cardData from "../../e2e/fixtures/cardData.json";
import mapping from "../../e2e/fixtures/modeMapping.json";
import matrix from "../../e2e/fixtures/modeMatrix.json";
import { CARDS, type CardData } from "../world/cardCatalog";
import type { ModeResult } from "./modeRules";
import { createNavigation } from "./navigation";
import {
  fakeDashboard, fakeHelp, fakeIdentity, fakeNavigation, fakeScheduler, fakeViews, fakeWorld,
} from "./testing/fakePorts";
import type { Identity, Intent, IntentSource, Mode, NavigationState } from "./types";

type Snapshot = { mode: Mode; openedCard: string | null; shownCard: string | null; identity: Identity; help: boolean };
type Row = {
  id: string; intent?: Intent; source?: IntentSource; then?: Intent; thenWorld?: "world-2" | null; opening?: string;
  start: { paused?: boolean; without?: string; replaced?: string };
  recording: { before: Snapshot; after: Snapshot; actions: object[]; delays: number[]; log: object[]; command?: unknown };
};
type Step = { call: string; args?: unknown[]; ms?: number; run?: Step[]; when?: string };
type Mapped = { id: string; result: ModeResult; then?: ModeResult };

/** A port call, the delay it was made in, and what was saved at that moment. */
type Call = { call: string; args: unknown[]; after: number | null; mode: Mode; openedCard: string | null };

const { recordedFrom, ...sections } = matrix;
const rows = Object.values(sections).flat() as unknown as Row[];
const mapped = Object.values(mapping.rows).flat() as unknown as Mapped[];
const steps = mapping.actions as Record<string, Step[]>;
const titles = cardData.cards.map(({ title }) => title);
const UNKNOWN: Identity = { status: "unknown", name: null, score: 0, method: "none" };

/** World and the dashboard have the names that the recording page gives them. */
const nameOf = (view: string, { start }: Pick<Row, "start">) =>
  start.without === view ? null : start.replaced === view ? `${view}-2` : view;

function setUp(row: Pick<Row, "start"> & { recording: { before: Snapshot } }) {
  const { before } = row.recording;
  const calls: Call[] = [], saves: NavigationState[] = [];
  const scheduler = fakeScheduler(), help = fakeHelp(before.help), identity = fakeIdentity(UNKNOWN);
  const navigation = fakeNavigation(before);

  /** Navigation may only change the state by saving it. */
  let saved: NavigationState = { mode: before.mode, openedCard: before.openedCard };
  function savedState(): NavigationState {
    const { mode, openedCard } = navigation.get();
    expect({ mode, openedCard }, "changed without being saved").toEqual(saved);
    return saved;
  }
  const note = (port: string) => (method: string, ...args: unknown[]) => {
    const { mode, openedCard } = savedState();
    calls.push({ call: `${port}.${method}`, args: structuredClone(args), after: scheduler.running, mode, openedCard });
  };
  const world = (name: string | null) => name && fakeWorld(note(name));
  const dashboard = (name: string | null, paused = false) => name && fakeDashboard(note(name), paused);
  const views = fakeViews({ world: null, dashboard: null });
  const log = { write: note("ActivityLog").bind(null, "write") };
  const nav = createNavigation({
    log, identityStatus: () => identity.get().identity.status,
    navigation: {
      get: navigation.get,
      save({ mode, openedCard }) {
        savedState();
        navigation.save({ mode, openedCard });
        saved = { mode, openedCard };
        saves.push(saved);
      },
    },
    views: { ...views, showCard: (card) => { note("WorkViews")("showCard", card.title); views.showCard(card); } },
    help: { toggle() { note("HelpPanel")("toggle"); help.toggle(); } },
    scheduler: { schedule(run, ms) { note("Scheduler")("schedule", ms); return scheduler.schedule(run, ms); } },
    // what identityGate.ts does before START
    requestGuest() {
      const guest = { status: "guest", name: null, method: "manual" } as const;
      note("IdentityRepository")("save", guest);
      identity.save({ ...identity.get(), identity: { ...identity.get().identity, ...guest } });
      log.write("GATE", "GUEST ACCESS", true);
    },
  });
  const replaceWorld = (name: string | null) => { views.current.world = world(name) || null; };
  const replaceDashboard = (name: string | null, paused?: boolean) => { views.current.dashboard = dashboard(name, paused) || null; };
  // As on the page, navigation is created before the views exist and before anyone is known.
  replaceWorld(nameOf("world", row));
  replaceDashboard(nameOf("dashboard", row), row.start.paused);
  identity.save({ ...identity.get(), identity: before.identity });

  const snapshot = (): Snapshot => ({
    ...savedState(), identity: identity.get().identity, help: help.open,
    shownCard: views.shown.length > 0 ? views.shown[views.shown.length - 1].title : before.shownCard,
  });
  return { nav, calls, saves, views, identity, scheduler, snapshot, savedState, replaceWorld, replaceDashboard };
}

function run(row: Row) {
  const it = setUp(row), before = it.snapshot();
  if (row.opening) it.nav.openCard({ title: row.opening } as CardData);
  else it.nav.handle(row.intent!, row.source!);
  if (row.thenWorld !== undefined) it.replaceWorld(row.thenWorld);
  if (row.then) it.nav.handle(row.then, row.source!);
  it.scheduler.pass(10_000);
  expect(it.scheduler.waiting()).toBe(0);
  return { ...it, before };
}

/** The calls the mapping lists for a row, in order, with what is saved when each is made. */
function mappedCalls(row: Row, { result, then }: Mapped) {
  const calls: Call[] = [], waiting: { ms: number; run: () => void }[] = [];
  const { before } = row.recording;
  const dashboard = nameOf("dashboard", row);
  let { mode, openedCard } = before, paused = row.start.paused ?? false, after: number | null = null;
  let world = nameOf("world", row);

  function carryOut(wanted: ModeResult) {
    const from = mode, views: Record<string, string | null> = { WorldControls: world, Dashboard: dashboard };
    function perform(list: Step[], card?: string) {
      for (const { call, args = [], ms, run: later, when } of list) {
        if (when) continue;   // these tests have no voice session
        const values: Record<string, unknown> = {
          $card: card, $title: card, $index: titles.indexOf(card ?? ""), $mode: wanted.mode,
          $modes: `${from} → ${wanted.mode}`.toUpperCase(), $paused: dashboard && paused ? "PAUSED" : "RUNNING",
        };
        const given = JSON.parse(JSON.stringify(args), (_key, value: unknown) =>
          (typeof value === "string" && value in values ? values[value] : value)) as unknown[];
        const [port, method] = call.split(".");
        if (call === "NavigationRepository.save") {
          ({ mode, openedCard } = { mode, openedCard, ...(given[0] as object) });
          continue;
        }
        const name = port in views ? views[port] : port;
        if (name !== null) {
          calls.push({ call: `${name}.${method}`, args: call === "Scheduler.schedule" ? [ms] : given, after, mode, openedCard });
        }
        if (port === "Dashboard") paused = method === "togglePause" ? !paused : method === "pause" || (method !== "resume" && paused);
        if (later) waiting.push({ ms: ms!, run: () => { perform(later, card); } });
      }
    }
    const isFirst = ({ kind }: { kind: string }) => mapping.beforeModeChange.includes(kind);
    const ofCard = (action: object) => (action as { card?: string }).card;
    for (const action of wanted.actions.filter(isFirst)) {
      if (action.kind === "needWorld" && !world) return;
      perform(steps[action.kind], ofCard(action));
    }
    if (wanted.mode !== mode) perform(mapping.modeChange);
    for (const action of wanted.actions.filter((one) => !isFirst(one))) perform(steps[action.kind], ofCard(action));
  }

  carryOut(result);
  if (row.thenWorld !== undefined) world = row.thenWorld;
  if (then) carryOut(then);
  for (const { ms, run: later } of waiting.sort((a, b) => a.ms - b.ms)) { after = ms; later(); }
  return { calls, saved: { mode, openedCard } };
}

test("all recorded rows are used", () => {
  expect(recordedFrom.label).toBe("lint-fixed shell");
  expect(rows).toHaveLength(273);
  expect(rows.map(({ id }) => id).sort()).toEqual(mapped.map(({ id }) => id).sort());
});

describe.each(rows.map((row) => [row.id, row] as const))("%s", (id, row) => {
  test("gives the whole recording", () => {
    const { calls, saves, scheduler, snapshot, before: started } = run(row);
    // how the HUD shows the command does not go through navigation
    const { before, after, actions, delays, log } = row.recording;
    expect(Object.keys(row.recording)).toEqual(["before", "after", "actions", "delays", "log", "command"]);
    expect({
      before: started,
      after: snapshot(),
      actions: calls.filter(({ call }) => /^(world|dashboard)/.test(call)).map(({ call, ...rest }) => {
        const [target, method] = call.split(".");
        return { target, method, ...rest };
      }),
      delays: scheduler.delays,
      log: calls.filter(({ call }) => call === "ActivityLog.write").map(({ args: [k, v, hot] }) => ({ k, v, hot })),
    }).toStrictEqual({ before, after, actions, delays, log });
    // an older card may already be saved, so it is not enough that there is one
    const entering = saves.filter(({ mode }, i) => mode === "assistant" && (i > 0 ? saves[i - 1] : before).mode !== mode);
    expect(entering.map(({ openedCard }) => openedCard)).toEqual(entering.map(() => after.openedCard));
  });

  test("makes the calls that the mapping lists", () => {
    const { calls, savedState } = run(row);
    expect({ calls, saved: savedState() }).toStrictEqual(mappedCalls(row, mapped.find((one) => one.id === id)!));
  });
});

/* ---- what neither file can show ---- */

const GUEST: Identity = { status: "guest", name: null, score: 0, method: "manual" };
const start = (mode: Mode, openedCard: string | null = null, identity = GUEST) =>
  setUp({ start: {}, recording: { before: { mode, openedCard, shownCard: openedCard, help: false, identity } } });

test("an intent shows the card from the catalog, and World's callback the card it passed", () => {
  const { nav, views } = start("assistant", "PROJECTS");
  nav.handle({ kind: "focus_card", card: "markets" }, "speech");
  const opened = { ...CARDS[3] };
  nav.openCard(opened);
  expect(views.shown[0]).toBe(CARDS[2]);
  expect(views.shown[1]).toBe(opened);
});

test.each(["open_card", "focus_card"] as const)("%s for the card that is already open still shows and saves it", (kind) => {
  const { nav, views, saves } = start("assistant", "PROJECTS");
  nav.handle({ kind, card: "PROJECTS" }, "speech");
  expect(views.shown).toEqual([CARDS[3]]);
  expect(saves.length).toBeGreaterThan(0);
});

test("World's callback for the card that is already open still shows and saves it", () => {
  const { nav, views, saves } = start("assistant", "PROJECTS");
  nav.openCard(CARDS[3]);
  expect(views.shown).toEqual([CARDS[3]]);
  expect(saves.length).toBeGreaterThan(0);
});

test("a dashboard that was used and then replaced is not used again", () => {
  const { nav, calls, replaceDashboard } = start("assistant", "PROJECTS");
  const made = () => calls.splice(0).filter(({ call }) => call.startsWith("dashboard")).map(({ call }) => call);
  for (const kind of ["next", "prev", "pause", "resume"] as const) nav.handle({ kind }, "speech");
  nav.handle({ kind: "pause" }, "gesture");
  expect(made()).toEqual(["dashboard.next", "dashboard.prev", "dashboard.pause", "dashboard.resume", "dashboard.togglePause"]);
  replaceDashboard("dashboard-2");
  for (const kind of ["next", "prev", "pause", "resume"] as const) nav.handle({ kind }, "speech");
  nav.handle({ kind: "pause" }, "gesture");
  expect(made()).toEqual(["dashboard-2.next", "dashboard-2.prev", "dashboard-2.pause", "dashboard-2.resume", "dashboard-2.togglePause"]);
  replaceDashboard(null);
  nav.handle({ kind: "next" }, "speech");
  expect(made()).toEqual([]);
});

test("someone who was refused can enter World after becoming a guest", () => {
  const { nav, savedState } = start("embodied", null, UNKNOWN);
  nav.handle({ kind: "enter_world" }, "speech");
  expect(savedState().mode).toBe("embodied");
  nav.handle({ kind: "guest" }, "speech");
  nav.handle({ kind: "enter_world" }, "speech");
  expect(savedState().mode).toBe("world");
});

test("nothing is saved or logged when neither the mode nor the card changes", () => {
  const { nav, calls, saves } = start("embodied");
  for (const kind of ["home", "back", "next", "pause", "resume"] as const) nav.handle({ kind }, "speech");
  expect(calls).toEqual([]);
  expect(saves).toEqual([]);
});

test("leaving Assistant keeps the opened card", () => {
  const { nav, savedState } = start("assistant", "PROJECTS");
  nav.handle({ kind: "back" }, "key");
  expect(savedState()).toEqual({ mode: "world", openedCard: "PROJECTS" });
});

/* A dashboard may have a detail page open on top of it (HYPERSCANNING). `back` closes that page
   first, and leaves Assistant only when there was none. Nothing else asks the dashboard. */
describe("back while the dashboard has a detail page open", () => {
  function opened(answer: boolean | "none", mode: Mode = "assistant") {
    const all = start(mode, "HYPERSCANNING");
    const asked: string[] = [];
    const dashboard = fakeDashboard((method) => { asked.push(method); });
    if (answer !== "none") dashboard.closeDetail = () => { asked.push("closeDetail"); return answer; };
    all.views.current.dashboard = dashboard;
    all.calls.length = 0;
    return { ...all, asked };
  }

  test.each(["key", "speech", "gesture", "model", "ui"] as const)("closes the page and stays in Assistant (%s)", (source) => {
    const { nav, asked, calls, saves, savedState } = opened(true);
    nav.handle({ kind: "back" }, source);
    expect(asked).toEqual(["closeDetail"]);
    expect(savedState()).toEqual({ mode: "assistant", openedCard: "HYPERSCANNING" });
    expect(saves).toEqual([]);
    expect(calls.map(({ call, args }) => [call, args])).toEqual([["ActivityLog.write", ["DASH", "DETAIL CLOSED", false]]]);
  });

  test("leaves for World once no page is open, as it always did", () => {
    const { nav, asked, calls, savedState } = opened(false);
    nav.handle({ kind: "back" }, "key");
    expect(asked).toEqual(["closeDetail"]);
    expect(savedState()).toEqual({ mode: "world", openedCard: "HYPERSCANNING" });
    expect(calls.map(({ call, args }) => [call, args])).toEqual([["ActivityLog.write", ["MODE", "ASSISTANT → WORLD", true]]]);
  });

  test("a second back leaves, after the first one closed the page", () => {
    const { nav, views, savedState } = opened(true);
    let open = true;
    views.current.dashboard!.closeDetail = () => { const was = open; open = false; return was; };
    nav.handle({ kind: "back" }, "key");
    expect(savedState().mode).toBe("assistant");
    nav.handle({ kind: "back" }, "key");
    expect(savedState().mode).toBe("world");
  });

  test("a dashboard without detail pages, or no dashboard, changes nothing", () => {
    const plain = opened("none");
    plain.nav.handle({ kind: "back" }, "key");
    expect(plain.asked).toEqual([]);
    expect(plain.savedState().mode).toBe("world");

    const none = opened("none");
    none.views.current.dashboard = null;
    none.nav.handle({ kind: "back" }, "key");
    expect(none.savedState().mode).toBe("world");
  });

  test("only back in Assistant asks", () => {
    for (const mode of ["world", "embodied"] as const) {
      const { nav, asked } = opened(true, mode);
      nav.handle({ kind: "back" }, "key");
      expect(asked, mode).toEqual([]);
    }
    // each of these starts in Assistant, with the page open
    const others: Intent[] = [
      { kind: "home" }, { kind: "enter_world" }, { kind: "show_help" }, { kind: "open" }, { kind: "guest" },
      { kind: "open_card", card: "projects" }, { kind: "focus_card", card: "weather" },
    ];
    for (const intent of others) {
      const { nav, asked } = opened(true);
      nav.handle(intent, "speech");
      expect(asked, intent.kind).not.toContain("closeDetail");
    }
    // these four reach the dashboard, which decides for itself what they mean while a page is open
    const { nav, asked } = opened(true);
    for (const kind of ["next", "prev", "pause", "resume"] as const) nav.handle({ kind }, "key");
    expect(asked).toEqual(["next", "prev", "pause", "resume"]);
  });
});

/* Phase C: a page named by voice, or under a gesture's pinch, is asked of the dashboard on screen,
   and only in Assistant. The rules do nothing with it, so it never opens the focused World card. */
describe("open with a page", () => {
  function shown(mode: Mode, answer: boolean | "none" = true) {
    const all = start(mode, "HYPERSCANNING");
    const asked: unknown[][] = [];
    const dashboard = fakeDashboard((method, ...args) => { asked.push([method, ...args]); });
    if (answer !== "none") dashboard.openDetail = (page) => { asked.push(["openDetail", page]); return answer; };
    all.views.current.dashboard = dashboard;
    all.calls.length = 0;
    return { ...all, asked };
  }

  test.each(["speech", "gesture", "key", "ui"] as const)("opens the page on the dashboard and stays in Assistant (%s)", (source) => {
    const { nav, asked, calls, saves, savedState } = shown("assistant");
    nav.handle({ kind: "open", page: "timeline" }, source);
    expect(asked).toEqual([["openDetail", "timeline"]]);
    expect(savedState()).toEqual({ mode: "assistant", openedCard: "HYPERSCANNING" });
    expect(saves).toEqual([]);
    expect(calls.map(({ call, args }) => [call, args])).toEqual([["ActivityLog.write", ["DASH", "DETAIL TIMELINE", false]]]);
  });

  test("a page that the dashboard does not have, or a dashboard without pages, is logged and changes nothing", () => {
    for (const answer of [false, "none"] as const) {
      const { nav, calls, saves, savedState } = shown("assistant", answer);
      nav.handle({ kind: "open", page: "timeline" }, "speech");
      expect(savedState().mode, String(answer)).toBe("assistant");
      expect(saves).toEqual([]);
      expect(calls.map(({ call, args }) => [call, args])).toEqual([["ActivityLog.write", ["DASH", "NO PAGE TIMELINE HERE", false]]]);
    }
  });

  test("in World and in Embodied it only says so: not even the focused card opens", () => {
    for (const mode of ["world", "embodied"] as const) {
      const { nav, asked, calls, saves, scheduler } = shown(mode);
      nav.handle({ kind: "open", page: "timeline" }, "speech");
      scheduler.pass(1000);
      expect(asked, mode).toEqual([]);
      expect(calls.map(({ call, args }) => [call, args]), mode).toEqual([["ActivityLog.write", ["DASH", "PAGE TIMELINE · ONLY IN ASSISTANT", false]]]);
      expect(saves, mode).toEqual([]);
    }
  });

  test("open without a page is what it always was", () => {
    const { nav, asked } = shown("assistant");
    nav.handle({ kind: "open" }, "gesture");
    expect(asked).toEqual([]);
  });
});

test("a delayed opening uses the World from when the intent arrived, even if it is replaced halfway", () => {
  const { nav, calls, scheduler, replaceWorld } = start("embodied");
  nav.handle({ kind: "open_card", card: "PROJECTS" }, "speech");
  scheduler.pass(649);
  replaceWorld(null);
  expect(calls.filter(({ call }) => call.startsWith("world"))).toEqual([]);
  scheduler.pass(1);
  expect(calls.slice(-2).map(({ call, args }) => [call, args])).toEqual([["world.focus", [3, { quiet: true }]], ["world.open", []]]);
});
