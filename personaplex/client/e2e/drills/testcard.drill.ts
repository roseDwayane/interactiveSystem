/* The TESTCARD drill (Story 8, Step 5 section 2.3). Run it only in a temporary copy whose
   cardCatalog.ts has one more card, TESTCARD, with the alias "testcard":
     ./node_modules/.bin/playwright test --config e2e/drills/drill.config.ts
   `check` and `e2e` never run it, because the product has nine cards. */
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { nexusState, openHome, pressStart } from "../support/app";
import { prepareBrowser, say, settle } from "../support/browser";
import { MockChat } from "../support/mockChat";
import { MockSpeaker } from "../support/mockSpeaker";
import { blockExternal } from "../support/network";

async function open(page: Page, context: BrowserContext, profiles: string[], speech = false) {
  const network = await blockExternal(context);
  const chat = await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles });
  await prepareBrowser(page, { speech });
  await openHome(page);
  await speaker.delivered();
  await pressStart(page);
  return { network, chat, speaker };
}

const namesTestcard = (prompt: string) => {
  expect(prompt.toLowerCase()).toContain("testcard");
  expect(prompt).toContain("World view with ten work cards");
};

test("a verified user's prompt, World and the voice commands all have TESTCARD", async ({ page, context }) => {
  const { network, chat, speaker } = await open(page, context, ["Sam"]);
  await speaker.hear("Sam", 0.6);
  await speaker.hear("Sam", 0.61);
  await expect.poll(() => chat.connections.length).toBe(2);
  expect(chat.connections[1].textPrompt).toContain("Sam");
  namesTestcard(chat.connections[1].textPrompt);

  await page.keyboard.press("2");
  await expect(page.locator("body")).toHaveAttribute("data-mode", "world");
  const cards = page.locator("#world .card:not(.wghost)");
  await expect(cards).toHaveCount(10);
  await expect(cards.locator("h2", { hasText: /^TESTCARD$/ })).toHaveCount(1);

  const box = page.locator("#ncmd-input");
  await box.fill("testcard");
  await box.press("Enter");
  await settle(page);
  await expect(page.locator("#world .card.focused h2")).toHaveText("TESTCARD");
  expect((await nexusState(page)).lastCommand).toMatchObject({ text: "testcard", ok: true });

  // the model's confirmation opens it
  chat.say("Opening Testcard.");
  await expect.poll(async () => (await nexusState(page)).openedCard).toBe("TESTCARD");
  await expect(page.locator("body")).toHaveAttribute("data-mode", "assistant");
  expect(network.unexpected).toEqual([]);
});

test("a guest's prompt has TESTCARD, and saying its name is a command", async ({ page, context }) => {
  const { network, chat } = await open(page, context, [], true);
  await expect.poll(() => chat.connections.length).toBeGreaterThan(0);
  await expect.poll(() => (chat.connections[chat.connections.length - 1]?.textPrompt ?? "").includes("The user is a guest")).toBe(true);
  namesTestcard(chat.connections[chat.connections.length - 1].textPrompt);
  await say(page, "testcard");
  await expect.poll(async () => (await nexusState(page)).lastCommand).toMatchObject({ text: "testcard", source: "speech", ok: true });
  expect(network.unexpected).toEqual([]);
});
