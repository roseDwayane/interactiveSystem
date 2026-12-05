/* Runs the real NexusShell, HUD and bus. vite.config.ts replaces only the three views that the
   shell shows: the home page, World and the dashboard. */
import "./recorder";
import { createRoot } from "react-dom/client";
import { NexusShell } from "../../src/nexus/NexusShell";

/* The dashboard is a stand-in here, so nothing reads the status; reading it would be a mistake. */
const noStatus = { read(): never { throw new Error("the recording page has no SYSTEM dashboard"); } };

createRoot(document.getElementById("root") as HTMLElement).render(<NexusShell systemStatus={noStatus} />);
