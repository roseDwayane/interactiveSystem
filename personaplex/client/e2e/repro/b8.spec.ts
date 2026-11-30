/* Enrolling the first person on the home page and then pressing START must be enough to be
   recognised, without reloading. Only the status message after enrolment is sent: the 12 s
   recording is not part of this test. */
import { expect, test } from "@playwright/test";
import { openHome, pressStart } from "../support/app";
import { prepareBrowser } from "../support/browser";
import { expectSpeakerMessages, knownBug, shownIdentity } from "../support/knownBug";
import { MockChat } from "../support/mockChat";
import { MockSpeaker } from "../support/mockSpeaker";
import { blockExternal } from "../support/network";

type MarkedWindow = typeof window & { __e2eSamePage?: boolean };

test("the first person enrolled before START can be verified without a reload", async ({ page, context }) => {
  const network = await blockExternal(context);
  await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles: [] });
  await prepareBrowser(page);
  await openHome(page);
  // set after loading, not in an init script: a reload would lose it
  await page.evaluate(() => { (window as MarkedWindow).__e2eSamePage = true; });

  // record every step before judging any of them
  await speaker.delivered();
  await expectSpeakerMessages(page, 1);
  const beforeEnrolment = await shownIdentity(page);

  await speaker.setProfiles(["Sam"]);
  const afterEnrolment = await shownIdentity(page);

  await pressStart(page);
  speaker.startConversation();
  await speaker.delivered();
  const afterStart = await shownIdentity(page);

  await speaker.hear("Sam", 0.6);
  const afterFirstResult = await shownIdentity(page);
  await speaker.hear("Sam", 0.61);
  const afterSecondResult = await shownIdentity(page);

  const samePage = await page.evaluate(() => (window as MarkedWindow).__e2eSamePage === true);
  await expectSpeakerMessages(page, 4);
  expect(network.unexpected).toEqual([]);

  const observed = {
    beforeEnrolment: beforeEnrolment.status,
    afterEnrolment: afterEnrolment.status,
    afterStart: afterStart.status,
    afterFirstResult: afterFirstResult.status,
    afterSecondResult: afterSecondResult.status,
    name: afterSecondResult.name,
    reloaded: !samePage,
  };
  const target: typeof observed = {
    beforeEnrolment: "unknown",
    afterEnrolment: "unknown",
    afterStart: "unknown",
    afterFirstResult: "unknown",
    afterSecondResult: "verified",
    name: "Sam",
    reloaded: false,
  };
  knownBug("B8", observed, {
    beforeEnrolment: "guest", afterEnrolment: "guest", afterStart: "guest",
    afterFirstResult: "guest", afterSecondResult: "guest", name: null, reloaded: false,
  });
  expect(observed).toEqual(target);
});
