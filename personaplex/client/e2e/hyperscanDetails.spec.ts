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
  // the help says how the pages work
  const row = page.locator("tr", { has: page.locator("th", { hasText: "HYPERSCANNING 詳細頁" }) });
  await expect(row).toBeVisible();
  await expect(row.locator("td")).toContainText("Esc 或「返回」先關閉詳細頁，再按一次才回 World");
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

/* ---- Story H5: the three pages that the replayed trace fills ---- */

type Trace = {
  n: number; classes: string[]; labels: number[]; alpha: number[]; events: { w: number; kind: string }[];
  pred: { img: number[]; eeg: number[]; fused: number[] }; H: { img: number[]; eeg: number[] }; ibs: number[][];
};
const loadTrace = (page: Page): Promise<Trace> => page.evaluate(() => fetch("/data/hyperscan.json").then((r) => r.json()));
const shownWindow = (page: Page) => page.locator('#dash [data-el="win"]').textContent().then((text) => Number(text) - 1);
const blockText = (page: Page, name: string) => page.locator("#dash .d-block", { hasText: name }).innerText();
const pad3 = (w: number) => String(w + 1).padStart(3, "0");
const HTML_PAGE: Answer = { status: 200, body: "<!doctype html><html><body>the start page</body></html>", contentType: "text/html" };
const CUT_SHORT: Answer = { status: 200, body: FIXTURE.slice(0, 2000), contentType: "application/json" };
/** Right on the outside, which is all that is checked at first: every section has its source and nothing else. */
const HOLLOW: Answer = {
  status: 200, contentType: "application/json",
  body: JSON.stringify({ ...JSON.parse(FIXTURE), sections: Object.fromEntries(Object.entries(JSON.parse(FIXTURE).sections as Record<string, { source: unknown }>).map(([name, { source }]) => [name, { source }])) }),
};

test("THIS WINDOW shows the values of the window on screen, and follows the replay when the user starts it again", async ({ page, context }) => {
  await openHyperscan(page, context, ABSENT);       // this page needs none of the packed results
  const trace = await loadTrace(page);
  await page.keyboard.press("p");
  await settle(page);
  const w = await shownWindow(page);
  await cell(page, "view").click();
  await expectOpen(page, "view", "DYADIC SESSION · THIS WINDOW");
  await expect(page.locator("#dash .d-block")).toHaveCount(5);
  await expect(page.locator('#dash .d-src[data-kind="synth"] b').first()).toHaveText(`SYNTH · REPLAYED TRACE · WINDOW ${w + 1} OF 240 · FUSION MATH REAL`);
  expect(await blockText(page, "RULES → α")).toContain(trace.alpha[w].toFixed(4));
  expect(await blockText(page, "VERDICT")).toContain(trace.classes[trace.labels[w]].toUpperCase());
  expect(await blockText(page, "ENTROPY → MEMBERSHIP")).toContain(trace.H.img[w].toFixed(4));
  expect(await blockText(page, "INTER-BRAIN r")).toContain(Math.abs(trace.ibs[w][0]).toFixed(4));
  await expect(page.locator("#dash .d-wait")).toHaveCount(0);

  // the user starts the replay under the page: the page shows each window as it comes
  await page.keyboard.press("p");
  await expect(replay(page)).toHaveText("ROTATING");
  await expect(page.locator('#dash .d-src[data-kind="synth"] b').first()).not.toHaveText(`SYNTH · REPLAYED TRACE · WINDOW ${w + 1} OF 240 · FUSION MATH REAL`);
  await page.keyboard.press("p");
  await settle(page);
  const later = await shownWindow(page);
  await expect(page.locator('#dash .d-src[data-kind="synth"] b').first()).toHaveText(`SYNTH · REPLAYED TRACE · WINDOW ${later + 1} OF 240 · FUSION MATH REAL`);
  expect(await blockText(page, "RULES → α")).toContain(trace.alpha[later].toFixed(4));
});

test("EVENT LOG lists every event, and picking one closes the page and goes to its window", async ({ page, context }) => {
  await openHyperscan(page, context, ABSENT);
  const trace = await loadTrace(page);
  await page.keyboard.press("p");
  await cell(page, "events").click();
  await expectOpen(page, "events", "IV · EVENT LOG");
  const rows = page.locator("#dash .d-events button");
  await expect(rows).toHaveCount(trace.events.length);
  expect(trace.events.length).toBeGreaterThan(7);
  expect(await rows.evaluateAll((all) => all.map((row) => Number((row as HTMLElement).dataset.jump)))).toEqual(trace.events.map((event) => event.w));

  // paused before the page opened: it goes to the window and stays there
  const third = trace.events[2];
  await rows.nth(2).click();
  await expectClosed(page);
  await expect(page.locator('#dash [data-el="win"]')).toHaveText(pad3(third.w));
  await expect(replay(page)).toHaveText("PAUSED");

  // with the keyboard, and a replay that was running: it goes there and runs on
  await page.keyboard.press("p");
  await cell(page, "events").click();
  const index = trace.events.findIndex((event) => event.w > 60 && event.w < 160);
  const middle = trace.events[index];
  await rows.nth(index).focus();
  await page.keyboard.press("Enter");
  await expectClosed(page);
  await expect(replay(page)).toHaveText("ROTATING");
  await page.keyboard.press("p");
  await settle(page);
  const now = await shownWindow(page);
  expect(now).toBeGreaterThanOrEqual(middle.w);
  expect(now).toBeLessThan(middle.w + 40);
});

test("the timeline on the dashboard only opens its page; a point on the page's curve goes to that window", async ({ page, context }) => {
  await openHyperscan(page, context);
  await page.keyboard.press("p");
  await settle(page);
  const before = await shownWindow(page);
  // a click far along the small timeline does not move the replay
  await cell(page, "timeline").click({ position: { x: 900, y: 40 } });
  await expectOpen(page, "timeline", "α · FUSION WEIGHT OVER TIME");
  expect(await shownWindow(page)).toBe(before);
  await expect(page.locator("#dash .d-timeline rect.hit")).toHaveCount(240);

  await page.locator('#dash .d-timeline rect.hit[data-jump="150"]').click();
  await expectClosed(page);
  await expect(page.locator('#dash [data-el="win"]')).toHaveText("151");
  await expect(replay(page)).toHaveText("PAUSED");

  // the page marks the window that is on screen
  await cell(page, "timeline").click();
  const x = ((150.5 / 240) * 1500).toFixed(1);
  await expect(page.locator("#dash .d-timeline line.head")).toHaveAttribute("x1", x);
});

test("the timeline page keeps the replay and the real results apart, each with its source", async ({ page, context }) => {
  await openHyperscan(page, context);
  await cell(page, "timeline").click();
  await expect(page.locator("#dash .d-src b")).toHaveText([
    "SYNTH · REPLAYED TRACE · 240 WINDOWS · FUSION MATH REAL",
    "REAL · MULTIMODAL_FUZZY_FUSION/FULL · N 30 · SAMPLE-LEVEL SPLIT",
  ]);
  // the invented results, which no real run has
  expect(await blockText(page, "α OVER THE REAL VALIDATION SAMPLES")).toContain("0.550");
  await expect(page.locator("#dash .d-wait")).toHaveCount(0);
});

for (const [name, answer, message] of [
  ["absent", ABSENT, "DETAIL DATA MISSING · run node tools/pack_hyperscan_details.mjs"],
  ["the start page of a server that answers every path", HTML_PAGE, "DETAIL DATA MISSING · run node tools/pack_hyperscan_details.mjs"],
  ["cut short", CUT_SHORT, "DETAIL DATA UNREADABLE · run node tools/pack_hyperscan_details.mjs again"],
  ["right on the outside only", HOLLOW, "DETAIL DATA UNREADABLE · run node tools/pack_hyperscan_details.mjs again"],
] as const) {
  test(`when the packed results are ${name}, the page says so and still shows the replay`, async ({ page, context }) => {
    const { errors, requests } = await openHyperscan(page, context, answer);
    await cell(page, "timeline").click();
    await expectOpen(page, "timeline", "α · FUSION WEIGHT OVER TIME");
    await expect(page.locator("#dash .d-wait")).toHaveText(message);
    await expect(page.locator("#dash .d-timeline rect.hit")).toHaveCount(240);
    await expect(page.locator('#dash .d-src[data-kind="real"]')).toHaveCount(0);
    await expect(page.locator("#dash .d-src b")).toHaveText(["SYNTH · REPLAYED TRACE · 240 WINDOWS · FUSION MATH REAL"]);
    // the file is not asked for again, and the replay goes on once the page closes
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await expectClosed(page);
    await expect(replay(page)).toHaveText("ROTATING");
    expect(requests.length).toBe(1);
    expect(errors).toEqual([]);
  });
}

/* ---- Story H3: the nine pages of the fusion gate ---- */

/** A block of each page and a value in it that only the invented results have. */
const FUSION_PAGES: [id: string, block: string, value: string, charts: number][] = [
  ["phases", "HOW WELL THE FUSED MODEL NAMES EACH STATE", "70.0 % 75.0 % 72.0 % 12", 0],
  ["accuracy", "ACCURACY ON THE SAME SAMPLES", "FIXED α 0.5 83.3 % 76.0 % 77.0 % 78.0 %", 0],
  ["calibrate", "LEARNED TEMPERATURES", "1.2500 τ GAZE 0.7500 τ EEG", 0],
  ["entropy", "MEAN ± STD OF H · BY STATE", "SINGLE 12 0.110 ± 0.210 0.120 ± 0.220", 1],
  ["fuzzify", "CENTRE AND WIDTH", "EEG 0.0000 0.3300 0.9000 0.3200", 1],
  ["rules", "MEAN FIRING · BY STATE", "SINGLE 0.2699 0.1231 0.5611 0.0459", 0],
  ["defuzzify", "WHAT EACH RULE VOTES FOR", "R3 · BOTH RELIABLE +0.2500 0.5600", 2],
  ["verdict", "WHAT THE FUSION DID WITH EACH SAMPLE", "ONLY GAZE RIGHT → FUSED RIGHT 6 · 20.0 %", 0],
  ["fusion", "WHEN ONE INPUT IS DISTURBED", "EEG NOISE σ 0.5 87.50 % 75.00 % −12.50 pp", 1],
];
const oneLine = (text: string) => text.replace(/\s+/g, " ");

test("each page of the fusion gate shows the packed results, and says of every block where it comes from", async ({ page, context }) => {
  const { errors } = await openHyperscan(page, context);
  for (const [id, block, value, charts] of FUSION_PAGES) {
    await cell(page, id).click();
    await expect(detail(page)).toHaveAttribute("data-page", id);
    expect(oneLine(await blockText(page, block)), id).toContain(value);
    await expect(page.locator("#dash .d-wait"), id).toHaveCount(0);
    await expect(page.locator("#dash .d-body svg.d-chart"), id).toHaveCount(charts);
    // every block has a source, and a real one names the run and its samples
    const blocks = await page.locator("#dash .d-block").count();
    await expect(page.locator("#dash .d-block > .d-src"), id).toHaveCount(blocks);
    for (const label of await page.locator('#dash .d-src[data-kind="real"] b').allTextContents()) {
      expect(label, id).toMatch(/^REAL · MULTIMODAL_FUZZY_FUSION\/FULL · N (30|8) · SAMPLE-LEVEL SPLIT$/);
    }
    for (const label of await page.locator('#dash .d-src[data-kind="synth"] b').allTextContents()) {
      expect(label, id).toBe("SYNTH · REPLAYED TRACE · 240 WINDOWS · FUSION MATH REAL");
    }
    await page.keyboard.press("Escape");
    await expectClosed(page);
  }
  expect(errors).toEqual([]);
});

test("the scatter of ΔH against α has one dot for each sample, and the disturbances say that they are a subset", async ({ page, context }) => {
  await openHyperscan(page, context);
  await cell(page, "defuzzify").click();
  await expect(page.locator("#dash .d-chart .dots circle")).toHaveCount(30);
  expect(oneLine(await blockText(page, "ΔH AGAINST α"))).toContain("+0.750 PEARSON r");
  await page.keyboard.press("Escape");
  await cell(page, "fusion").click();
  expect(oneLine(await blockText(page, "WHEN ONE INPUT IS DISTURBED"))).toContain("Measured on a subset of 8 samples");
  await expect(page.locator("#dash .d-block", { hasText: "WHEN ONE INPUT IS DISTURBED" }).locator(".d-src b")).toHaveText("REAL · MULTIMODAL_FUZZY_FUSION/FULL · N 8 · SAMPLE-LEVEL SPLIT");
});

test("without the packed results each of the nine pages says so once, and shows no real number", async ({ page, context }) => {
  const { errors } = await openHyperscan(page, context, ABSENT);
  for (const [id] of FUSION_PAGES) {
    await cell(page, id).click();
    await expect(detail(page)).toHaveAttribute("data-page", id);
    await expect(page.locator("#dash .d-wait"), id).toHaveText("DETAIL DATA MISSING · run node tools/pack_hyperscan_details.mjs");
    await expect(page.locator('#dash .d-src[data-kind="real"]'), id).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
  expect(errors).toEqual([]);
});

/* ---- Story H4: the two encoders ---- */

const lastCell = (page: Page) => page.locator("#dash .d-heat rect").last().locator("title");
const pick = (page: Page, what: string) => page.locator(`#dash .d-picks button[data-pick="${what}"]`);

test("GAZE ENCODER says that it is another evaluation, and shows it with its own sources", async ({ page, context }) => {
  const { errors } = await openHyperscan(page, context);
  await cell(page, "gaze").click();
  await expectOpen(page, "gaze", "I · GAZE ENCODER");
  const models = oneLine(await blockText(page, "9 WAYS TO JOIN THE TWO GAZE MAPS"));
  expect(models).toContain("Evaluated on 12 samples from 2 pairs.");
  expect(models).toContain("This is not the GAZE ONLY figure of the fusion run, which was measured on other samples.");
  expect(models).toContain("EARLY (CONCAT) 75.0 % 72.0 % 73.0 % 72.5 %");
  await expect(page.locator("#dash .d-table td.best")).toHaveText("EARLY (CONCAT)");
  expect(oneLine(await blockText(page, "ACCURACY · BY PAIR"))).toContain("PAIR 91 85.7 % · 6 / 7 PAIR 92 60.0 % · 3 / 5");
  await expect(page.locator("#dash .d-chart .dots circle")).toHaveCount(12);
  await expect(page.locator("#dash .d-src b")).toHaveText([
    ...Array.from({ length: 5 }, () => "REAL · GAZE_EARLYFUSION/CONCAT · N 12 · 2 PAIRS"), "REAL · ENTROPY_ANALYSIS · N 90",
  ]);
  expect(errors).toEqual([]);
});

test("EEG ENCODER draws the synchrony matrix that is picked, with the mouse or the keys, and keeps the pick", async ({ page, context }) => {
  const { errors } = await openHyperscan(page, context);
  await cell(page, "eeg").click();
  await expectOpen(page, "eeg", "II · EEG ENCODER");
  await expect(page.locator("#dash .d-heat rect")).toHaveCount(9);
  await expect(lastCell(page)).toHaveText("A Cz · B Cz · 0.107000");
  await expect(page.locator('#dash .d-picks button[aria-pressed="true"]')).toHaveText(["SINGLE", "ALPHA", "PLV"]);

  await pick(page, "ibsMeasure:Phase_Diff").click();
  await pick(page, "ibsBand:gamma").click();
  await pick(page, "ibsClass:2").click();
  await expect(lastCell(page)).toHaveText("A Cz · B Cz · 0.212500");
  await expect(page.locator('#dash .d-picks button[aria-pressed="true"]')).toHaveText(["COOPERATION", "GAMMA", "PHASE DIFF"]);
  expect(oneLine(await blockText(page, "PHASE DIFF · MEAN OVER ALL PAIRS OF CHANNELS"))).toContain("BROADBAND 0.142500 0.152500 0.162500");
  await expectOpen(page, "eeg", "II · EEG ENCODER");

  // with the keyboard: Enter on a pick belongs to the page, and the shell is not told
  const before = (await nexusState(page)).lastCommand;
  await pick(page, "ibsMeasure:Coherence").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#dash .d-uniform")).toHaveText("EVERY PAIR OF CHANNELS HAS THE SAME VALUE, 0.131500 · THERE IS NO PATTERN TO DRAW");
  await expect(page.locator("#dash .d-heat")).toHaveCount(0);
  expect((await nexusState(page)).lastCommand).toEqual(before);

  // the pick is still there after the page was closed, and after another page
  await page.keyboard.press("Escape");
  await cell(page, "gaze").click();
  await page.keyboard.press("ArrowRight");
  await expectOpen(page, "eeg", "II · EEG ENCODER");
  await expect(page.locator('#dash .d-picks button[aria-pressed="true"]')).toHaveText(["COOPERATION", "GAMMA", "COHERENCE"]);

  await expect(page.locator("#dash .d-src b")).toHaveText([
    "REAL · DUALEEG/OLD_EEG · N 31 · SAMPLE-LEVEL SPLIT", "REAL · DUALEEG/OLD_EEG · N 31 · SAMPLE-LEVEL SPLIT", "REAL · DUALEEG/OLD_EEG · N 31 · SAMPLE-LEVEL SPLIT",
    "REAL · DUALEEG/OLD_EEG · N ≤ 5 · SAMPLE-LEVEL SPLIT", "REAL · ENTROPY_ANALYSIS · N 6",
    // phase C: the pseudo-dyad checks
    "REAL · DUALEEG/OLD_EEG · N 31 · SAMPLE-LEVEL SPLIT", "REAL · DUALEEG/OLD_EEG · N 31 · 2 PAIRS · SAMPLE-LEVEL SPLIT",
    "REAL · DUALEEG/SPLIT_PAIR · N 40 FROM THE ACCURACIES · PAIR-LEVEL SPLIT", "REAL · DUALEEG/OLD_EEG · N 31 · 2 PAIRS · SAMPLE-LEVEL SPLIT",
    "REAL · PSEUDO_DYAD_BOOTSTRAP · N 12 · SAMPLE-LEVEL SPLIT",
  ]);
  expect(errors).toEqual([]);
});

test("EEG ENCODER ends with the pseudo-dyad checks, under a heading across the page, and each block can be read", async ({ page, context }) => {
  const { errors } = await openHyperscan(page, context);
  await cell(page, "eeg").click();
  await expectOpen(page, "eeg", "II · EEG ENCODER");
  const part = page.locator("#dash .d-part");
  await expect(part).toHaveText("IS IT THE INTERACTION, OR WHO THE PLAYERS ARE? · PSEUDO-DYAD CHECKS");
  await part.scrollIntoViewIfNeeded();
  await expect(part).toBeInViewport();
  // the heading spans the page, as wide as the grid of blocks
  const [heading, grid] = await Promise.all([part.boundingBox(), page.locator("#dash .d-grid").boundingBox()]);
  expect(Math.abs(heading!.width - grid!.width)).toBeLessThan(2);
  await expect(page.locator("#dash .d-block")).toHaveCount(10);
  for (const title of ["REAL PARTNER AGAINST A PSEUDO PARTNER · THE MODEL OF THIS PAGE", "WHICH PAIR IS IT? · WHAT THE MODEL'S FEATURES HOLD",
    "THE SAME CHECK WITH WHOLE PAIRS HELD OUT · ANOTHER MODEL", "EACH SYNCHRONY MEASURE LEFT OUT · IBS HEAD AND PAIR IDENTITY",
    "RAW SYNCHRONY · REAL PAIRS AGAINST PSEUDO PAIRS · BEFORE ANY MODEL"]) {
    const block = page.locator("#dash .d-block", { has: page.locator("h3", { hasText: title }) });
    await block.scrollIntoViewIfNeeded();
    await expect(block, title).toBeInViewport();
    // nothing is cut off at the side: a table may scroll, the block may not
    expect(await block.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), title).toBe(true);
  }
  await expect(page.locator("#dash .d-block", { hasText: "RAW SYNCHRONY" }).locator("tbody").first().locator("tr")).toHaveCount(42);
  expect(errors).toEqual([]);
});

test("without the packed results the two encoder pages say so", async ({ page, context }) => {
  await openHyperscan(page, context, ABSENT);
  for (const id of ["gaze", "eeg"]) {
    await cell(page, id).click();
    await expect(page.locator("#dash .d-block")).toHaveCount(1);
    await expect(page.locator("#dash .d-wait")).toHaveText("DETAIL DATA MISSING · run node tools/pack_hyperscan_details.mjs");
    await page.keyboard.press("Escape");
  }
});
