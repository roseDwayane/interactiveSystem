/* How moving between the three modes works today, on the real page. */
import { expect, test as base, type Page } from "@playwright/test";
import type { Mode } from "../src/nexus/types";
import { nexusState, openHome, pressStart } from "./support/app";
import { prepareBrowser, settle } from "./support/browser";
import { MockChat } from "./support/mockChat";
import { MockSpeaker } from "./support/mockSpeaker";
import { blockExternal } from "./support/network";

/* Sam is enrolled but never heard, so the identity stays unknown until a test changes it. */
const test = base.extend<{ chat: MockChat }>({
  chat: async ({ page, context }, use) => {
    const network = await blockExternal(context);
    const chat = await MockChat.install(page);
    const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
    await prepareBrowser(page);
    await openHome(page);
    await speaker.delivered();
    await use(chat);
    expect(network.unexpected).toEqual([]);
  },
});

const commandBox = (page: Page) => page.locator("#ncmd-input");
const focusedCard = (page: Page) => page.locator("#world .card.focused h2");
const gateLog = async (page: Page) => (await nexusState(page)).log.filter((entry) => entry.k === "GATE");

/** The shell sets data-mode after World and the dashboard have been switched, so wait for it first. */
async function expectMode(page: Page, mode: Mode, openedCard: string | null) {
  await expect(page.locator("body")).toHaveAttribute("data-mode", mode);
  expect(await nexusState(page)).toMatchObject({ mode, openedCard });
  await expect(page.locator("#ntop .crumbs .on")).toHaveText(mode.toUpperCase());
  await expect(page.locator("#world.active")).toHaveCount(mode === "world" ? 1 : 0);
  await expect(page.locator("#dash.active")).toHaveCount(mode === "assistant" ? 1 : 0);
}

/** After START, becoming a guest reconnects. The old `Disconnect` button is still on the page
    until then, so wait for the second connection before looking for the new one. */
async function startAsGuest(page: Page, chat: MockChat) {
  await pressStart(page);
  await page.keyboard.press("g");
  await expect.poll(() => chat.connections.length).toBe(2);
  await expect.poll(() => chat.connections[0].open).toBe(false);
  await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();
  await settle(page);
  expect((await nexusState(page)).identity).toMatchObject({ status: "guest", method: "manual" });
}

async function typeCommand(page: Page, text: string) {
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

async function expectSameConversation(page: Page, chat: MockChat) {
  expect(chat.connections).toHaveLength(2);
  expect(chat.connections[1].open).toBe(true);
  await expect(page.getByRole("button", { name: "Disconnect" })).toBeAttached();
}

test("the keyboard moves forward and back through the three modes", async ({ page, chat }) => {
  await startAsGuest(page, chat);
  await expectMode(page, "embodied", null);

  await page.keyboard.press("2");
  await expectMode(page, "world", null);
  await expect(focusedCard(page)).toHaveText("MARKETS");
  await page.keyboard.press("ArrowRight");
  await expect(focusedCard(page)).toHaveText("PROJECTS");
  await page.keyboard.press("ArrowLeft");
  await expect(focusedCard(page)).toHaveText("MARKETS");
  await page.keyboard.press("Enter");
  await expectMode(page, "assistant", "MARKETS");
  await expect(page.locator('#dash [data-h="title"]')).toHaveText("MARKETS");

  // going back keeps the name of the last opened card
  await page.keyboard.press("Escape");
  await expectMode(page, "world", "MARKETS");
  await page.keyboard.press("Escape");
  await expectMode(page, "embodied", "MARKETS");

  // the other keys for the same moves
  await page.keyboard.press("Enter");
  await expectMode(page, "world", "MARKETS");
  await page.keyboard.press("d");
  await expect(focusedCard(page)).toHaveText("PROJECTS");
  await page.keyboard.press("3");
  await expectMode(page, "assistant", "PROJECTS");
  await page.keyboard.press("Backspace");
  await expectMode(page, "world", "PROJECTS");
  await page.keyboard.press("1");
  await expectMode(page, "embodied", "PROJECTS");

  await expectSameConversation(page, chat);
});

test("the model's confirmation sentences switch the view", async ({ page, chat }) => {
  await startAsGuest(page, chat);

  const expectFromModel = async (sentence: string) => {
    await expect(page.locator("#ntop .chip.cmd")).toHaveText(`MODEL · ${sentence} ✓`);
    expect(await nexusState(page)).toMatchObject({
      lastModelLine: sentence, lastCommand: { text: sentence, source: "model", ok: true },
    });
  };

  // The model streams word pieces, which are joined into one sentence. The full stop ends it:
  // without one, the page would wait 1500 ms. The times come from the page's own clock.
  await page.evaluate(() => {
    const times: number[] = [];
    Object.assign(window, { __e2eLineTimes: times });
    new MutationObserver(() => times.push(Date.now())).observe(document.body, { attributes: true, attributeFilter: ["data-mode"] });
  });
  for (const piece of ["Entering", " world"]) chat.say(piece);
  await settle(page);
  expect((await nexusState(page)).mode).toBe("embodied");
  const beforeFullStop = await page.evaluate(() => Date.now());
  chat.say(" mode.");
  await expectMode(page, "world", null);
  await expectFromModel("Entering world mode.");
  const [switched] = await page.evaluate(() => (window as unknown as { __e2eLineTimes: number[] }).__e2eLineTimes);
  expect(switched - beforeFullStop).toBeLessThan(1500);
  await expect(page.locator("#nsay")).toHaveText("NEXUS · Entering world mode.");

  chat.say("Opening Projects.");
  await expectMode(page, "assistant", "PROJECTS");
  await expectFromModel("Opening Projects.");

  chat.say("Going back.");
  await expectMode(page, "world", "PROJECTS");
  await expectFromModel("Going back.");

  chat.say("Returning home.");
  await expectMode(page, "embodied", "PROJECTS");
  await expectFromModel("Returning home.");

  // from Embodied, opening a card passes through World
  chat.say("Opening Weather.");
  await expectMode(page, "assistant", "WEATHER");
  await expectFromModel("Opening Weather.");
  expect((await nexusState(page)).log.filter((entry) => entry.k === "MODE").slice(-2).map((entry) => entry.v))
    .toEqual(["EMBODIED → WORLD", "WORLD → ASSISTANT"]);

  await expectSameConversation(page, chat);
});

test("commands can be typed in the HUD", async ({ page, chat }) => {
  await startAsGuest(page, chat);
  const box = commandBox(page);

  // "/" moves to the box and is not typed into it
  await expect(box).not.toBeFocused();
  await page.keyboard.press("/");
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("");

  await typeCommand(page, "進入工作模式");
  await expectMode(page, "world", null);
  await expect(page.locator("#ntop .chip.cmd")).toHaveText("UI · 進入工作模式 ✓");
  expect((await nexusState(page)).lastCommand).toMatchObject({ text: "進入工作模式", source: "ui", ok: true });

  // sending a command clears the box but stays in it
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
  await typeCommand(page, "open projects");
  await expectMode(page, "assistant", "PROJECTS");
  await typeCommand(page, "返回");
  await expectMode(page, "world", "PROJECTS");

  await typeCommand(page, "xyzzy");
  await expect(page.locator("#ntop .chip.cmd")).toHaveText("UI · xyzzy ✕");
  await expect(page.locator("#nlog")).toContainText("NO MATCH · xyzzy");
  await expectMode(page, "world", "PROJECTS");

  // the first Escape only leaves the box; the next one goes back
  await page.keyboard.press("Escape");
  await expect(box).not.toBeFocused();
  await settle(page);
  await expectMode(page, "world", "PROJECTS");
  await page.keyboard.press("Escape");
  await expectMode(page, "embodied", "PROJECTS");

  await expectSameConversation(page, chat);
});

test("the gesture cursor and the command box are on the page", async ({ page, chat }) => {
  expect(chat.connections).toHaveLength(0);
  // the cursor is transparent until a hand is tracked
  await expect(page.locator("#gcursor")).toHaveCount(1);
  await expect(commandBox(page)).toHaveCount(1);
  await expect(commandBox(page)).toBeVisible();
});

test("an unverified user cannot enter World", async ({ page, chat }) => {
  await pressStart(page);
  await settle(page);
  expect(await gateLog(page)).toEqual([]);

  const attempts: [string, () => Promise<void> | void][] = [
    ["2", () => page.keyboard.press("2")],
    ["Enter", () => page.keyboard.press("Enter")],
    ["the model enters World", () => chat.say("Entering world mode.")],
    ["the model opens a card", () => chat.say("Opening Projects.")],
    ["a typed command", async () => {
      await page.keyboard.press("/");
      await typeCommand(page, "進入工作模式");
    }],
  ];
  for (const [i, [name, attempt]] of attempts.entries()) {
    await test.step(name, async () => {
      await attempt();
      await expect.poll(async () => (await gateLog(page)).length).toBe(i + 1);
      expect((await gateLog(page))[i]).toMatchObject({
        k: "GATE", v: "IDENTITY REQUIRED · 說出你的名字，或按 G 以訪客進入", hot: true,
      });
      expect((await nexusState(page)).identity).toMatchObject({ status: "unknown", name: null });
    });
  }
  await expect(page.locator("#nlog")).toContainText("IDENTITY REQUIRED");
  await expect(page.locator("#ntop")).toContainText("ID · UNVERIFIED");

  // opening a card from Embodied takes 650 ms, then 520 ms of animation: nothing may follow late
  await page.waitForTimeout(1500);
  await expectMode(page, "embodied", null);
  expect((await nexusState(page)).identity.status).toBe("unknown");
  expect(chat.connections).toHaveLength(1);
});

// every Chinese browser starts in zh-TW and every other one in en-US, even one whose own
// language is in the HUD's list
for (const [locale, speechLang] of [["zh-TW", "zh-TW"], ["en-US", "en-US"], ["zh-CN", "zh-TW"], ["ja-JP", "en-US"]]) {
  test.describe(`browser language ${locale}`, () => {
    test.use({ locale });

    test(`speech commands start in ${speechLang}`, async ({ page, chat }) => {
      expect(chat.connections).toHaveLength(0);
      expect(await page.evaluate(() => navigator.language)).toBe(locale);
      expect((await nexusState(page)).inputs.speechLang).toBe(speechLang);
      await expect(page.locator("#ntop select")).toHaveValue(speechLang);
    });
  });
}
