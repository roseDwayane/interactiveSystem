/* The detail pages of the HYPERSCANNING dashboard, on the real page. The packed results are never
   the real ones here: every test answers the request for them itself, with the invented file that
   tests/packHyperscanDetails.test.mjs packs, with nothing, or with something broken. */
import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { nexusState, openHome, pressStart } from "./support/app";
import { prepareBrowser, settle } from "./support/browser";
import { MockChat } from "./support/mockChat";
import { MockSpeaker } from "./support/mockSpeaker";
import { blockExternal } from "./support/network";

const FIXTURE = readFileSync(new URL("./fixtures/hyperscan_details.json", import.meta.url), "utf8");
const CELLS: [string, string][] = [
  ["phases", "INTERACTION PHASES"], ["accuracy", "ACCURACY · GAZE, EEG AND FUSED"],
  ["calibrate", "STEP 1 · CALIBRATE"], ["entropy", "STEP 2 · ENTROPY"], ["fuzzify", "STEP 3 · FUZZIFY"],
  ["rules", "STEP 4 · RULES"], ["defuzzify", "STEP 5 · DEFUZZIFY"], ["verdict", "STEP 6 · VERDICT"],
  ["gaze", "I · GAZE ENCODER"], ["eeg", "II · EEG ENCODER"], ["view", "DYADIC SESSION · THIS WINDOW"],
  ["fusion", "III · FUZZY FUSION"], ["events", "IV · EVENT LOG"], ["timeline", "α · FUSION WEIGHT OVER TIME"],
];

type Answer = { status: number; body: string; contentType?: string };
const PACKED: Answer = { status: 200, body: FIXTURE, contentType: "application/json" };
const ABSENT: Answer = { status: 404, body: "not found", contentType: "text/plain" };

const cell = (page: Page, id: string) => page.locator(`#dash [data-cell="${id}"]`);
const detail = (page: Page) => page.locator('#dash [data-el="detail"]');
const title = (page: Page) => page.locator('#dash [data-el="dTitle"]');
const replay = (page: Page) => page.locator('#dash [data-el="rot"]');
const mode = (page: Page) => page.locator("body");

async function typeCommand(page: Page, text: string) {
  const box = page.locator("#ncmd-input");
  await box.fill(text);
  await box.press("Enter");
  await box.press("Escape");
  await settle(page);
}

/** A guest, after START, with HYPERSCANNING open and running. Before START the home page's card lies
    over the middle of every dashboard and takes the mouse. `requests` counts how often the results
    were asked for. */
async function openHyperscan(page: Page, context: BrowserContext, answer: Answer | "fails" = PACKED) {
  const network = await blockExternal(context);
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/data/hyperscan_details.json", async (route) => {
    requests.push(route.request().url());
    if (answer === "fails") await route.abort("connectionreset");
    else await route.fulfill({ status: answer.status, body: answer.body, contentType: answer.contentType });
  });
  await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await prepareBrowser(page);
  await openHome(page);
  await speaker.delivered();
  await pressStart(page);
  await page.keyboard.press("g");
  await typeCommand(page, "open hyperscanning");
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  await expect(page.locator('#dash [data-el="loading"]')).toHaveClass("loading off");
  await expect(replay(page)).toHaveText("ROTATING");
  return { network, errors, requests };
}

async function expectOpen(page: Page, id: string, name: string) {
  await expect(detail(page)).toBeVisible();
  await expect(title(page)).toHaveText(name);
  await expect(detail(page)).toHaveAttribute("data-page", id);
  await expect(cell(page, id)).toHaveClass(/(^| )d-open( |$)/);
  await expect(page.locator("#dash [data-cell].d-open")).toHaveCount(1);
}
async function expectClosed(page: Page) {
  await expect(detail(page)).toBeHidden();
  await expect(page.locator("#dash [data-cell].d-open")).toHaveCount(0);
}
/** The newest entries of the log. Something else may be logged a moment later, so a test looks for its entry among them. */
const newestLog = async (page: Page) => (await nexusState(page)).log.slice(-3).map(({ k, v }) => `${k} · ${v}`);

test("each of the fourteen cells opens its own page and stops the replay; ✕, a click outside and Esc close it and the replay goes on", async ({ page, context }) => {
  const { network, errors } = await openHyperscan(page, context);
  await expect(page.locator("#dash [data-cell]")).toHaveCount(14);
  expect(await page.locator("#dash [data-cell]").evaluateAll((cells) => cells.map((one) => (one as HTMLElement).dataset.cell))).toEqual(CELLS.map(([id]) => id));
  await expectClosed(page);

  const closings = [
    () => page.locator("#dash .d-close").click(),
    () => page.locator("#dash .d-back").click({ position: { x: 6, y: 6 } }),
    () => page.keyboard.press("Escape"),
  ];
  for (const [i, [id, name]] of CELLS.entries()) {
    await cell(page, id).click();
    await expectOpen(page, id, name);
    await expect(page.locator('#dash [data-el="dIndex"]')).toHaveText(`${String(i + 1).padStart(2, "0")} / 14`);
    await expect(page.locator("#dash .d-about")).not.toBeEmpty();
    await expect(replay(page)).toHaveText("PAUSED");
    await expect(mode(page)).toHaveAttribute("data-mode", "assistant");

    await closings[i % closings.length]();
    await expectClosed(page);
    await expect(replay(page)).toHaveText("ROTATING");
    await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  }
  expect(errors).toEqual([]);
  expect(network.unexpected).toEqual([]);
});

test("a replay that the user paused stays paused, and one that the user starts again is not touched by closing", async ({ page, context }) => {
  await openHyperscan(page, context);
  // paused before the page opens: closing does not start it
  await page.keyboard.press("p");
  await expect(replay(page)).toHaveText("PAUSED");
  await cell(page, "gaze").click();
  await expectOpen(page, "gaze", "I · GAZE ENCODER");
  await page.keyboard.press("Escape");
  await expectClosed(page);
  await expect(replay(page)).toHaveText("PAUSED");
  await page.keyboard.press("p");
  await expect(replay(page)).toHaveText("ROTATING");

  // started again by the user while the page is open: it runs under the page and after it
  await cell(page, "view").click();
  await expect(replay(page)).toHaveText("PAUSED");
  await page.keyboard.press("p");
  await expect(replay(page)).toHaveText("ROTATING");
  expect((await nexusState(page)).lastCommand).toMatchObject({ text: "p → RESUME", ok: true });
  await page.keyboard.press("Escape");
  await expectClosed(page);
  await expect(replay(page)).toHaveText("ROTATING");

  // started and then paused again by the user while the page is open: closing leaves it paused
  await cell(page, "eeg").click();
  await page.keyboard.press("p");
  await page.keyboard.press("p");
  await expect(replay(page)).toHaveText("PAUSED");
  await page.locator("#dash .d-close").click();
  await expectClosed(page);
  await expect(replay(page)).toHaveText("PAUSED");
});

test("back closes the page first, and leaves for World only when none is open", async ({ page, context }) => {
  await openHyperscan(page, context);
  for (const key of ["Escape", "Backspace"]) {
    await cell(page, "rules").click();
    await expectOpen(page, "rules", "STEP 4 · RULES");
    await page.keyboard.press(key);
    await expectClosed(page);
    await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
    expect(await newestLog(page)).toContain("DASH · DETAIL CLOSED");
    expect((await nexusState(page)).lastCommand).toMatchObject({ text: `${key} → BACK`, source: "key", ok: true });
  }
  // a typed or spoken "back" is the same intent
  await cell(page, "rules").click();
  await typeCommand(page, "返回");
  await expectClosed(page);
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");

  await page.keyboard.press("Escape");
  await expect(mode(page)).toHaveAttribute("data-mode", "world");
  expect(await newestLog(page)).toContain("MODE · ASSISTANT → WORLD");
});

test("→ and ← go to the neighbouring cell's page while one is open, and to the events when none is", async ({ page, context }) => {
  await openHyperscan(page, context);
  await cell(page, "phases").click();
  await expectOpen(page, "phases", "INTERACTION PHASES");
  await page.keyboard.press("ArrowRight");
  await expectOpen(page, "accuracy", "ACCURACY · GAZE, EEG AND FUSED");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expectOpen(page, "timeline", "α · FUSION WEIGHT OVER TIME");
  await page.keyboard.press("ArrowRight");
  await expectOpen(page, "phases", "INTERACTION PHASES");
  await typeCommand(page, "next");
  await expectOpen(page, "accuracy", "ACCURACY · GAZE, EEG AND FUSED");
  // the replay stays stopped all the way, and starts again when the last page closes
  await expect(replay(page)).toHaveText("PAUSED");
  await page.keyboard.press("Escape");
  await expectClosed(page);
  await expect(replay(page)).toHaveText("ROTATING");

  // none open: the same keys step through the events of the replay, as before
  const events: { w: number }[] = await page.evaluate(() => fetch("/data/hyperscan.json").then((r) => r.json()).then((d) => d.events));
  await page.keyboard.press("p");
  await settle(page);
  const shown = () => page.locator('#dash [data-el="win"]').textContent().then(Number);
  const before = await shown();
  await page.keyboard.press("ArrowRight");
  const next = (events.find((e) => e.w > before - 1) ?? events[0]).w;
  await expect(page.locator('#dash [data-el="win"]')).toHaveText(String(next + 1).padStart(3, "0"));
  await page.keyboard.press("ArrowLeft");
  const earlier = events.filter((e) => e.w < next - 1);
  const prev = (earlier[earlier.length - 1] ?? events[events.length - 1]).w;
  await expect(page.locator('#dash [data-el="win"]')).toHaveText(String(prev + 1).padStart(3, "0"));
  await expectClosed(page);
});

test("stepping to another page leaves the focus in the command box", async ({ page, context }) => {
  await openHyperscan(page, context);
  await cell(page, "phases").click();
  await expect(page.locator("#dash .d-page")).toBeFocused();
  const box = page.locator("#ncmd-input");
  await box.focus();
  await box.fill("next");
  await box.press("Enter");
  await expectOpen(page, "accuracy", "ACCURACY · GAZE, EEG AND FUSED");
  await expect(box).toBeFocused();
  // so the next letters are typed, not taken as keys: "p" would start the replay, "a" step back
  await page.keyboard.type("pa");
  await expect(box).toHaveValue("pa");
  await expectOpen(page, "accuracy", "ACCURACY · GAZE, EEG AND FUSED");
  await expect(replay(page)).toHaveText("PAUSED");
});

test("a held key closes the page once: it neither leaves Assistant nor opens the page again", async ({ page, context }) => {
  await openHyperscan(page, context);
  for (const key of ["Escape", "Backspace"]) {
    await cell(page, "gaze").click();
    await expectOpen(page, "gaze", "I · GAZE ENCODER");
    await page.keyboard.down(key);
    for (let i = 0; i < 4; i++) await page.keyboard.down(key);      // the repeats of a key that stays down
    await settle(page);
    await expectClosed(page);
    await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
    await page.keyboard.up(key);
  }
  // Enter held on ✕
  await cell(page, "gaze").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.locator("#dash .d-close")).toBeFocused();
  await page.keyboard.down("Enter");
  for (let i = 0; i < 4; i++) await page.keyboard.down("Enter");
  await settle(page);
  await expectClosed(page);
  await page.keyboard.up("Enter");

  // released and pressed anew, Escape leaves as it always did
  await page.keyboard.press("Escape");
  await expect(mode(page)).toHaveAttribute("data-mode", "world");
  // and a held Escape with no page open still acts each time it repeats
  await typeCommand(page, "open hyperscanning");
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  await page.keyboard.down("Escape");
  await page.keyboard.down("Escape");
  await page.keyboard.up("Escape");
  await expect(mode(page)).toHaveAttribute("data-mode", "embodied");
});

test("a hidden dashboard opens nothing and takes no key", async ({ page, context }) => {
  const { requests } = await openHyperscan(page, context);
  // the cell keeps the focus when its page closes; leaving Assistant gives the focus up
  await cell(page, "rules").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(cell(page, "rules")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(mode(page)).toHaveAttribute("data-mode", "world");
  expect(await page.evaluate(() => document.activeElement?.closest("#dash") === null)).toBe(true);

  // Enter in World is the shell's: it opens the card in front, and no page
  await page.keyboard.press("Enter");
  expect((await nexusState(page)).lastCommand).toMatchObject({ source: "key", ok: true });
  expect((await nexusState(page)).lastCommand!.text).toMatch(/^Enter → /);
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  await expectClosed(page);
  await expect(replay(page)).toHaveText("ROTATING");
  expect(requests.length).toBe(1);
});

test("the cell that has the focus is outlined, and so is ✕", async ({ page, context }) => {
  await openHyperscan(page, context);
  const outline = (selector: string) => page.locator(selector).evaluate((element) => getComputedStyle(element).outlineColor);
  const idle = await outline('#dash [data-cell="eeg"]');
  await cell(page, "phases").focus();
  await page.keyboard.press("Tab");            // focus that came from the keyboard
  await expect(cell(page, "accuracy")).toBeFocused();
  await expect.poll(() => outline('#dash [data-cell="accuracy"]')).toBe("rgb(232, 225, 247)");
  expect(idle).not.toBe("rgb(232, 225, 247)");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.locator("#dash .d-close")).toBeFocused();
  expect(await page.locator("#dash .d-close").evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
});

test("Tab reaches the fourteen cells in the order of the page, and Enter or Space opens the one with the focus", async ({ page, context }) => {
  await openHyperscan(page, context);
  const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.cell ?? document.activeElement?.tagName ?? null);
  await cell(page, "phases").focus();
  const reached: (string | null)[] = [];
  for (let i = 0; i < CELLS.length; i++) { reached.push(await focused()); await page.keyboard.press("Tab"); }
  expect(reached).toEqual(CELLS.map(([id]) => id));

  // Enter belongs to the cell that has the focus: the shell is not told
  await cell(page, "fuzzify").focus();
  const before = (await nexusState(page)).lastCommand;
  await page.keyboard.press("Enter");
  await expectOpen(page, "fuzzify", "STEP 3 · FUZZIFY");
  expect((await nexusState(page)).lastCommand).toEqual(before);
  await expect(page.locator("#dash .d-page")).toBeFocused();

  // ✕ is the first stop inside the page; pressing it gives the focus back to the cell
  await page.keyboard.press("Tab");
  await expect(page.locator("#dash .d-close")).toBeFocused();
  await page.keyboard.press("Enter");
  await expectClosed(page);
  expect(await focused()).toBe("fuzzify");
  expect((await nexusState(page)).lastCommand).toEqual(before);

  await page.keyboard.press("Space");
  await expectOpen(page, "fuzzify", "STEP 3 · FUZZIFY");
  await page.keyboard.press("Escape");
  await expectClosed(page);
  expect(await focused()).toBe("fuzzify");
});

test("the results are asked for once, when the first page opens", async ({ page, context }) => {
  const { requests } = await openHyperscan(page, context);
  await settle(page);
  expect(requests).toEqual([]);
  await cell(page, "accuracy").click();
  await expect.poll(() => requests.length).toBe(1);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await cell(page, "eeg").click();
  await page.keyboard.press("Escape");
  await expectClosed(page);
  expect(requests.length).toBe(1);
});

for (const [name, answer] of [["are absent", ABSENT], ["cannot be fetched", "fails"]] as const) {
  test(`when the packed results ${name}, every page still opens and the replay is not disturbed`, async ({ page, context }) => {
  const { errors, requests } = await openHyperscan(page, context, answer);
  for (const [id, name] of [CELLS[1], CELLS[8], CELLS[10]]) {
    await cell(page, id).click();
    await expectOpen(page, id, name);
    await page.keyboard.press("Escape");
    await expectClosed(page);
    await expect(replay(page)).toHaveText("ROTATING");
  }
  expect(requests.length).toBe(1);
  const first = await page.locator('#dash [data-el="win"]').textContent();
  await expect(page.locator('#dash [data-el="win"]')).not.toHaveText(first!);
  expect(errors).toEqual([]);
});
}

test("nothing else on the page opens a detail, and a page is gone after leaving and returning", async ({ page, context }) => {
  await openHyperscan(page, context);
  // the ticker, the slogan and the title are not cells
  await page.locator("#dash .hs footer .ticker .track").dispatchEvent("click");
  await page.locator("#dash .hs footer .slogan").dispatchEvent("click");
  await page.locator('#dash [data-h="title"]').click();
  await expectClosed(page);
  await expect(replay(page)).toHaveText("ROTATING");

  // leaving Assistant with a page open, then coming back to the same dashboard
  await cell(page, "events").click();
  await expectOpen(page, "events", "IV · EVENT LOG");
  await page.keyboard.press("2");
  await expect(mode(page)).toHaveAttribute("data-mode", "world");
  await typeCommand(page, "open hyperscanning");
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  await expectClosed(page);
  await expect(replay(page)).toHaveText("ROTATING");

  // a page is open when a card of another kind replaces the dashboard, and when this one comes back
  await cell(page, "gaze").click();
  await typeCommand(page, "open weather");
  await expect(page.locator('#dash [data-h="title"]')).toHaveText("WEATHER");
  await expect(page.locator("#dash [data-cell]")).toHaveCount(0);
  await expect(detail(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(mode(page)).toHaveAttribute("data-mode", "world");
  await typeCommand(page, "open system");
  await expect(page.locator('#dash [data-h="title"]')).toHaveText("SYSTEM");
  await expect(page.locator("#dash [data-cell]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(mode(page)).toHaveAttribute("data-mode", "world");
  await typeCommand(page, "open hyperscanning");
  await expect(page.locator('#dash [data-el="loading"]')).toHaveClass("loading off");
  await expectClosed(page);
  await expect(page.locator("#dash [data-cell]")).toHaveCount(14);
});

test("a page stays open under the help window and while a command is typed", async ({ page, context }) => {
  const { errors } = await openHyperscan(page, context);
  await cell(page, "verdict").click();
  await expectOpen(page, "verdict", "STEP 6 · VERDICT");
  await page.keyboard.press("h");
  await settle(page);
  await expectOpen(page, "verdict", "STEP 6 · VERDICT");
  await page.keyboard.press("h");
  // Escape in the command box only leaves the box
  const box = page.locator("#ncmd-input");
  await box.focus();
  await box.press("Escape");
  await settle(page);
  await expectOpen(page, "verdict", "STEP 6 · VERDICT");
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  await page.keyboard.press("Escape");
  await expectClosed(page);
  expect(errors).toEqual([]);
});
