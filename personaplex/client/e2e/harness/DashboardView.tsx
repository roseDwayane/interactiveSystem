/* Stands in for the dashboard view and records what the shell asks the dashboard to do. */
import { useEffect, useRef, type MutableRefObject } from "react";
import { hasDashboard, mount, record, view } from "./recorder";
import type { Action } from "./types";

type Dashboard = {
  setActive(on: boolean): void;
  pause(): void; resume(): void; togglePause(): boolean; readonly paused: boolean;
  next(): void; prev(): void;
};
type Props = { active: boolean; card: { title: string } | null; dashRef: MutableRefObject<Dashboard | null> };

/* Like all three real dashboards, it plays again each time it is shown, but hiding it, or showing it
   when it is already shown, does not change whether it is paused. */
function createDashboard(name: Action["target"]): Dashboard {
  let shown = false, paused = false;
  return {
    setActive(on) {
      if (on === shown) return;
      shown = on;
      if (on) paused = false;
    },
    pause() { record(name, "pause"); paused = true; },
    resume() { record(name, "resume"); paused = false; },
    togglePause() { record(name, "togglePause"); paused = !paused; return paused; },
    get paused() { return paused; },
    next: () => record(name, "next"),
    prev: () => record(name, "prev"),
  };
}

export const DashboardView = ({ active, card, dashRef }: Props) => {
  const activeNow = useRef(active);
  activeNow.current = active;
  useEffect(() => { view.shownCard = card?.title ?? null; }, [card]);
  useEffect(() => {
    // the real view makes a new dashboard like this when a card needs another kind
    const show = (name: Action["target"]) => {
      const dashboard = createDashboard(name);
      dashboard.setActive(activeNow.current);
      dashRef.current = view.dashboard = dashboard;
    };
    if (hasDashboard) {
      show("dashboard");
      view.replaceDashboard = () => show("dashboard-2");
    }
    const unmount = mount("DashboardView");
    return () => { unmount(); dashRef.current = null; view.dashboard = null; view.replaceDashboard = null; };
  }, [dashRef]);
  useEffect(() => { dashRef.current?.setActive(active); }, [active, dashRef]);
  return null;
};
