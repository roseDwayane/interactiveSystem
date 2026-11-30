/* What every one of NexusShell's keys does on the recording page, compared with the recording in
   fixtures/keyMap.json. That is not everything a key does on the real page:
   - C and M start the camera or speech recognition, so they are tested on the real page instead.
   - Space has no function in the shell, but ParticleHead listens for it as well, and ParticleHead
     is not on this page.
   This file can only compare. The recorder in record/ made the fixture and never replaces it. */
import { test } from "@playwright/test";
import { expectSame, expectSameCases, groupsOf, readFixture } from "./record/compare";
import { checkEmitted, runKey, SECTIONS, type RecordedKey, type Section } from "./record/keyCases";

const fixture = readFixture<Record<Section, RecordedKey[]>>("keyMap.json");

test("the fixture has exactly the expected sections and cases, each with its own id", () => {
  expectSameCases(fixture, SECTIONS);
});

test("only keys that were meant to send an intent did so", () => checkEmitted(fixture));

for (const { title, name, cases } of groupsOf(SECTIONS)) {
  test(title, ({ browser }) => expectSame(fixture[name], cases, (one) => runKey(browser, one)));
}
