/* The exact HTML of all nine World cards, compared with a recording of the product. This test only
   reads the recording. The HTML is the card face: the text for the dashboard is not part of it. */
import { expect, test } from "vitest";
import recorded from "../../e2e/fixtures/cardHtml.json";
import { CARDS } from "./cardCatalog";
import { ICONS, cardHTML } from "./cards";

test("there are nine recorded cards", () => {
  expect(recorded.cards.length).toBe(9);
});

test("the titles are the same, in the same order", () => {
  expect(CARDS.map((card) => card.title)).toEqual(recorded.cards.map((card) => card.title));
});

// one case for each recorded card; the test above notices a card that was added or removed
test.each(recorded.cards.map((card, i) => [card.title, i] as const))("%s has the same HTML", (_title, i) => {
  expect(cardHTML(CARDS[i])).toBe(recorded.cards[i].html);
});

// Story 8: a card added to the catalogue is drawn from its own data
test("a TESTCARD that is not in the recording is drawn with its own title and data", () => {
  const html = cardHTML({ ...CARDS[0], id: "T-01", title: "TESTCARD", aliases: ["testcard"], summary: "Only for tests." });
  expect(html).toContain("<h2>TESTCARD</h2>");
  expect(html).toContain('<span class="id">T-01</span>');
  expect(html).toContain('<p class="summary">Only for tests.</p>');
});

// every card's icon is drawn; an unknown one would show "undefined"
test.each(CARDS.map(({ title, icon }) => [title, icon]))("%s has the icon %s", (_title, icon) => {
  expect(Object.keys(ICONS)).toContain(icon);
});
