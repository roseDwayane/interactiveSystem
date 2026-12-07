/* Phase C: the names a user may say for the HYPERSCANNING pages (world/cardCatalog.ts) are the
   cells of its dashboard (dashboard/hyperscan/cells.ts), in the same order. The two modules may not
   import each other, so this test holds them together. */
import { expect, test } from "vitest";
import { CARDS } from "../src/world/cardCatalog";
import { CELLS } from "../src/dashboard/hyperscan/cells";

test("every cell has spoken names, and every spoken page is a cell", () => {
  const card = CARDS.find(({ title }) => title === "HYPERSCANNING");
  expect(card.dash.kind).toBe("hyperscan");
  expect(card.pages.map(({ id }) => id)).toEqual(CELLS.map(({ id }) => id));
});
