/* What every intent, and World's callback, does in every mode, compared with the recording in
   fixtures/modeMatrix.json. This file can only compare. The recorder in record/ made the fixture
   and never replaces it. */
import { expect, test } from "@playwright/test";
import { expectSame, expectSameCases, groupsOf, readFixture } from "./record/compare";
import { checkSources, runMode, SECTIONS, type ModeCase, type RecordedMode, type Section } from "./record/modeCases";

const fixture = readFixture<Record<Section, RecordedMode[]>>("modeMatrix.json");

test("the fixture has exactly the expected sections and cases, each with its own id", () => {
  expectSameCases(fixture, SECTIONS);
});

test("the fixture has exactly 72 + 7 cases, apart from the other sections", () => {
  expect([fixture.matrix.length, fixture.gate.length]).toEqual([72, 7]);
});

test("only pausing in Assistant depends on where the intent came from", () => checkSources(fixture.matrix));

for (const { title, name, cases } of groupsOf<Section, ModeCase>(SECTIONS)) {
  test(title, ({ browser }) => expectSame(fixture[name], cases, (one) => runMode(browser, one)));
}
