/* The speaker service replays the previous conversation's result to a new page. That one result
   must not identify anyone, even when a later status message arrives before START. */
import { expect, test } from "@playwright/test";
import { openHome, presetPrompts, pressStart } from "../support/app";
import { prepareBrowser } from "../support/browser";
import { chatSettled, expectSpeakerMessages, knownBug, lastPrompt, reconnectRequests, shownIdentity } from "../support/knownBug";
import { MockChat } from "../support/mockChat";
import { MockSpeaker } from "../support/mockSpeaker";
import { blockExternal } from "../support/network";

test("a replayed result and a status message do not verify anyone", async ({ page, context }) => {
  const network = await blockExternal(context);
  const chat = await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"], staleResult: { name: "Sam", score: 0.6 } });
  await prepareBrowser(page);
  await openHome(page);

  await speaker.delivered();
  await expectSpeakerMessages(page, 2); // status + the stale result, once
  const afterStaleResult = await shownIdentity(page);

  // Only here: reading the presets selects the gate again, which would later hide a prompt the
  // page changed before START.
  const presets = await presetPrompts(page);
  expect(presets.gate).not.toBe("");
  expect(presets.guest).not.toBe(presets.gate);
  await expect(page.locator("#text-prompt")).toHaveValue(presets.gate);

  // a second person is enrolled: only a new status, no new result
  await speaker.setProfiles(["Sam", "Alex"]);
  await expectSpeakerMessages(page, 3);
  const afterNewProfile = await shownIdentity(page);
  // read before START: the log keeps only 10 entries
  const reconnectsBeforeStart = await reconnectRequests(page);
  expect(chat.connections).toHaveLength(0);

  await pressStart(page);
  // No speaker message is pending and the service stays connected. Once the conversation has
  // settled, nothing is left that could change the identity or open another connection.
  await chatSettled(page, chat);
  await speaker.delivered();
  await expectSpeakerMessages(page, 3);
  const afterStart = await shownIdentity(page);
  expect(network.unexpected).toEqual([]);

  const observed = {
    afterStaleResult: afterStaleResult.status,
    afterNewProfile: afterNewProfile.status,
    reconnectRequestsBeforeStart: reconnectsBeforeStart,
    afterStart: afterStart.status,
    name: afterStart.name,
    connections: chat.connections.length,
    lastPrompt: lastPrompt(chat, presets, ["Sam", "Alex"]),
  };
  const target: typeof observed = {
    afterStaleResult: "unknown",
    afterNewProfile: "unknown",
    reconnectRequestsBeforeStart: 0,
    afterStart: "unknown",
    name: null,
    connections: 1,
    lastPrompt: "gate",
  };
  knownBug("B4", observed, {
    afterStaleResult: "unknown", afterNewProfile: "verified", reconnectRequestsBeforeStart: 1,
    afterStart: "verified", name: "Sam", connections: 1, lastPrompt: "names Sam",
  });
  expect(observed, `prompts sent: ${JSON.stringify(chat.prompts)}`).toEqual(target);
});
