/* The detail pages of the HYPERSCANNING dashboard, on the page: which cells open one, the mouse
   and the keys, and loading the packed results the first time a page is opened. cells.ts decides
   when the replay stops and starts again; detailViews.ts writes what a page says.

   A page can be open while: the replay runs or is paused; the results are loading, missing or
   unreadable; the help panel or the command box is in use; the user pauses, resumes or steps with
   the keys, the voice or a gesture. The cells are marked only once the trace is on the page, so
   no page opens while the dashboard is still loading or has no WebGL. Hiding the dashboard closes
   the page without starting the replay, and disposing it stops everything. */
import {
  CELLS, CLOSED, cellIndex, isCellId, mustPause, mustResume, neighbour, opened, userTookOver,
  type CellId, type DetailState,
} from "./cells";
import type { HyperscanData } from "./data";
import { FIRST_PICKS, renderDetail, titleOf, type Picks } from "./detailViews";
import { readDetails, type DetailsState } from "./details";

export const DETAILS_URL = "/data/hyperscan_details.json";

/** What the layer needs from the dashboard. `pause` and `resume` move the replay itself; they are
    not the user's own pause. */
export type DetailHooks = {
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
<section class="d-page" role="dialog" aria-modal="true" aria-labelledby="hs-detail-title" tabindex="-1">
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

  const cellOf = (id: CellId) => stage.querySelector<HTMLElement>(`[data-cell="${id}"]`);

  function render(keepScroll = false) {
    const trace = hooks.trace();
    if (state.open === null || !trace) return;
    const scroll = body.scrollTop;
    part("dIndex").textContent = `${String(cellIndex(state.open) + 1).padStart(2, "0")} / ${CELLS.length}`;
    part("dTitle").textContent = titleOf(state.open);
    layer.dataset.page = state.open;
    body.innerHTML = renderDetail(state.open, { trace, window: hooks.window(), results, picks });
    body.scrollTop = keepScroll ? scroll : 0;
  }

  /* Asked for once, the first time any page opens. Whatever goes wrong, the pages that only
     need the replayed trace still work. */
  function load() {
    if (results !== "idle") return;
    results = "loading";
    fetch(DETAILS_URL, { cache: "no-store" })
      .then((response) => (response.ok ? response.text().then(readDetails) : "missing"), () => "missing" as const)
      .then((read) => { if (disposed) return; results = read; render(true); });
  }

  function mark(open: CellId | null) {
    for (const cell of stage.querySelectorAll("[data-cell]")) {
      const on = (cell as HTMLElement).dataset.cell === open;
      cell.classList.toggle("d-open", on);
      cell.setAttribute("aria-expanded", String(on));
    }
  }

  function show(id: CellId) {
    if (!enabled || disposed || !hooks.trace()) return;
    const paused = hooks.paused();
    if (mustPause(state, paused)) hooks.pause();
    state = opened(state, id, paused);
    layer.hidden = false;
    stage.classList.add("has-detail");
    mark(id);
    load();
    render();
    page.focus({ preventScroll: true });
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
    if (restart && focused) cellOf(was)?.focus({ preventScroll: true });
    return true;
  }

  function onClick(event: MouseEvent) {
    const target = event.target as Element;
    if (target.closest("[data-close]")) { close(); return; }
    const jump = target.closest<HTMLElement | SVGElement>("[data-jump]");
    if (jump) { close(); hooks.jumpTo(Number(jump.dataset.jump)); return; }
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
    if (cell && isCellId(cell.dataset.cell)) show(cell.dataset.cell);
  }

  /* The shell takes Enter for itself and cancels what the key would do, so a cell or a button
     that has the focus is pressed here, and the shell never sees that key. */
  function onKey(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const pressed = target.matches("[data-cell]") || (target.matches("button") && target.closest(".detail") !== null);
    if (!pressed) return;
    event.preventDefault();
    event.stopPropagation();
    target.click();
  }

  stage.addEventListener("click", onClick);
  stage.addEventListener("keydown", onKey);

  return {
    get open() { return state.open; },
    enable() {
      if (disposed) return;
      for (const { id, title } of CELLS) {
        const cell = stage.querySelector<HTMLElement>(SELECTORS[id]);
        if (!cell) continue;
        cell.dataset.cell = id;
        cell.tabIndex = 0;
        cell.setAttribute("role", "button");
        cell.setAttribute("aria-haspopup", "dialog");
        cell.setAttribute("aria-expanded", "false");
        cell.setAttribute("aria-label", `${title} · details`);
      }
      enabled = true;
    },
    show,
    close: () => close(),
    step(by) {
      const next = neighbour(state, by);
      if (next === null) return false;
      show(next);
      return true;
    },
    userPausedOrResumed() { state = userTookOver(state); },
    windowChanged() { if (state.open === "view") render(true); },
    reset() { close(false); },
    dispose() {
      disposed = true;
      close(false);
      stage.removeEventListener("click", onClick);
      stage.removeEventListener("keydown", onKey);
      layer.remove();
    },
  };
}
