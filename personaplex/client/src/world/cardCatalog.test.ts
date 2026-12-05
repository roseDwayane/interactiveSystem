/* The card catalogue's rules (Story 8). Rules 1 and 2 are checked here on the real cards; rule 3
   needs the registered dashboards, so tests/cardDashboards.test.mjs checks the real cards for it. */
import { describe, expect, test } from "vitest";
import { CARDS, checkCatalog, type CardData } from "./cardCatalog";

const KINDS = ["loop", "hyperscan"];
const card = (title: string, aliases: string[], kind?: string): CardData => ({
  ...CARDS[0], title, aliases, dash: { ...CARDS[0].dash, ...(kind === undefined ? {} : { kind }) },
});

test("the real catalogue has nine cards and no problems with the two dashboards it uses", () => {
  expect(CARDS).toHaveLength(9);
  expect(checkCatalog(CARDS, KINDS)).toEqual([]);
});

describe("each problem names the card and the field", () => {
  test("a title used twice (rule 1)", () => {
    expect(checkCatalog([card("A", ["a"]), card("A", ["b"])], KINDS))
      .toEqual([{ card: "A", field: "title", problem: "belongs to more than one card" }]);
  });

  test("a card without aliases (rule 2)", () => {
    expect(checkCatalog([card("A", ["a"]), card("TESTCARD", [])], KINDS))
      .toEqual([{ card: "TESTCARD", field: "aliases", problem: "has none" }]);
  });

  test("an alias on two cards (rule 2)", () => {
    expect(checkCatalog([card("A", ["same"]), card("B", ["same"])], KINDS))
      .toEqual([{ card: "B", field: "aliases", problem: "\"same\" also belongs to A" }]);
  });

  test("an alias that the matcher could never hear, because it is not trimmed lower case", () => {
    expect(checkCatalog([card("A", ["Test", " a"])], KINDS)).toEqual([
      { card: "A", field: "aliases", problem: "\"Test\" is not trimmed lower case" },
      { card: "A", field: "aliases", problem: "\" a\" is not trimmed lower case" },
    ]);
  });

  test("a dashboard kind that is not registered (rule 3), and none means loop", () => {
    expect(checkCatalog([card("A", ["a"]), card("TESTCARD", ["t"], "nope")], KINDS))
      .toEqual([{ card: "TESTCARD", field: "dash.kind", problem: "\"nope\" is not a registered dashboard" }]);
    expect(checkCatalog([card("A", ["a"])], ["hyperscan"]))
      .toEqual([{ card: "A", field: "dash.kind", problem: "\"loop\" is not a registered dashboard" }]);
  });
});
