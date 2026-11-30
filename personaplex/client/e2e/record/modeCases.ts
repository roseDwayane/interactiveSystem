/* Every mode case. The recorder and modeMatrix.spec.ts run these same sections in the same way. */
import { expect, type Browser } from "@playwright/test";
import type { Intent, IntentSource, Mode } from "../../src/nexus/types";
import type { Recording } from "../harness/types";
import {
  describeStart, onFreshPage, recordIntents, recordOpening, recordReplacingWorld, type Start,
} from "../support/harness";

type IntentCase = {
  id: string;
  start: Start;
  intent: Intent;
  source: IntentSource;
  /** Sent right after `intent`, before any of its delays end. */
  then?: Intent;
  /** Takes the place of World right after `intent`: before `then`, and before any delays end. */
  thenWorld?: "world-2" | null;
};
/** Not an intent: World calls the shell when it has finished opening this card. */
type OpeningCase = { id: string; start: Start; opening: string };
export type ModeCase = IntentCase | OpeningCase;
export type RecordedMode = ModeCase & { recording: Recording };

export const MODES: Mode[] = ["embodied", "world", "assistant"];
const card = "PROJECTS";
/* PROJECTS is already open in Assistant, so only another card shows that the card changes. */
const OTHER_CARD = "MARKETS";
/* One intent of every kind: the type check fails if one is missing. */
const INTENTS: { [K in Intent["kind"]]: Extract<Intent, { kind: K }> } = {
  enter_world: { kind: "enter_world" },
  open_card: { kind: "open_card", card },
  focus_card: { kind: "focus_card", card },
  next: { kind: "next" },
  prev: { kind: "prev" },
  open: { kind: "open" },
  back: { kind: "back" },
  home: { kind: "home" },
  pause: { kind: "pause" },
  resume: { kind: "resume" },
  guest: { kind: "guest" },
  show_help: { kind: "show_help" },
};
const ALL = Object.values(INTENTS);
const { open_card, focus_card, next, prev, open, back, home, pause, resume, guest, show_help } = INTENTS;

function describeIntent(intent: Intent) {
  return "card" in intent && intent.card !== card ? `${intent.kind}(${intent.card})` : intent.kind;
}

function modeCase(start: Start, intent: Intent, source: IntentSource = "speech", then?: Intent): IntentCase {
  const id = [describeStart(start), describeIntent(intent), source, ...(then ? [`then-${describeIntent(then)}`] : [])].join("/");
  return { id, start, intent, source, ...(then ? { then } : {}) };
}

function replacingWorld(mode: Mode, thenWorld: "world-2" | null, then?: Intent): IntentCase {
  const opening = modeCase(asGuest(mode), open_card, "speech", then);
  return { ...opening, id: `${opening.id}/with-${thenWorld ?? "no-world"}`, thenWorld };
}

const openingCase = (start: Start, opening: string): OpeningCase =>
  ({ id: `${describeStart(start)}/onOpen(${opening})`, start, opening });

const asGuest = (mode: Mode, more: Partial<Start> = {}): Start => ({ mode, identity: "guest", ...more });
const asUnknown = (mode: Mode, more: Partial<Start> = {}): Start => ({ mode, identity: "unknown", ...more });
const asVerified = (mode: Mode): Start => ({ mode, identity: "verified" });

/** 3 modes × 12 intents × gesture and speech, as a guest. */
const MATRIX = MODES.flatMap((mode) => ALL.flatMap((intent) =>
  (["gesture", "speech"] as const).map((source) => modeCase(asGuest(mode), intent, source))));

/** Intents that need a known identity, sent without one. */
const GATE = [
  ...MODES.flatMap((mode) => [INTENTS.enter_world, open_card].map((intent) => modeCase(asUnknown(mode), intent))),
  modeCase(asUnknown("embodied"), open),
];

const OTHERS = ["model", "key", "ui"] as const;
const SOURCES = ["gesture", "speech", ...OTHERS] as const;
const assistant = asGuest("assistant");
const paused = asGuest("assistant", { paused: true });
const openOther: Intent = { kind: "open_card", card: OTHER_CARD };

/** Cases the matrix cannot hold. They do not count towards its 72 + 7. */
const EXTRA = [
  // pausing, and moving in the dashboard
  ...OTHERS.map((source) => modeCase(assistant, pause, source)),
  ...SOURCES.map((source) => modeCase(paused, pause, source)),
  ...SOURCES.map((source) => modeCase(paused, resume, source)),
  ...OTHERS.flatMap((source) => [next, prev].map((intent) => modeCase(assistant, intent, source))),

  // a view that could not be created
  modeCase(asGuest("assistant", { without: "dashboard" }), pause, "gesture"),
  ...[pause, resume, next, prev].map((intent) => modeCase(asGuest("assistant", { without: "dashboard" }), intent)),
  ...MODES.flatMap((mode) => [open_card, focus_card].flatMap((intent) =>
    [card, OTHER_CARD].map((name) => modeCase(asGuest(mode, { without: "world" }), { ...intent, card: name })))),
  ...[open, next, prev].map((intent) => modeCase(asGuest("world", { without: "world" }), intent)),

  // another card, a name in lower case, and a name that no card has
  ...MODES.flatMap((mode) => [open_card, focus_card].flatMap((intent) =>
    [OTHER_CARD, "projects", "NO SUCH CARD"].map((name) => modeCase(asGuest(mode), { ...intent, card: name })))),

  // becoming a guest, and asking again
  modeCase(asUnknown("embodied"), guest, "key"),
  ...(["key", "ui"] as const).map((source) => modeCase(asGuest("embodied"), guest, source)),
  // the help window is already open
  ...MODES.map((mode) => modeCase(asGuest(mode, { help: true }), show_help)),

  // without an identity: everything that is not in the gate cases, and what is checked first
  ...MODES.flatMap((mode) => ALL.map((intent) => modeCase(asUnknown(mode), intent)))
    .filter(({ id }) => !GATE.some((gate) => gate.id === id)),
  modeCase(asUnknown("embodied"), { kind: "open_card", card: "NO SUCH CARD" }),
  modeCase(asUnknown("embodied", { without: "world" }), open_card),

  // a second intent while a card is still waiting to be opened
  modeCase(asGuest("world"), open_card, "speech", openOther),
  modeCase(asGuest("embodied"), open_card, "speech", openOther),
  ...[back, home].map((intent) => modeCase(asGuest("world"), open_card, "speech", intent)),
  modeCase(asGuest("embodied"), open_card, "speech", home),

  // PROJECTS is already open here, so only another card shows that a refused one is not opened
  modeCase(asUnknown("assistant"), openOther),
];

const newDashboard = asGuest("assistant", { replaced: "dashboard" });
const returned = asGuest("assistant", { returned: true });

/** Only `matrix` and `gate` count towards the 72 + 7. */
export const SECTIONS = {
  matrix: MATRIX,
  gate: GATE,
  extra: EXTRA,

  /** Every intent after the speaker service has verified Sam: not only guests may work. */
  verified: MODES.flatMap((mode) => ALL.map((intent) => modeCase(asVerified(mode), intent))),

  /** Which World or dashboard the shell uses when there has been more than one. */
  views: [
    // World is replaced or removed while a card waits to be opened, perhaps with a second card
    ...(["embodied", "world"] as const).flatMap((mode) => [
      replacingWorld(mode, "world-2"), replacingWorld(mode, null), replacingWorld(mode, "world-2", openOther),
    ]),
    // World or the dashboard was replaced earlier, after the shell had used the first one
    ...[next, prev, focus_card, open, open_card].map((intent) => modeCase(asGuest("world", { replaced: "world" }), intent)),
    ...[newDashboard, { ...newDashboard, paused: true } as const].flatMap((start) => [
      ...[next, prev, pause, resume].map((intent) => modeCase(start, intent)),
      modeCase(start, pause, "gesture"),
    ]),
    // the dashboard plays again when it is shown again
    ...(["gesture", "speech"] as const).map((source) => modeCase(returned, pause, source)),
  ],

  /** World's callback. PROJECTS may have been opened before, so MARKETS shows that the card changes. */
  opened: [
    ...[asGuest, asUnknown, asVerified].flatMap((as) => MODES.map((mode) => openingCase(as(mode), OTHER_CARD))),
    openingCase(asGuest("assistant"), card),   // the card that is already open
    openingCase(asGuest("world", { help: true }), OTHER_CARD),
  ],

  /** Every intent except show_help while the help window is open, and the gate. */
  helpOpen: [
    ...(["world", "assistant"] as const).flatMap((mode) =>
      ALL.filter((intent) => intent !== show_help).map((intent) => modeCase(asGuest(mode, { help: true }), intent))),
    ...[guest, INTENTS.enter_world].map((intent) => modeCase(asUnknown("embodied", { help: true }), intent)),
  ],
};
export type Section = keyof typeof SECTIONS;

export function runMode(browser: Browser, mode: ModeCase): Promise<RecordedMode> {
  return onFreshPage(browser, mode.start, async (page) => {
    if ("opening" in mode) return { ...mode, recording: await recordOpening(page, mode.opening) };
    const { source, intent, thenWorld } = mode, then = mode.then ? [mode.then] : [];
    const recording = thenWorld === undefined ? recordIntents(page, source, intent, ...then)
      : recordReplacingWorld(page, source, intent, thenWorld, ...then);
    return { ...mode, recording: await recording };
  });
}

/** The source changes what happens only when pausing in Assistant, where it must change it. The
    HUD's command record also depends on the source, so it is left out. */
export function checkSources(matrix: RecordedMode[]) {
  const result = (id: string) => {
    const found = matrix.find((recorded) => recorded.id === id);
    if (!found) throw new Error(`${id} is missing`);
    const { before, after, actions, delays, log } = found.recording;
    return JSON.stringify({ before, after, actions, delays, log });
  };
  const different = MODES.flatMap((mode) => ALL.map(({ kind }) => `${mode}/${kind}`))
    .filter((id) => result(`${id}/gesture`) !== result(`${id}/speech`));
  expect(different).toEqual(["assistant/pause"]);
}
