/* The SYSTEM recording page (Story 9): the real shell, HUD, DashboardView and SYSTEM dashboard, with
   stand-ins only for the home page and World. Its status port cannot be read until a test says so,
   which no real page can arrange: the shell is given the port through the same required prop as on
   the real page. The port counts its reads, so a test can see when the dashboard stops reading. */
import { view } from "../recorder";
import { createRoot } from "react-dom/client";
import { nexusBus } from "../../../src/nexus/bus";
import { NexusShell } from "../../../src/nexus/NexusShell";
import { CARDS } from "../../../src/world/cardCatalog";
import type { SystemPage } from "../types";

let readable: boolean | "wrong" = false, reads = 0;
const status = {
  read() {
    reads++;
    if (!readable) throw new Error("the status cannot be read here");
    // a reader with a mistake: no error, but not a status either
    if (readable === "wrong") return { mode: nexusBus.get().mode, camera: undefined } as never;
    return { mode: nexusBus.get().mode, camera: "off", speech: "unsupported", connection: "connected" } as const;
  },
};

(window as typeof window & { __system: SystemPage }).__system = {
  enterWorldAsGuest() {
    nexusBus.emitIntent({ kind: "guest" }, "ui");
    nexusBus.emitIntent({ kind: "enter_world" }, "ui");
  },
  // World's callback when it has finished opening a card, with the real SYSTEM card
  openSystem() {
    const card = CARDS.find(({ title }) => title === "SYSTEM");
    if (!view.onOpen || !card) throw new Error("World cannot open SYSTEM");
    view.onOpen(card as unknown as Parameters<NonNullable<typeof view.onOpen>>[0]);
  },
  openOther() {
    const card = CARDS.find(({ title }) => title === "PROJECTS");
    if (!view.onOpen || !card) throw new Error("World cannot open PROJECTS");
    view.onOpen(card as unknown as Parameters<NonNullable<typeof view.onOpen>>[0]);
  },
  mode: () => nexusBus.get().mode,
  setReadable(on) { readable = on; },
  reads: () => reads,
};

createRoot(document.getElementById("root") as HTMLElement).render(<NexusShell systemStatus={status} />);
