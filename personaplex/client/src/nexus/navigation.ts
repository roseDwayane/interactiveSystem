/* Carries out what modeRules.ts decides, through the ports. */
import { CARDS, cardIndex, type CardData } from "../world/cardCatalog";
import { decideMode, type ModeAction } from "./modeRules";
import type {
  ActivityLog, HelpPanel, NavigationRepository, Scheduler, WorkViews, WorldControls,
} from "./ports";
import type { IdentityStatus, Intent, IntentSource, Mode } from "./types";

const OPEN_AFTER_FOCUS_MS = 350;   // World turns to the card first
const OPEN_ON_ARRIVAL_MS = 650;    // World appears first

export type NavigationPorts = {
  navigation: NavigationRepository;
  identityStatus(): IdentityStatus;
  views: WorkViews;
  log: ActivityLog;
  help: HelpPanel;
  scheduler: Pick<Scheduler, "schedule">;
  /** Navigation only asks: it never changes the identity. */
  requestGuest(): void;
};

export function createNavigation({ navigation, identityStatus, views, log, help, scheduler, requestGuest }: NavigationPorts) {
  /* Show the card, save it together with the mode, then log the new mode. Assistant always has an
     opened card. Opening the same card again still shows and saves it. */
  function moveTo(mode: Mode, card?: CardData) {
    // read before saving: the repository returns the state itself
    const { mode: from, openedCard } = navigation.get();
    if (card) views.showCard(card);
    if (card || mode !== from) navigation.save({ mode, openedCard: card ? card.title : openedCard });
    if (mode !== from) log.write("MODE", `${from} → ${mode}`.toUpperCase(), true);
  }

  function perform(action: ModeAction, world: WorldControls | null) {
    // the one shown now, which may have replaced another
    const dashboard = views.dashboard();
    switch (action.kind) {
      case "needWorld": case "showCard": return;   // see handle()
      case "refuse": return log.write("GATE", "IDENTITY REQUIRED · 說出你的名字，或按 G 以訪客進入", true);
      case "focusCard": return world?.focus(cardIndex(action.card));
      case "focusCardQuietly": return world?.focus(cardIndex(action.card), { quiet: true });
      case "openFocused": return world?.open();
      // Nothing cancels these two, and they use the World from when the intent arrived.
      case "openAfterFocus":
        scheduler.schedule(() => world?.open(), OPEN_AFTER_FOCUS_MS);
        return;
      case "openOnArrival":
        scheduler.schedule(() => { world?.focus(cardIndex(action.card), { quiet: true }); world?.open(); }, OPEN_ON_ARRIVAL_MS);
        return;
      case "worldNext": return world?.next();
      case "worldPrev": return world?.prev();
      case "dashboardNext": return dashboard?.next();
      case "dashboardPrev": return dashboard?.prev();
      case "pause": case "togglePause":
        dashboard?.[action.kind]();
        return log.write("DASH", dashboard?.paused ? "PAUSED" : "RUNNING", false);
      case "resume":
        dashboard?.resume();
        return log.write("DASH", "RUNNING", false);
      case "requestGuest": return requestGuest();
      case "toggleHelp": return help.toggle();
    }
  }

  return {
    handle(intent: Intent, source: IntentSource) {
      /* A page that the dashboard has open on top of itself is closed first. The rules never see
         the dashboard, so this is asked here; with no such page, `back` is what it always was. */
      if (intent.kind === "back" && navigation.get().mode === "assistant" && views.dashboard()?.closeDetail?.()) {
        return log.write("DASH", "DETAIL CLOSED", false);
      }
      /* A page, named by voice or picked by a gesture, opens only on the dashboard on screen. Opening
         the page that is already open leaves it open. */
      if (intent.kind === "open" && intent.page !== undefined) {
        // the speech was already shown as a command, so say why nothing happens
        if (navigation.get().mode !== "assistant") return log.write("DASH", `PAGE ${intent.page.toUpperCase()} · ONLY IN ASSISTANT`, false);
        const opened = views.dashboard()?.openDetail?.(intent.page) ?? false;
        return log.write("DASH", opened ? `DETAIL ${intent.page.toUpperCase()}` : `NO PAGE ${intent.page.toUpperCase()} HERE`, false);
      }
      const world = views.world();
      const { mode, actions } = decideMode(navigation.get().mode, identityStatus(), intent, source);
      if (!world && actions.some(({ kind }) => kind === "needWorld")) return;
      const shown = actions.find((action) => action.kind === "showCard");
      moveTo(mode, shown && CARDS[cardIndex(shown.card)]);
      for (const action of actions) perform(action, world);
    },

    /** World has opened a card. This is not an intent, so it does not depend on the identity. */
    openCard(card: CardData) { moveTo("assistant", card); },
  };
}
