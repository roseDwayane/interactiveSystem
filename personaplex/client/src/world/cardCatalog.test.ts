/* The card catalogue's rules (Story 8). Rules 1 and 2 are checked here on the real cards; rule 3
   needs the registered dashboards, so tests/cardDashboards.test.mjs checks the real cards for it. */
import { describe, expect, test } from "vitest";
import { CARDS, checkCatalog, type CardData } from "./cardCatalog";

const KINDS = ["loop", "hyperscan", "system"];
const card = (title: string, aliases: string[], kind?: string): CardData => ({
  ...CARDS[1], title, aliases: aliases.length ? [title.toLowerCase(), ...aliases.filter((a) => a !== title.toLowerCase())] : [],
  dash: { ...CARDS[1].dash, ...(kind === undefined ? {} : { kind }) },
});

test("the real catalogue has nine cards and no problems with the three dashboards it uses", () => {
  expect(CARDS).toHaveLength(9);
  expect(checkCatalog(CARDS, KINDS)).toEqual([]);
});

describe("each problem names the card and the field", () => {
  test("a title used twice (rule 1)", () => {
    expect(checkCatalog([card("A", ["x"]), card("A", ["y"])], KINDS)).toEqual([
      { card: "A", field: "title", problem: "belongs to more than one card" },
      { card: "A", field: "aliases", problem: "\"a\" sounds the same as \"a\" of A" },
    ]);
  });

  test("an empty title, or one that is not one word in capital letters", () => {
    expect(checkCatalog([{ ...card("A", ["x"]), title: "" }], KINDS))
      .toEqual([{ card: "(no title)", field: "title", problem: "is empty" }]);
    for (const title of ["TestCard", "BRAIN LAB", "CARD2"]) {
      expect(checkCatalog([{ ...card("A", ["x"]), title, aliases: [title.toLowerCase()] }], KINDS), title)
        .toContainEqual({ card: title, field: "title", problem: "must be one word in capital letters" });
    }
  });

  test("the title in lower case must be an alias, so the model's confirmation finds the card", () => {
    expect(checkCatalog([{ ...card("ZETA", ["x"]), aliases: ["omega"] }], KINDS)).toEqual([
      { card: "ZETA", field: "aliases", problem: "must include \"zeta\", or the model's \"Opening ZETA.\" finds no card" },
    ]);
  });

  test("a card without aliases (rule 2)", () => {
    expect(checkCatalog([card("A", ["a"]), card("TESTCARD", [])], KINDS))
      .toEqual([{ card: "TESTCARD", field: "aliases", problem: "has none" }]);
  });

  test("an alias on two cards, also in Chinese and also when only the spaces differ (rule 2)", () => {
    expect(checkCatalog([card("A", ["same", "超掃描"]), card("B", ["same", "超 掃描"])], KINDS)).toEqual([
      { card: "B", field: "aliases", problem: "\"same\" sounds the same as \"same\" of A" },
      { card: "B", field: "aliases", problem: "\"超 掃描\" sounds the same as \"超掃描\" of A" },
    ]);
  });

  test("an alias listed twice on one card; the same alias with and without a space is allowed", () => {
    expect(checkCatalog([card("A", ["x", "x", "hyper scan", "hyperscan"])], KINDS))
      .toEqual([{ card: "A", field: "aliases", problem: "\"x\" is listed twice" }]);
  });

  test.each(["", "Test", " a", "a  b", "intel's", "c++", "a.b", "x-ray"])("the alias 「%s」 can never be heard", (alias) => {
    expect(checkCatalog([card("A", [alias])], KINDS)).toEqual([
      { card: "A", field: "aliases", problem: `"${alias}" cannot be heard: use lower case letters, digits, Chinese and single spaces` },
    ]);
  });

  test("a dashboard kind that is not registered (rule 3), and none means loop", () => {
    expect(checkCatalog([card("A", ["a"]), card("TESTCARD", ["t"], "nope")], KINDS))
      .toEqual([{ card: "TESTCARD", field: "dash.kind", problem: "\"nope\" is not a registered dashboard" }]);
    expect(checkCatalog([card("A", ["a"])], ["hyperscan"]))
      .toEqual([{ card: "A", field: "dash.kind", problem: "\"loop\" is not a registered dashboard" }]);
  });
});

/* Phase C: the pages a dashboard opens by name (CardData.pages). */
describe("pages", () => {
  const withPages = (pages: CardData["pages"], aliases = ["x"]) => ({ ...card("A", aliases), pages });

  test("each page name is heard like an alias, and may sound like nothing else in the catalogue", () => {
    expect(checkCatalog([withPages([{ id: "one", aliases: ["first", "y"] }, { id: "two", aliases: ["first page", "x"] }]), card("B", ["first"])], KINDS)).toEqual([
      { card: "A", field: "pages", problem: "\"x\" sounds the same as \"x\" of A" },
      { card: "B", field: "aliases", problem: "\"first\" sounds the same as \"first\" of A page one" },
    ]);
    expect(checkCatalog([withPages([{ id: "one", aliases: ["first"] }, { id: "two", aliases: ["first"] }])], KINDS)).toEqual([
      { card: "A", field: "pages", problem: "\"first\" sounds the same as \"first\" of A page one" },
    ]);
  });

  test("a page may spell its own name with and without a space, but not list it twice", () => {
    expect(checkCatalog([withPages([{ id: "one", aliases: ["time line", "timeline", "timeline"] }])], KINDS)).toEqual([
      { card: "A", field: "pages", problem: "\"timeline\" is listed twice" },
    ]);
  });

  test("an id is one lower-case word, used once, and every page has a name", () => {
    expect(checkCatalog([withPages([
      { id: "Step1", aliases: ["p"] }, { id: "one", aliases: ["q"] }, { id: "one", aliases: ["r"] }, { id: "two", aliases: [] },
      { id: "three", aliases: ["c++"] },
    ])], KINDS)).toEqual([
      { card: "A", field: "pages", problem: "the id \"Step1\" must be one word in lower case letters" },
      { card: "A", field: "pages", problem: "the id \"one\" is used twice" },
      { card: "A", field: "pages", problem: "\"two\" has no aliases" },
      { card: "A", field: "pages", problem: "\"c++\" cannot be heard: use lower case letters, digits, Chinese and single spaces" },
    ]);
  });
});
