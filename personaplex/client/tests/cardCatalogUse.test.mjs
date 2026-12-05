/* Card catalogue rule 4 (Story 8): the prompts and the voice commands take their cards from the
   catalogue, not from a copy of nine. Here the catalogue has a tenth card, and nothing is passed
   in. World is checked by the TESTCARD drill (e2e/drills/), because it needs a browser. */
import { expect, test, vi } from "vitest";

vi.mock("../src/world/cardCatalog", async (importOriginal) => {
  const real = await importOriginal();
  const TESTCARD = { ...real.CARDS[0], title: "TESTCARD", aliases: ["testcard", "測試卡"] };
  return { ...real, CARDS: [...real.CARDS, TESTCARD] };
});

const { NEXUS_GUEST_PROMPT, nexusOperatorPrompt } = await import("../src/nexus/prompts");
const { matchIntent } = await import("../src/nexus/intents");

test("both prompts name ten cards, TESTCARD among them", () => {
  for (const prompt of [NEXUS_GUEST_PROMPT, nexusOperatorPrompt("Sam")]) {
    expect(prompt).toContain("World view with ten work cards: System, Social,");
    expect(prompt).toContain("Audio and Testcard.");
  }
});

test("speech, typed text and the model's confirmation all find TESTCARD", () => {
  expect(matchIntent("testcard", "speech")).toEqual({ kind: "focus_card", card: "TESTCARD" });
  expect(matchIntent("打開測試卡", "speech")).toEqual({ kind: "open_card", card: "TESTCARD" });
  expect(matchIntent("Opening Testcard.", "model")).toEqual({ kind: "open_card", card: "TESTCARD" });
});
