/* Phase C: the HYPERSCANNING pages open by name, from the voice and from the command box, as the
   catalogue lists them (CardData.pages). A page opened this way does not take the keyboard focus,
   saying it again leaves it open, and the model's own sentences do not close it. Outside Assistant,
   or on another card's dashboard, a page name does nothing. A gesture's pinch on a cell sends the
   same intent; it needs a camera, so it is checked by hand (manual_acceptance.md). */
import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { nexusState, openHome, pressStart } from "./support/app";
import { listening, prepareBrowser, say, settle } from "./support/browser";
import { MockChat } from "./support/mockChat";
import { MockSpeaker } from "./support/mockSpeaker";
import { blockExternal } from "./support/network";

const DETAILS = readFileSync(new URL("./fixtures/hyperscan_details.json", import.meta.url), "utf8");

const detail = (page: Page) => page.locator('#dash [data-el="detail"]');
const replay = (page: Page) => page.locator('#dash [data-el="rot"]');
const mode = (page: Page) => page.locator("body");

async function typeCommand(page: Page, text: string) {
  const box = page.locator("#ncmd-input");
  await box.fill(text);
  await box.press("Enter");
  await box.press("Escape");
  await settle(page);
}

/** A guest, after START, listening, with HYPERSCANNING open and running. */
async function openHyperscan(page: Page, context: BrowserContext) {
  const network = await blockExternal(context);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/data/hyperscan_details.json", (route) => route.fulfill({ status: 200, body: DETAILS, contentType: "application/json" }));
  const chat = await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await prepareBrowser(page, { speech: true });
  await openHome(page);
  await speaker.delivered();
  await pressStart(page);
  await page.keyboard.press("g");
  await expect.poll(() => listening(page), { intervals: [20] }).toBe(1);
  await say(page, "打開超掃描");
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  await expect(page.locator('#dash [data-el="loading"]')).toHaveClass("loading off");
  await expect(replay(page)).toHaveText("ROTATING");
  return { network, errors, chat };
}

async function expectOpen(page: Page, id: string) {
  await expect(detail(page)).toBeVisible();
  await expect(detail(page)).toHaveAttribute("data-page", id);
  await expect(page.locator("#dash [data-cell].d-open")).toHaveCount(1);
  await expect(page.locator(`#dash [data-cell="${id}"]`)).toHaveClass(/(^| )d-open( |$)/);
}
const focusIsOutsideTheDashboard = (page: Page) =>
  page.evaluate(() => !document.querySelector("#dash")?.contains(document.activeElement));
const newestLog = async (page: Page) => (await nexusState(page)).log.slice(-3).map(({ k, v }) => `${k} · ${v}`);

test("a page opens by its name, in Chinese and in English, and stops the replay without taking the focus", async ({ page, context }) => {
  const { network, errors } = await openHyperscan(page, context);
  const said: [string, string][] = [
    ["時間軸", "timeline"], ["打開第三步", "fuzzify"], ["open panel two", "eeg"], ["show the event log", "events"],
    ["請打開準確率", "accuracy"], ["打開 step 6", "verdict"], ["這個視窗", "view"],
  ];
  for (const [sentence, id] of said) {
    await say(page, sentence);
    await expectOpen(page, id);
    await expect(replay(page)).toHaveText("PAUSED");
    expect(await focusIsOutsideTheDashboard(page), sentence).toBe(true);
    expect(await newestLog(page)).toContain(`DASH · DETAIL ${id.toUpperCase()}`);
  }
  // 返回 closes the page, and the replay goes on as before
  await say(page, "返回");
  await expect(detail(page)).toBeHidden();
  await expect(replay(page)).toHaveText("ROTATING");
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  expect(errors).toEqual([]);
  expect(network.unexpected).toEqual([]);
});

test("saying the open page again leaves it open, and the model's echo of it does not close it", async ({ page, context }) => {
  const { chat } = await openHyperscan(page, context);
  await say(page, "打開腦波編碼器");
  await expectOpen(page, "eeg");
  await say(page, "腦波編碼器");
  await settle(page);
  await expectOpen(page, "eeg");
  // the model may confirm in its own words: "Opening the EEG encoder." names the card, which is already shown
  chat.say("Opening the EEG encoder.");
  await expect.poll(async () => (await nexusState(page)).lastModelLine).toBe("Opening the EEG encoder.");
  await settle(page);
  await expectOpen(page, "eeg");
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  await expect(replay(page)).toHaveText("PAUSED");
  // the command box takes the same names
  await typeCommand(page, "open the timeline");
  await expectOpen(page, "timeline");
  await typeCommand(page, "escape");
  await expect(detail(page)).toBeHidden();
  await expect(replay(page)).toHaveText("ROTATING");
});

test("outside Assistant, or on another card, a page name does nothing", async ({ page, context }) => {
  const { errors } = await openHyperscan(page, context);
  await say(page, "返回");
  await expect(mode(page)).toHaveAttribute("data-mode", "world");
  const before = await nexusState(page);
  await say(page, "時間軸");
  await settle(page);
  // World does not open its focused card
  await page.waitForTimeout(800);
  const after = await nexusState(page);
  expect([after.mode, after.openedCard]).toEqual([before.mode, before.openedCard]);

  await say(page, "打開專案");
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  await expect.poll(async () => (await nexusState(page)).openedCard).toBe("PROJECTS");
  await say(page, "時間軸");
  await expect.poll(() => newestLog(page)).toContain("DASH · NO PAGE TIMELINE HERE");
  await expect(mode(page)).toHaveAttribute("data-mode", "assistant");
  expect(errors).toEqual([]);
});
