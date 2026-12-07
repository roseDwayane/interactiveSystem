/* What each intent means in each mode. These rules only decide: they never see World, the
   dashboard or a clock. navigation.ts carries out what they return.

   Identity comes first. An unknown identity stops only enter_world, open_card, and open in
   Embodied, and decides whether guest asks for anything. Everything else is allowed, even going
   back to World. A card that is not in the catalog does nothing. Whether World exists is checked
   last, by navigation.ts, when a result has `needWorld`. */
import { CARDS, cardIndex } from "../world/cardCatalog";
import type { IdentityStatus, Intent, IntentSource, Mode } from "./types";

/** `card` is always a title from the catalog. */
export type ModeAction =
  | { kind: "refuse" }                              // identity required
  | { kind: "needWorld" }                           // without World, do nothing at all
  | { kind: "showCard"; card: string }              // on the dashboard, and save it
  | { kind: "focusCard"; card: string }
  | { kind: "focusCardQuietly"; card: string }
  | { kind: "openFocused" }
  | { kind: "openAfterFocus" }                      // once the card has been focused
  | { kind: "openOnArrival"; card: string }         // focus and open, once World is shown
  | { kind: "worldNext" } | { kind: "worldPrev" }
  | { kind: "dashboardNext" } | { kind: "dashboardPrev" }
  | { kind: "pause" } | { kind: "togglePause" } | { kind: "resume" }
  | { kind: "requestGuest" }
  | { kind: "toggleHelp" };

/** The next mode, which may be the same one, and what to do, in order. */
export type ModeResult = { mode: Mode; actions: ModeAction[] };

export function decideMode(mode: Mode, identity: IdentityStatus, intent: Intent, source: IntentSource): ModeResult {
  const stay = (...actions: ModeAction[]): ModeResult => ({ mode, actions });
  const to = (next: Mode, ...actions: ModeAction[]): ModeResult => ({ mode: next, actions });
  const unknown = identity === "unknown";

  switch (intent.kind) {
    case "enter_world":
      return unknown ? stay({ kind: "refuse" }) : to("world");
    case "open_card": {
      if (unknown) return stay({ kind: "refuse" });
      const card = titleOf(intent.card);
      if (card === null) return stay();
      if (mode === "assistant") return stay({ kind: "needWorld" }, { kind: "showCard", card }, { kind: "focusCardQuietly", card });
      if (mode === "world") return stay({ kind: "needWorld" }, { kind: "focusCard", card }, { kind: "openAfterFocus" });
      return to("world", { kind: "needWorld" }, { kind: "openOnArrival", card });
    }
    case "focus_card": {
      const card = titleOf(intent.card);
      if (card === null) return stay();
      if (mode === "world") return stay({ kind: "focusCard", card });
      if (mode === "assistant") return stay({ kind: "showCard", card }, { kind: "focusCardQuietly", card });
      return stay();
    }
    case "next":
      if (mode === "world") return stay({ kind: "worldNext" });
      return mode === "assistant" ? stay({ kind: "dashboardNext" }) : stay();
    case "prev":
      if (mode === "world") return stay({ kind: "worldPrev" });
      return mode === "assistant" ? stay({ kind: "dashboardPrev" }) : stay();
    case "open":
      // a page belongs to the dashboard, and navigation asks the dashboard: the rules do nothing with it
      if (intent.page !== undefined) return stay();
      if (mode === "embodied") return unknown ? stay({ kind: "refuse" }) : to("world");
      return mode === "world" ? stay({ kind: "openFocused" }) : stay();
    case "back":
      return to(mode === "assistant" ? "world" : "embodied");
    case "home":
      return to("embodied");
    case "pause":
      if (mode !== "assistant") return stay();
      return stay({ kind: source === "gesture" ? "togglePause" : "pause" });
    case "resume":
      return mode === "assistant" ? stay({ kind: "resume" }) : stay();
    case "guest":
      return unknown ? stay({ kind: "requestGuest" }) : stay();
    case "show_help":
      return stay({ kind: "toggleHelp" });
  }
}

function titleOf(name: string): string | null {
  const index = cardIndex(name);
  return index < 0 ? null : CARDS[index].title;
}
