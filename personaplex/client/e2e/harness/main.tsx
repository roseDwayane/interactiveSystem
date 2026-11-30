/* Runs the real NexusShell, HUD and bus. vite.config.ts replaces only the three views that the
   shell shows: the home page, World and the dashboard. */
import "./recorder";
import { createRoot } from "react-dom/client";
import { NexusShell } from "../../src/nexus/NexusShell";

createRoot(document.getElementById("root") as HTMLElement).render(<NexusShell />);
