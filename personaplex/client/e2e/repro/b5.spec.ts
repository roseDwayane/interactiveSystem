/* Two results naming the same person must be consecutive: a result naming nobody in between
   starts the count again. A silence is used because it also clears the service's score average,
   so the real service can produce this exact sequence. */
import { expect, test } from "@playwright/test";
import { openHome, pressStart } from "../support/app";
import { prepareBrowser } from "../support/browser";
import { expectSpeakerMessages, knownBug, shownIdentity } from "../support/knownBug";
import { MockChat } from "../support/mockChat";
import { MockSpeaker } from "../support/mockSpeaker";
import { blockExternal } from "../support/network";

test("a result naming nobody restarts the count", async ({ page, context }) => {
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

  // all four results belong to one conversation; record every step before judging any of them
  await speaker.hear("Sam", 0.6);
  const afterFirstSam = await shownIdentity(page);
  await speaker.send("quiet");
  const afterNobody = await shownIdentity(page);
  await speaker.hear("Sam", 0.61);
  const afterSecondSam = await shownIdentity(page);
  await speaker.hear("Sam", 0.62);
  const afterThirdSam = await shownIdentity(page);
  await expectSpeakerMessages(page, 5);
  expect(network.unexpected).toEqual([]);

  const observed = {
    afterFirstSam: afterFirstSam.status,
    afterNobody: afterNobody.status,
    afterSecondSam: afterSecondSam.status,
    afterThirdSam: afterThirdSam.status,
  };
  const target: typeof observed = {
    afterFirstSam: "unknown",
    afterNobody: "unknown",
    afterSecondSam: "unknown",
    afterThirdSam: "verified",
  };
  knownBug("B5", observed, {
    afterFirstSam: "unknown", afterNobody: "unknown", afterSecondSam: "verified", afterThirdSam: "verified",
  });
  expect(observed).toEqual(target);
});
