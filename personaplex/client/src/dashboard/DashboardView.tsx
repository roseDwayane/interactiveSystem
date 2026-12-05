/* React wrapper for the Assistant dashboard. The widget is picked by the opened card
   (card.dash.kind) from the registry: "hyperscan" → EyeGaze-Multimodal fusion replay, "system" →
   NEXUS's own state, read through the status port it is given, "loop" (the default) → the
   Closed-Loop Discovery loop. Loading this file registers all three. It is rebuilt only when the
   kind changes, paused when hidden. */
import { FC, useEffect, useRef } from "react";
import { createDashboard } from "./dashboard";
import type { Dashboard, DashHeader, SystemStatusReader } from "./types";
import { createHyperscanDashboard } from "./hyperscan/hyperscan";
import { createSystemDashboard } from "./system/systemDashboard";
import type { CardData, DashKind } from "../world/cardCatalog";
import { createDashboardFor, registerDashboard } from "./registry";
import "./dashboard.css";
import "./hyperscan/hyperscan.css";

registerDashboard("loop", createDashboard);
registerDashboard("hyperscan", createHyperscanDashboard);
registerDashboard("system", createSystemDashboard);

type Props = {
  active: boolean; card: CardData | null; dashRef: React.MutableRefObject<Dashboard | null>;
  systemStatus: SystemStatusReader;
};

const headerOf = (card: CardData): DashHeader => ({
  eyebrow: card.dash.eyebrow, title: card.title, sub: card.dash.sub, run: card.dash.run, system: card.dash.system,
  viewTitle: `${card.title} · LIVE`,
});

export const DashboardView: FC<Props> = ({ active, card, dashRef, systemStatus }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const kind: DashKind = card?.dash.kind ?? "loop";
  const activeRef = useRef(active); activeRef.current = active;
  const cardRef = useRef(card); cardRef.current = card;
  const statusRef = useRef(systemStatus); statusRef.current = systemStatus;

  useEffect(() => {
    if (!rootRef.current) return;
    const dash = createDashboardFor(kind, rootRef.current, { systemStatus: statusRef.current });
    dashRef.current = dash;
    if (cardRef.current) dash.setHeader(headerOf(cardRef.current));
    dash.setActive(activeRef.current);
    return () => { dash.dispose(); dashRef.current = null; };
  }, [kind]);

  useEffect(() => { if (card) dashRef.current?.setHeader(headerOf(card)); }, [card]);
  useEffect(() => { dashRef.current?.setActive(active); }, [active]);

  return <div id="dash" ref={rootRef} className={active ? "active" : ""} aria-hidden={!active} />;
};
