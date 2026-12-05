/* Card catalogue rule 3 (Story 8): every card's dashboard kind is registered, and each kind makes
   its own dashboard. Loading DashboardView.tsx registers the dashboards without drawing anything;
   the catalogue's own check then names any card and field that is wrong. The two dashboards are
   replaced, so that the test can see which one each kind makes. Each test loads everything anew. */
import { beforeEach, expect, test, vi } from "vitest";

vi.mock("../src/dashboard/dashboard", () => ({ createDashboard: () => "the loop dashboard" }));
vi.mock("../src/dashboard/hyperscan/hyperscan", () => ({ createHyperscanDashboard: () => "the hyperscan dashboard" }));

beforeEach(() => { vi.resetModules(); });

test("loading DashboardView.tsx registers each kind with its own dashboard", async () => {
  const registry = await import("../src/dashboard/registry");
  expect(registry.registeredKinds()).toEqual([]);
  await import("../src/dashboard/DashboardView.tsx");
  expect(registry.registeredKinds().sort()).toEqual(["hyperscan", "loop"]);
  expect(registry.createDashboardFor("loop", {})).toBe("the loop dashboard");
  expect(registry.createDashboardFor("hyperscan", {})).toBe("the hyperscan dashboard");
  expect(() => registry.createDashboardFor("nope", {})).toThrow('no dashboard is registered for "nope"');
});

test("every card in the catalogue passes every rule, with the dashboards that are registered", async () => {
  await import("../src/dashboard/DashboardView.tsx");
  const { registeredKinds } = await import("../src/dashboard/registry");
  const { CARDS, checkCatalog } = await import("../src/world/cardCatalog");
  expect(checkCatalog(CARDS, registeredKinds())).toEqual([]);
});
