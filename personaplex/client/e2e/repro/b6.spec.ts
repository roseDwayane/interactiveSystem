/* The service alone decides whether a score is high enough. At a threshold of 0.30 it names Sam
   with 0.32, and the page must accept that. */
import { expect, test } from "@playwright/test";
import { openHome, pressStart } from "../support/app";
import { prepareBrowser } from "../support/browser";
import { expectSpeakerMessages, knownBug, shownIdentity } from "../support/knownBug";
import { MockChat } from "../support/mockChat";
import { MockSpeaker } from "../support/mockSpeaker";
import { blockExternal } from "../support/network";

test("the page accepts results that pass a lower service threshold", async ({ page, context }) => {
  const network = await blockExternal(context);
  await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await prepareBrowser(page);
  await openHome(page);
  await speaker.delivered();
  await expectSpeakerMessages(page, 1);

  await pressStart(page);
  speaker.startConversation();
  await speaker.delivered();
  expect((await shownIdentity(page)).status).toBe("unknown");

  await speaker.hear("Sam", 0.32);
  await speaker.hear("Sam", 0.32); // same score, but a new result with its own seq
  const identity = await shownIdentity(page);

  // "Still unknown" is also how the page starts, so prove that it acts on these results: one
  // more, above any threshold, must be enough.
  await speaker.hear("Sam", 0.6);
  expect((await shownIdentity(page)).status, "control: the results must reach the identity check").toBe("verified");
  await expectSpeakerMessages(page, 4);
  expect(network.unexpected).toEqual([]);

  const observed = { status: identity.status, name: identity.name };
  const target: typeof observed = { status: "verified", name: "Sam" };
  knownBug("B6", observed, { status: "unknown", name: null });
  expect(observed).toEqual(target);
});
