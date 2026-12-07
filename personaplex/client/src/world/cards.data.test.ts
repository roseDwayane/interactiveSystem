/* Every field of all nine cards, compared with a recording of the product. The recorded HTML is
   only the card face, so it cannot show a change to the dashboard fields. */
import { expect, test } from "vitest";
import recorded from "../../e2e/fixtures/cardData.json";
import { CARDS, cardIndex } from "./cardCatalog";

test("there are nine recorded cards", () => {
  expect(recorded.cards.length).toBe(9);
});

test("every field of every card is the same, in the same order", () => {
  // Story 8 added each card's aliases, which the recording does not have; intents.test.ts checks them.
  // Phase C added the pages of HYPERSCANNING's dashboard, which intents.test.ts checks too.
  const withoutAliases = CARDS.map((card) => Object.fromEntries(Object.entries(card).filter(([key]) => key !== "aliases" && key !== "pages")));
  // Story 9 gave SYSTEM its own dashboard and replaced dashboard texts that looked like real data
  const before = structuredClone(recorded.cards);
  before[0].dash = { kind: "system", eyebrow: "PLATE · SYSTEM", sub: "MODE · CAMERA · SPEECH · VOICE LINK", run: "LOCAL", system: "NEXUS-CORE" };
  expect(recorded.cards[0].dash).toStrictEqual({ eyebrow: "PLATE · SYSTEM", sub: "RENDER PATH <span>vs</span> SPATIAL LOCK", run: "2026-010", system: "NEXUS-CORE" });
  expect(withoutAliases).toStrictEqual(before);
});

test("a card is found by its title in either case, and an unknown one is not", () => {
  expect(recorded.cards.map((card) => cardIndex(card.title))).toEqual(recorded.cards.map((_, i) => i));
  expect(recorded.cards.map((card) => cardIndex(card.title.toLowerCase()))).toEqual(recorded.cards.map((_, i) => i));
  expect(["", "PROJECT", "UNKNOWN"].map(cardIndex)).toEqual([-1, -1, -1]);
});
