/* Every keyboard case. The recorder and keyMap.spec.ts run these same sections in the same way.
   These are NexusShell's keys on the recording page:
   - C and M are never pressed here, because they would start the camera or speech recognition.
     They are tested on the real page.
   - Space has no function in the shell. On the real page, ParticleHead listens for it as well. */
import { expect, type Browser } from "@playwright/test";
import type { KeyPress } from "../harness/types";
import { describeStart, onFreshPage, recordKey, type Press, type Start } from "../support/harness";
import { MODES } from "./modeCases";

export type KeyCase = Press & { id: string; start: Start };
export type RecordedKey = KeyCase & { result: KeyPress };

/* Every key that can send an intent. */
export const KEYS = [
  "1", "2", "3", "ArrowRight", "d", "D", "ArrowLeft", "a", "A", "Enter", "Escape", "Backspace",
  "p", "P", "g", "G", "h", "H", "?",
];
/* The same keys by their place on a US keyboard, so that Shift changes which key arrives, as it
   does when someone types. By its letter, "d" would stay "d". */
const WITH_SHIFT = [
  "Digit1", "Digit2", "Digit3", "ArrowRight", "KeyD", "ArrowLeft", "KeyA", "Enter", "Escape", "Backspace",
  "KeyP", "KeyG", "KeyH", "Slash",
];
const NO_FUNCTION = [
  "0", "4", "b", "B", "q", " ", "Tab", "Delete", "Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown",
  "Meta", "Control", "Alt", "Shift",
];
const HELD = ["Meta", "Control", "Alt"] as const;
const FIELDS = ["INPUT", "TEXTAREA", "SELECT"] as const;

const NAMES: Record<string, string> = { " ": "Space", "/": "Slash" };
function keyCase(start: Start, key: string, { modifier = null, target = "BODY", held }: Partial<Press> = {}): KeyCase {
  const name = `${modifier ? `${modifier}+` : ""}${NAMES[key] ?? key}${held ? "/held" : ""}`;
  return { id: `${describeStart(start)}/${target}/${name}`, start, key, modifier, target, ...(held ? { held } : {}) };
}

const starts = MODES.map((mode): Start => ({ mode, identity: "guest" }));
// every one of these keys sends an intent in World, so each one that is ignored there shows it
const world: Start = { mode: "world", identity: "guest" };
const assistant: Start = { mode: "assistant", identity: "guest" };
const held = { held: true } as const;

export const SECTIONS = {
  /** P also depends on whether the dashboard is paused, or missing. */
  keys: [
    ...starts.flatMap((start) => KEYS.map((key) => keyCase(start, key))),
    ...starts.flatMap((start) => ["p", "P"].map((key) => keyCase({ ...start, paused: true }, key))),
    ...["p", "P"].map((key) => keyCase({ mode: "assistant", identity: "guest", without: "dashboard" }, key)),
    ...["Enter", "g"].map((key) => keyCase(world, key, { target: "BUTTON" })),
  ],
  withMetaCtrlAlt: HELD.flatMap((modifier) => KEYS.map((key) => keyCase(world, key, { modifier }))),
  withShift: WITH_SHIFT.map((key) => keyCase(world, key, { modifier: "Shift" })),
  inFields: FIELDS.flatMap((target) => KEYS.map((key) => keyCase(world, key, { target }))),
  noFunction: starts.flatMap((start) => NO_FUNCTION.map((key) => keyCase(start, key))),
  /** "/" moves the focus to the command box instead of sending an intent. */
  slash: [
    ...starts.map((start) => keyCase(start, "/")),
    ...HELD.map((modifier) => keyCase(world, "/", { modifier })),
    ...FIELDS.map((target) => keyCase(world, "/", { target })),
  ],
  /** What the first repeat does. The press before it has already had its own effect. */
  held: [
    ...KEYS.map((key) => keyCase(world, key, held)),
    ...["ArrowRight", "ArrowLeft", "p"].map((key) => keyCase(assistant, key, held)),
    keyCase({ ...assistant, paused: true }, "p", held),
    keyCase({ mode: "embodied", identity: "guest" }, "Enter", held),
    // ignored, as they are the first time
    keyCase(world, "ArrowRight", { ...held, target: "INPUT" }),
    keyCase(world, "ArrowRight", { ...held, modifier: "Meta" }),
    keyCase(world, "b", held),
  ],
  /** P after the dashboard was replaced, or after it was paused, left and shown again. */
  dashboards: ([{ replaced: "dashboard" }, { replaced: "dashboard", paused: true }, { returned: true }] as const)
    .flatMap((more) => ["p", "P"].map((key) => keyCase({ ...assistant, ...more }, key))),
};
export type Section = keyof typeof SECTIONS;

export function runKey(browser: Browser, press: KeyCase): Promise<RecordedKey> {
  return onFreshPage(browser, press.start, async (page) => ({ ...press, result: await recordKey(page, press) }));
}

/** Typing in a field, pressing a key with Meta, Ctrl or Alt, a key without a function and "/"
    must never send an intent. Every key that can send one must do so in World. */
export function checkEmitted(recorded: Record<Section, RecordedKey[]>) {
  const { keys, withMetaCtrlAlt, inFields, noFunction, slash, held: repeats } = recorded;
  const emitting = (cases: RecordedKey[]) => cases.filter(({ result }) => result.emitted.length > 0);
  expect(emitting([withMetaCtrlAlt, inFields, noFunction, slash].flat()).map(({ id }) => id)).toEqual([]);
  expect(emitting(keys).map(({ id }) => id)).toEqual(expect.arrayContaining(KEYS.map((key) => `world/BODY/${key}`)));
  // the last three held keys are the ignored ones
  expect(emitting(repeats)).toEqual(repeats.slice(0, -3));
}
