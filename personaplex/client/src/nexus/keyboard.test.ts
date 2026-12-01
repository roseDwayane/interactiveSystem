/* Every recorded key press. keyMap.spec.ts presses the same keys in a browser. C and M are tested
   here with stand-ins, and on the real page in shell.spec.ts. What "/" focuses is also tested in
   keyMap.spec.ts, and on the real page in navigation.spec.ts. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import keyMap from "../../e2e/fixtures/keyMap.json";
import { createKeyboard, type KeyPress } from "./keyboard";
import { fakeDashboard, fakeNavigation, fakeViews } from "./testing/fakePorts";
import type { Mode } from "./types";

type Recorded = {
  key: string; meta: boolean; ctrl: boolean; alt: boolean; shift: boolean; target: string;
  mode: Mode; paused: boolean | null; emitted: unknown[]; defaultPrevented: boolean; focus: string; repeat?: boolean;
};
type Press = Partial<Pick<Recorded, "meta" | "ctrl" | "alt" | "shift" | "target" | "mode" | "paused" | "repeat">> & { key: string };

let calls: string[];
let emitted: unknown[];

/* One keyboard for every test, made before any key is pressed, as in NexusShell: it must look up
   the mode, the dashboard and the command box again each time. */
const navigation = fakeNavigation({ mode: "embodied", openedCard: null });
const views = fakeViews({ world: null, dashboard: null });
const keyboard = createKeyboard({
  navigation, views,
  emit(intent, source, text) { calls.push("emit"); emitted.push({ intent, source, text }); },
  toggleCamera() { calls.push("camera"); },
  toggleSpeech() { calls.push("speech"); },
});

/* The only element the keyboard looks for, and only for "/". */
let commandBox: { focus(): void } | null;
beforeEach(() => {
  calls = [];
  commandBox = { focus() { calls.push("focus #ncmd-input"); } };
  vi.stubGlobal("document", { getElementById: (id: string) => (id === "ncmd-input" ? commandBox : null) });
});
afterEach(() => { vi.unstubAllGlobals(); });

/** Press a key once, and list what it did, in order. */
function press({ key, meta = false, ctrl = false, alt = false, shift = false, target = "BODY", mode = "world", paused = null, repeat = false }: Press) {
  emitted = [];
  navigation.save({ mode, openedCard: null });
  views.current.dashboard = paused === null ? null : fakeDashboard(() => {}, paused);
  const event = {
    key, metaKey: meta, ctrlKey: ctrl, altKey: alt, shiftKey: shift, repeat, target: { tagName: target },
    preventDefault() { calls.push("prevented"); },
  };
  keyboard(event as unknown as KeyPress);
  return { emitted, defaultPrevented: calls.includes("prevented") };
}

const { recordedFrom, ...sections } = keyMap;
const rows = Object.entries(sections).flatMap(([section, list]) =>
  (list as unknown as { id: string; result: Recorded }[]).map(({ id, result }) => ({ name: `${section}: ${id}`, result })));

test("all recorded keys are used, in every section", () => {
  expect(recordedFrom.label).toBe("lint-fixed shell");
  expect(Object.keys(sections)).toEqual(["keys", "withMetaCtrlAlt", "withShift", "inFields", "noFunction", "slash", "held", "dashboards"]);
  expect(rows).toHaveLength(291);
});

test.each(rows.map((row) => [row.name, row] as const))("%s", (_name, { result }) => {
  const { emitted, defaultPrevented } = press(result);
  expect({ emitted, defaultPrevented }).toStrictEqual({ emitted: result.emitted, defaultPrevented: result.defaultPrevented });
  // the browser's own action is stopped first, and then the key does only one thing
  const effect = result.emitted.length > 0 ? "emit" : result.focus === "INPUT#ncmd-input" ? "focus #ncmd-input" : null;
  expect(calls).toEqual(defaultPrevented ? ["prevented", effect] : []);
});

describe.each([["c", "camera"], ["C", "camera"], ["m", "speech"], ["M", "speech"]])("%s", (key, toggle) => {
  test.each(["embodied", "world", "assistant"] as const)(`only switches ${toggle}, in %s`, (mode) => {
    expect(press({ key, mode, shift: key === key.toUpperCase() }).emitted).toEqual([]);
    expect(calls).toEqual(["prevented", toggle]);
  });

  test("acts again each time it repeats", () => {
    press({ key });
    press({ key, repeat: true });
    expect(calls).toEqual(["prevented", toggle, "prevented", toggle]);
  });

  test.each([{ meta: true }, { ctrl: true }, { alt: true }, { target: "INPUT" }, { target: "TEXTAREA" }, { target: "SELECT" }])(
    "does nothing with %o", (more) => {
      press({ key, ...more });
      expect(calls).toEqual([]);
    });
});

test("without the command box, / does nothing more than stop the browser", () => {
  commandBox = null;
  press({ key: "/" });
  expect(calls).toEqual(["prevented"]);
});
