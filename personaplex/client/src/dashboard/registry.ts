/* Which dashboard each kind of card gets. DashboardView.tsx registers the concrete dashboards when it
   loads, so this file knows none of them; the card catalogue's check reads the registered kinds. */
import type { Dashboard, DashboardDeps } from "./types";
import type { DashKind } from "../world/cardCatalog";

export type CreateDashboard = (root: HTMLElement, deps: DashboardDeps) => Dashboard;

const made = new Map<DashKind, CreateDashboard>();

export function registerDashboard(kind: DashKind, create: CreateDashboard) {
  if (made.has(kind)) throw new Error(`a dashboard is already registered for "${kind}"`);
  made.set(kind, create);
}

/** Throws for a kind that nobody registered; checkCatalog stops such a card before it ships. */
export function createDashboardFor(kind: DashKind, root: HTMLElement, deps: DashboardDeps): Dashboard {
  const create = made.get(kind);
  if (!create) throw new Error(`no dashboard is registered for "${kind}"`);
  return create(root, deps);
}

export const registeredKinds = (): DashKind[] => [...made.keys()];
