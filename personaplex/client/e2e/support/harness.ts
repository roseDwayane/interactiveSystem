/* Opens the recording page, which runs the real shell with stand-ins for its three views. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Browser, type Page, type WebSocketRoute } from "@playwright/test";
import type { Intent, IntentSource, Mode } from "../../src/nexus/types";
import type { Harness, KeyPress, Recording } from "../harness/types";
import { listening, prepareBrowser, say, settle } from "./browser";
import { blockExternal } from "./network";
import { HARNESS_HOST } from "./site";

type HarnessWindow = typeof window & { __harness: Harness };

/* What the speaker service sends to verify Sam: its status and two results. Both results are from
   the same conversation, and the second one is newer. */
const { messages: { status, recognised } } = JSON.parse(readFileSync(
  fileURLToPath(new URL("../../../personaplex_mlx/tests/fixtures/speaker_messages.json", import.meta.url)), "utf8",
)) as { messages: { status: object; recognised: { t: number; seq: number } } };
const VERIFY_SAM = [
  { ...status, profiles: ["Sam"] },
  recognised,
  { ...recognised, t: recognised.t + 0.5, seq: recognised.seq + 1 },
].map((message) => JSON.stringify(message));

export type Start = {
  mode: Mode;
  identity: "guest" | "unknown" | "verified";
  paused?: true;
  /** The help window is open. */
  help?: true;
  /** This view could not be created. */
  without?: "world" | "dashboard";
  /** The shell used this view, and then it was replaced. `paused` is about the new dashboard; the
      first one was left the other way round. */
  replaced?: "world" | "dashboard";
  /** The dashboard was paused, left and shown again. */
  returned?: true;
};

export const describeStart = ({ mode, identity, paused, help, without, replaced, returned }: Start) => [
  mode, identity !== "guest" && identity, paused && "paused", help && "help", without && `no-${without}`,
  replaced && `new-${replaced}`, returned && "returned",
].filter(Boolean).join("-");

/** Give a case a page of its own, in a new browser context, and bring it to its starting point.
    The result is returned as JSON would store it, so it can be compared with a fixture. With
    `speech`, a fake recogniser listens from the starting point on; nothing else changes. */
export async function onFreshPage<T>(
  browser: Browser, start: Start, run: (page: Page) => Promise<T>, { speech = false } = {},
): Promise<T> {
  const context = await browser.newContext();
  try {
    const network = await blockExternal(context, HARNESS_HOST);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    if (speech) await prepareBrowser(page, { speech: true });
    await openHarness(page, start);
    await prepare(page, start);
    if (speech) {
      // the recording page has no START, so speech commands are switched on with M
      await page.keyboard.press("m");
      await expect.poll(() => listening(page), { intervals: [20] }).toBe(1);
    }
    const result = await run(page);
    expect(network.blocked).toEqual([]);
    expect(errors).toEqual([]);
    return JSON.parse(JSON.stringify(result)) as T;
  } finally {
    await context.close();
  }
}

/** /api/speaker opens, so the shell never gives up on the speaker service. It stays silent, and no
    one is verified, unless the case needs Sam. */
async function openHarness(page: Page, { identity, without }: Start) {
  const speaker: WebSocketRoute[] = [];
  await page.routeWebSocket((url) => url.host === HARNESS_HOST && url.pathname === "/api/speaker", (ws) => { speaker.push(ws); });
  await page.goto(`http://${HARNESS_HOST}/index.html?${without ? `${without}=none` : ""}`);
  await expect.poll(() => page.evaluate(() => (window as HarnessWindow).__harness?.mounted()), { intervals: [20] })
    .toEqual(["DashboardView", "Queue", "WorldView"]);
  if (identity === "verified") {
    // a conversation's results come after START
    await page.evaluate(() => { (window as HarnessWindow).__harness.pressStart(); });
    await expect.poll(() => speaker.length, { intervals: [20] }).toBe(1);
    VERIFY_SAM.forEach((message) => { speaker[0].send(message); });
  }
}

/** Intents are sent in one go, so a second one always arrives before the first one's delay ends. */
async function emit(page: Page, source: IntentSource, ...intents: Intent[]) {
  await page.evaluate(([all, from]) => {
    for (const intent of all) (window as HarnessWindow).__harness.emit(intent, from);
  }, [intents, source] as const);
  await settle(page);
}

async function finishOpening(page: Page, title: string) {
  await page.evaluate((opened) => (window as HarnessWindow).__harness.finishOpening(opened), title);
  await settle(page);
}

/** Use the first World or dashboard, so that anything the shell keeps is from that one, and then
    replace it. */
async function replaceView(page: Page, { replaced, paused }: Start) {
  if (replaced === "world") {
    await emit(page, "ui", { kind: "next" }, { kind: "prev" }, { kind: "focus_card", card: "PROJECTS" }, { kind: "open" });
    await page.evaluate(() => (window as HarnessWindow).__harness.replaceWorld("world-2"));
  } else {
    await emit(page, "ui", { kind: "next" }, { kind: "prev" }, { kind: "pause" }, { kind: "resume" });
    await emit(page, "gesture", { kind: "pause" }, { kind: "pause" });
    await pressOnce(page, "p");
    await pressOnce(page, "p");
    if (!paused) await emit(page, "ui", { kind: "pause" });
    await page.evaluate(() => (window as HarnessWindow).__harness.replaceDashboard());
  }
}

/** Reach a starting point through the speaker service, the shell's own intents and World's
    callback. Without a known identity, or when that is what a case is about, use the callback. */
async function prepare(page: Page, start: Start) {
  const { mode, identity, paused = false, help = false, without, replaced, returned } = start;
  if (identity === "guest") await emit(page, "ui", { kind: "guest" });
  if (identity === "verified") {
    await expect.poll(() => page.evaluate(() => (window as HarnessWindow).__harness.snapshot().identity),
      { intervals: [20] }).toMatchObject({ status: "verified", name: "Sam" });
    await settle(page);
  }
  if (mode === "assistant" || paused || (mode === "world" && identity !== "guest")) {
    await finishOpening(page, "PROJECTS");
    if (replaced === "dashboard") await replaceView(page, start);
    if (paused) await emit(page, "ui", { kind: "pause" });
    if (returned) {
      await emit(page, "ui", { kind: "pause" });
      await emit(page, "ui", { kind: "back" });
      await finishOpening(page, "PROJECTS");
    }
    if (mode !== "assistant") await emit(page, "ui", { kind: "back" });
    if (mode === "embodied") await emit(page, "ui", { kind: "back" });
  } else if (mode === "world") {
    await emit(page, "ui", { kind: "enter_world" });
    if (replaced === "world") await replaceView(page, start);
  }
  if (help) await emit(page, "ui", { kind: "show_help" });

  const reached = await page.evaluate(() => {
    const { snapshot, paused: isPaused } = (window as HarnessWindow).__harness;
    const { mode: now, identity: { status }, help: shown } = snapshot();
    return { mode: now, identity: status, help: shown, paused: isPaused() };
  });
  expect(reached).toEqual({ mode, identity, help, paused: without === "dashboard" ? null : paused });
}

/** Record everything that happens, including after the delays that were asked for. */
async function record(page: Page, act: () => Promise<void>): Promise<Recording> {
  await page.evaluate(() => (window as HarnessWindow).__harness.start());
  await act();
  await expect.poll(() => page.evaluate(() => (window as HarnessWindow).__harness.pending()), { intervals: [50] }).toBe(0);
  await settle(page);
  return page.evaluate(() => (window as HarnessWindow).__harness.finish());
}

/** Send one intent, or several in a row, and record everything they cause. */
export const recordIntents = (page: Page, source: IntentSource, ...intents: Intent[]) =>
  record(page, () => emit(page, source, ...intents));

/** Say each sentence to the fake recogniser, one after another, and record what they cause. Needs
    `onFreshPage(..., { speech: true })`. The recorder only counts delays that the shell asks for
    during its own calls, so an action delayed by a spoken intent (World opening a card) is not
    waited for: use this only for intents that act at once. */
export const recordSpeech = (page: Page, ...sentences: string[]) => record(page, async () => {
  for (const sentence of sentences) {
    await say(page, sentence);
    await settle(page);
  }
});

/** Let World finish opening a card, and record everything that this causes. */
export const recordOpening = (page: Page, title: string) => record(page, () => finishOpening(page, title));

/** Send an intent, replace or remove World, and send any other intents, before anything else on
    the page can run. */
export async function recordReplacingWorld(
  page: Page, source: IntentSource, intent: Intent, by: "world-2" | null, ...then: Intent[]
): Promise<Recording> {
  const recorded = await record(page, async () => {
    await page.evaluate(([first, world, others, from]) => {
      const { emit: send, replaceWorld } = (window as HarnessWindow).__harness;
      send(first, from);
      replaceWorld(world);
      for (const other of others) send(other, from);
    }, [intent, by, then, source] as const);
    await settle(page);
  });

  // World really changed, so calls on the first one mean that the shell still used that one
  const next = await recordIntents(page, "ui", { kind: "next" });
  expect(next.actions.map(({ target, method }) => [target, method])).toEqual(by ? [[by, "next"]] : []);
  return recorded;
}

export type Target = "BODY" | "INPUT" | "TEXTAREA" | "SELECT" | "BUTTON";
export type Modifier = "Meta" | "Control" | "Alt" | "Shift";
/** `key` is Playwright's name for what is pressed: the key itself, or its place, such as "KeyD". */
export type Press = {
  key: string;
  modifier: Modifier | null;
  target: Target;
  /** Keep the key down until it repeats, and record the repeat instead of the first press. */
  held?: true;
};

/** Press one key and record what the page does with it. */
export async function recordKey(page: Page, press: Press): Promise<KeyPress> {
  const { key, modifier, target, held: keepDown = false } = press;
  await focusOn(page, target);
  if (modifier) await page.keyboard.down(modifier);
  const { repeat, ...recorded } = await pressOnce(page, key, keepDown);
  if (modifier) await page.keyboard.up(modifier);

  // the key really arrived where it should, so an empty result means that it did nothing
  const held = (name: Modifier) => modifier === name || key === name;
  expect(recorded).toMatchObject({
    target, meta: held("Meta"), ctrl: held("Control"), alt: held("Alt"), shift: held("Shift"),
    ...(modifier === "Shift" ? {} : { key }),   // Shift may change which key arrives
  });

  // and this page can still see a key that does something, as well as one that does nothing
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  const works = await pressOnce(page, "h");
  expect([works.target, works.emitted.length, works.defaultPrevented]).toEqual(["BODY", 1, true]);
  const ignored = await pressOnce(page, "j");
  expect([ignored.target, ignored.emitted.length, ignored.defaultPrevented]).toEqual(["BODY", 0, false]);
  return keepDown ? { ...recorded, repeat } : recorded;
}

/** Press a key once, or keep it down until it repeats once. Returns the last thing that arrived. */
async function pressOnce(page: Page, key: string, keepDown = false): Promise<Required<KeyPress>> {
  if (/^(key)?[cm]$/i.test(key)) throw new Error("C and M would start the camera or speech recognition");
  await page.evaluate(() => (window as HarnessWindow).__harness.startKeys());
  await page.keyboard.down(key);
  await settle(page);
  if (keepDown) {
    await page.keyboard.down(key);
    await settle(page);
  }
  const presses = await page.evaluate(() => (window as HarnessWindow).__harness.finishKeys());
  await page.keyboard.up(key);
  expect(presses.map(({ repeat }) => repeat), "exactly one key must arrive, or also one repeat")
    .toEqual(keepDown ? [false, true] : [false]);
  return presses[presses.length - 1];
}

/** The page has no TEXTAREA, so the test adds one. Its own buttons would start the camera or
    speech recognition, so the test adds a button too. */
async function focusOn(page: Page, target: Target) {
  if (target === "INPUT") await page.locator("#ncmd-input").focus();
  if (target === "SELECT") await page.locator("#ntop select").focus();
  if (target === "TEXTAREA" || target === "BUTTON") {
    await page.evaluate((tag) => document.body.appendChild(document.createElement(tag)).focus(), target.toLowerCase());
  }
}
