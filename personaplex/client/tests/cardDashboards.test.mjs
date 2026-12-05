/* Card catalogue rule 3 (Story 8): every card's dashboard kind is registered. Loading
   DashboardView.tsx registers the dashboards without drawing anything; the catalogue's own check
   then names any card and field that is wrong. */
import { expect, test } from "vitest";
import { CARDS, checkCatalog } from "../src/world/cardCatalog";
import { registeredKinds } from "../src/dashboard/registry";

test("loading DashboardView.tsx registers the loop and hyperscan dashboards", async () => {
  expect(registeredKinds()).toEqual([]);
  await import("../src/dashboard/DashboardView.tsx");
  expect(registeredKinds().sort()).toEqual(["hyperscan", "loop"]);
});

test("every card in the catalogue passes every rule, with the dashboards that are registered", async () => {
  await import("../src/dashboard/DashboardView.tsx");
  expect(checkCatalog(CARDS, registeredKinds())).toEqual([]);
});
