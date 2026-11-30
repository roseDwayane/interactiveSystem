/* With no speaker service, the page turns the visitor into a guest after START. The running
   conversation must then use the guest prompt, with exactly one reconnect. */
import { expect, test } from "@playwright/test";
import { nexusState, openHome, presetPrompts, pressStart } from "../support/app";
import { prepareBrowser, socketCounts } from "../support/browser";
import { chatSettled, knownBug, lastPrompt, reconnectRequests, shownIdentity } from "../support/knownBug";
import { MockChat } from "../support/mockChat";
import { blockExternal } from "../support/network";

const RECONNECT_WINDOW_MS = 5_000;

test("an automatic guest continues with the guest prompt", async ({ page, context }) => {
  const network = await blockExternal(context);
  const chat = await MockChat.install(page);
  // no MockSpeaker: the static server must refuse /api/speaker, so it never opens
  await prepareBrowser(page);
  await openHome(page);

  const speakerSockets = () => socketCounts(page, "/api/speaker");
  // without a finished attempt, "never opened" would say nothing
  await expect.poll(async () => (await speakerSockets()).some((s) => s.closed > 0)).toBe(true);
  expect((await speakerSockets()).filter((s) => s.opened > 0)).toEqual([]);

  const defaultPrompt = await page.locator("#text-prompt").inputValue();
  const presets = await presetPrompts(page);
  expect(presets.gate).not.toBe("");
  expect(presets.guest).not.toBe("");
  expect(presets.guest).not.toBe(presets.gate);
  expect(defaultPrompt, "the default prompt must be the gate").toBe(presets.gate);
  await expect(page.locator("#text-prompt")).toHaveValue(presets.gate);
  expect((await shownIdentity(page)).status).toBe("unknown");
  expect(chat.connections).toHaveLength(0);

  await pressStart(page);
  expect(chat.prompts[0], "the conversation must start with the gate prompt").toBe(presets.gate);

  // the page waits 6 s after START before it gives up on the speaker service
  await expect.poll(async () => (await nexusState(page)).identity.status, { timeout: 15_000 }).toBe("guest");

  // Neither a missing reconnect nor an extra one has an event to wait for, so always watch for
  // the whole window. The log below also tells "never asked to reconnect" apart from "asked,
  // but too slow".
  await page.waitForTimeout(RECONNECT_WINDOW_MS);
  await chatSettled(page, chat);

  const identity = await shownIdentity(page);
  const reconnects = await reconnectRequests(page);
  expect((await speakerSockets()).filter((s) => s.opened > 0)).toEqual([]);
  expect(network.unexpected).toEqual([]);

  const observed = {
    status: identity.status,
    method: identity.method,
    connections: chat.connections.length,
    lastPrompt: lastPrompt(chat, presets),
    reconnectRequests: reconnects,
  };
  const target: typeof observed = {
    status: "guest",
    method: "none",
    connections: 2,
    lastPrompt: "guest",
    reconnectRequests: 1,
  };
  knownBug("B3", observed, {
    status: "guest", method: "none", connections: 1, lastPrompt: "gate", reconnectRequests: 0,
  });
  expect(observed, `prompts sent: ${JSON.stringify(chat.prompts)}`).toEqual(target);
});
