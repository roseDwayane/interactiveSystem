/* The detail pages of the HYPERSCANNING dashboard, on the page: which cells open one, the mouse
   and the keys, and loading the packed results the first time a page is opened. cells.ts decides
   when the replay stops and starts again; the views that pages.ts lists write what a page says.

   A page can be open while: the replay runs or is paused; the results are loading, missing or
   unreadable; the help panel or the command box is in use; the user pauses, resumes or steps with
   the keys, the voice or a gesture. The cells are marked only once the trace is on the page, so
   no page opens while the dashboard is still loading or has no WebGL. Hiding the dashboard closes
   the page without starting the replay and gives up the focus, and a hidden dashboard opens
   nothing and takes no key. Disposing it stops everything.

   Only a click or a key on a cell moves the focus into the page: stepping to a neighbour, which
   the command box, the voice or a gesture can also ask for, leaves the focus where it is. */
import {
  CELLS, CLOSED, cellIndex, isCellId, mustPause, mustResume, neighbour, opened, userTookOver,
  type CellId, type DetailState,
} from "./cells";
import type { HyperscanData } from "./data";
import { FIRST_PICKS, renderDetail, titleOf, type Picks } from "./detailViews";
import { hasDetails, readDetails, type DetailsState } from "./details";
import { VIEWS } from "./pages";

export const DETAILS_URL = "/data/hyperscan_details.json";

/** What the layer needs from the dashboard. `pause` and `resume` move the replay itself; they are
    not the user's own pause. */
export type DetailHooks = {
  /** Whether the dashboard is the one on screen. */
  active(): boolean;
  trace(): HyperscanData | null;
  window(): number;
  paused(): boolean;
  pause(): void;
  resume(): void;
  jumpTo(window: number): void;
};

export type DetailLayer = {
  readonly open: CellId | null;
  /** Marks the cells, once the page behind them is built. */
  enable(): void;
  show(id: CellId): void;
  /** Opens a page that the voice or a gesture named, without taking the focus, or leaves it open
      if it is. False when no page can open now. */
  reach(id: CellId): boolean;
  /** False when no page was open. */
  close(): boolean;
  /** To the next or the previous cell's page. False when no page is open. */
  step(by: number): boolean;
  /** The user paused or resumed: closing no longer changes that. */
  userPausedOrResumed(): void;
  /** The replay reached another window. */
  windowChanged(): void;
  /** Closes without starting the replay: the dashboard is being hidden. */
  reset(): void;
  dispose(): void;
};

const step = (place: number) => `.steps > .hstep:nth-child(${place})`;
const SELECTORS: Record<CellId, string> = {
  phases: ".phase-band",
  accuracy: ".hdr-meta",
  calibrate: step(1), entropy: step(2), fuzzify: step(3), rules: step(4), defuzzify: step(5), verdict: step(6),
  gaze: ".main > .col:not(.r) > .panel:nth-child(1)",
  eeg: ".main > .col:not(.r) > .panel:nth-child(2)",
  view: ".main > .panel.view",
  fusion: ".main > .col.r > .panel:nth-child(1)",
  events: ".main > .col.r > .panel:nth-child(2)",
  timeline: ".panel.tl",
};

const TEMPLATE = `
<div class="d-back" data-close></div>
<section class="d-page" role="dialog" aria-labelledby="hs-detail-title" tabindex="-1">
  <header>
    <span class="d-index" data-el="dIndex"></span>
    <h2 id="hs-detail-title" data-el="dTitle"></h2>
    <span class="d-keys">← → OTHER CELLS · ESC CLOSE</span>
    <button type="button" class="d-close" data-close aria-label="Close details">✕</button>
  </header>
  <div class="d-body" data-el="dBody"></div>
</section>`;

export function createDetailLayer(stage: HTMLElement, hooks: DetailHooks): DetailLayer {
  const layer = document.createElement("div");
  layer.className = "detail";
  layer.dataset.el = "detail";
  layer.hidden = true;
  layer.innerHTML = TEMPLATE;
  stage.appendChild(layer);
  const page = layer.querySelector(".d-page") as HTMLElement;
  const part = (name: string) => layer.querySelector(`[data-el="${name}"]`) as HTMLElement;
  const body = part("dBody");

  let state: DetailState = CLOSED;
  let results: DetailsState = "idle";
  let picks: Picks = FIRST_PICKS;
  let enabled = false, disposed = false;
  let closedWhileHeld = false;   // see onHeldKey
  const view = stage.ownerDocument.defaultView;

  const cellOf = (id: CellId) => stage.querySelector<HTMLElement>(`[data-cell="${id}"]`);

  function render(keepScroll = false) {
    const trace = hooks.trace();
    if (state.open === null || !trace) return;
    const scroll = body.scrollTop;
    part("dIndex").textContent = `${String(cellIndex(state.open) + 1).padStart(2, "0")} / ${CELLS.length}`;
    part("dTitle").textContent = titleOf(state.open);
    layer.dataset.page = state.open;
    body.innerHTML = written(state.open, trace);
    body.scrollTop = keepScroll ? scroll : 0;
  }

  /* readDetails checks the outside of the file only. Results that a page cannot use after all
     are unreadable from then on, for every page; nothing a page does may stop the replay. */
  function written(id: CellId, trace: HyperscanData): string {
    for (;;) {
      try { return renderDetail(id, { trace, window: hooks.window(), results, picks }, VIEWS); } catch (error) {
        console.error("hyperscan detail page failed", error);
        if (!hasDetails(results)) return "";
        results = "unreadable";
      }
    }
  }

  /* Asked for once, the first time any page opens. Whatever goes wrong, the pages that only
     need the replayed trace still work. */
  function load() {
    if (results !== "idle") return;
    results = "loading";
    fetch(DETAILS_URL, { cache: "no-store" })
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => (text === null ? "missing" : readDetails(text)), () => "missing" as const)
      .then((read) => { if (disposed) return; results = read; render(true); });
  }

  function mark(open: CellId | null) {
    for (const cell of stage.querySelectorAll("[data-cell]")) {
      const on = (cell as HTMLElement).dataset.cell === open;
      cell.classList.toggle("d-open", on);
    }
  }

  const canOpen = () => enabled && !disposed && hooks.active() && hooks.trace() !== null;

  function show(id: CellId, takeFocus = false) {
    if (!canOpen()) return;
    const paused = hooks.paused();
    if (mustPause(state, paused)) hooks.pause();
    state = opened(state, id, paused);
    layer.hidden = false;
    stage.classList.add("has-detail");
    mark(id);
    load();
    render();
    if (takeFocus) page.focus({ preventScroll: true });
  }

  function close(restart = true): boolean {
    const was = state.open;
    if (was === null) return false;
    const focused = layer.contains(layer.ownerDocument.activeElement);
    if (restart && mustResume(state, hooks.paused())) hooks.resume();
    state = CLOSED;
    layer.hidden = true;
    stage.classList.remove("has-detail");
    body.innerHTML = "";
    mark(null);
    closedWhileHeld = restart;
    if (restart && focused) cellOf(was)?.focus({ preventScroll: true });
    return true;
  }

  function onClick(event: MouseEvent) {
    const target = event.target as Element;
    if (target.closest("[data-close]")) { close(); return; }
    const jump = target.closest<HTMLElement | SVGElement>("[data-jump]");
    if (jump) {
      const to = Number(jump.dataset.jump), trace = hooks.trace();
      close();
      if (trace && Number.isInteger(to) && to >= 0 && to < trace.n) hooks.jumpTo(to);
      return;
    }
    const pick = target.closest<HTMLElement>("[data-pick]");
    if (pick) {
      const [key, value] = (pick.dataset.pick ?? "").split(":");
      if (key === "ibsClass") picks = { ...picks, ibsClass: Number(value) };
      else if (key === "ibsBand" || key === "ibsMeasure") picks = { ...picks, [key]: value };
      render(true);
      return;
    }
    if (target.closest(".detail")) return;
    const cell = target.closest<HTMLElement>("[data-cell]");
    if (cell && isCellId(cell.dataset.cell)) show(cell.dataset.cell, true);
  }

  /* The shell takes Enter for itself and cancels what the key would do, so a cell or a button
     that has the focus is pressed here, and the shell never sees that key. A key that is held
     down presses once: otherwise ✕ would close the page and the next repeat open it again. */
  function onKey(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.metaKey || event.ctrlKey || event.altKey || !hooks.active()) return;
    const target = event.target as HTMLElement;
    const pressed = target.matches("[data-cell]") || (target.matches("button") && target.closest(".detail") !== null);
    if (!pressed) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) target.click();
  }

  /* The shell acts again each time a held key repeats. Escape or Backspace that has just closed a
     page would then go on to leave Assistant, and then World. So after a page closes, the repeats
     of those two keys are kept from the shell until any key is pressed or released anew. */
  function onHeldKey(event: KeyboardEvent) {
    if (event.type === "keyup" || !event.repeat) { closedWhileHeld = false; return; }
    if (!closedWhileHeld || (event.key !== "Escape" && event.key !== "Backspace")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  stage.addEventListener("click", onClick);
  stage.addEventListener("keydown", onKey);
  view?.addEventListener("keydown", onHeldKey, true);
  view?.addEventListener("keyup", onHeldKey, true);

  return {
    get open() { return state.open; },
    enable() {
      if (disposed) return;
      for (const { id, title } of CELLS) {
        const cell = stage.querySelector<HTMLElement>(SELECTORS[id]);
        if (!cell) continue;
        cell.dataset.cell = id;
        cell.tabIndex = 0;
        // a group, not a button: what the cell shows stays readable, and Enter opens its page
        cell.setAttribute("role", "group");
        cell.setAttribute("aria-label", `${title} · press Enter for details`);
      }
      enabled = true;
    },
    show: (id) => show(id, true),
    reach(id) {
      if (!canOpen()) return false;
      if (state.open !== id) show(id);
      return true;
    },
    close: () => close(),
    step(by) {
      const next = neighbour(state, by);
      if (next === null) return false;
      show(next);
      return true;
    },
    userPausedOrResumed() { state = userTookOver(state); },
    windowChanged() { if (state.open === "view") render(true); },
    reset() {
      close(false);
      // a cell that kept the focus would still take Enter while the dashboard is hidden
      const focused = stage.ownerDocument.activeElement;
      if (focused instanceof HTMLElement && stage.contains(focused)) focused.blur();
    },
    dispose() {
      disposed = true;
      close(false);
      stage.removeEventListener("click", onClick);
      stage.removeEventListener("keydown", onKey);
      view?.removeEventListener("keydown", onHeldKey, true);
      view?.removeEventListener("keyup", onHeldKey, true);
      layer.remove();
    },
  };
}
