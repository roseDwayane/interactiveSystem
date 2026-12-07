/* The rules, compared with modeMapping.json. It was written before they existed, and
   tests/modeMapping.test.mjs checks that it leads to the recordings in modeMatrix.json. */
import { expect, test } from "vitest";
import mapping from "../../e2e/fixtures/modeMapping.json";
import matrix from "../../e2e/fixtures/modeMatrix.json";
import { decideMode, type ModeResult } from "./modeRules";
import type { IdentityStatus, Intent, IntentSource, Mode } from "./types";

type Recorded = {
  id: string; intent: Intent; source: IntentSource; then?: Intent;
  recording: { before: { mode: Mode; identity: { status: IdentityStatus } } };
};
type Mapped = { id: string; result: ModeResult; then?: ModeResult };

/* Every section except `opened`: World's callback is not an intent. */
const SECTIONS = ["matrix", "gate", "extra", "verified", "views", "helpOpen"] as const;
const recorded = SECTIONS.flatMap((section) => matrix[section] as unknown as Recorded[]);
const mapped = SECTIONS.flatMap((section) => mapping.rows[section] as unknown as Mapped[]);

test("every recorded intent is checked, including all 72 + 7", () => {
  expect(Object.keys(matrix).sort()).toEqual(["recordedFrom", "opened", ...SECTIONS].sort());
  expect(mapped.map(({ id }) => id).sort()).toEqual(recorded.map(({ id }) => id).sort());
  expect([mapping.rows.matrix.length, mapping.rows.gate.length]).toEqual([72, 7]);
});

test.each(mapped.map((row) => [row.id, row] as const))("%s", (id, { result, then }) => {
  const { intent, source, then: second, recording: { before } } = recorded.find((row) => row.id === id)!;
  expect(decideMode(before.mode, before.identity.status, intent, source)).toStrictEqual(result);
  // the second intent arrives in the mode that the first one led to
  expect(second && decideMode(result.mode, before.identity.status, second, source)).toStrictEqual(then);
});

/* Phase C: an open that names a page is the dashboard's, and navigation asks the dashboard. The
   rules leave it alone in every mode, for every identity and source, so it never opens the focused
   World card and never refuses. It is not in the recordings, which have only open without a page. */
test("open with a page changes nothing in the rules", () => {
  for (const mode of ["embodied", "world", "assistant"] as const) {
    for (const identity of ["unknown", "verified", "guest"] as const) {
      for (const source of ["speech", "model", "gesture", "key", "ui"] as const) {
        expect(decideMode(mode, identity, { kind: "open", page: "timeline" }, source)).toStrictEqual({ mode, actions: [] });
      }
    }
  }
  expect(recorded.some(({ intent, then }) => [intent, then].some((i) => i?.kind === "open" && "page" in i))).toBe(false);
});
