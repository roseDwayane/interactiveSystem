/* What each detail page of the HYPERSCANNING dashboard says, as text. A page is a row of blocks,
   and every block ends with where its numbers come from: REAL results (a run, how many samples,
   how they were split) or the SYNTH trace that the dashboard replays. The two never share a block.
   Nothing here touches the page, so the tests can read the markup as it is. */
import type { HyperscanData } from "./data";
import { CELLS, type CellId } from "./cells";
import { count, esc } from "./charts";
import { hasDetails, type Details, type DetailsState, type SectionName, type Source } from "./details";

export const PACK_COMMAND = "node tools/pack_hyperscan_details.mjs";

/** What the user has picked inside a page; it stays while the dashboard is open. */
export type Picks = { ibsClass: number; ibsBand: string; ibsMeasure: string };
export const FIRST_PICKS: Picks = { ibsClass: 0, ibsBand: "alpha", ibsMeasure: "PLV" };

export type ViewContext = { trace: HyperscanData; window: number; results: DetailsState; picks: Picks };
export type View = (ctx: ViewContext) => string;

const ABOUT: Record<CellId, string> = {
  phases: "The three interaction states that the model tells apart, and how the replay moves through them.",
  accuracy: "How often each modality, and the fusion of the two, names the right state.",
  calibrate: "Each encoder's logits are divided by a learned temperature τ first, so that its confidence can be compared with the other's.",
  entropy: "The Shannon entropy H of each calibrated prediction: near 0 the encoder is sure, near ln 3 it is guessing.",
  fuzzify: "Each entropy becomes two memberships, RELIABLE and UNRELIABLE, through Gaussian curves whose centre and width are learned.",
  rules: "Four rules combine the memberships of the two modalities. A rule fires with the product of its two memberships.",
  defuzzify: "The firing strengths weigh four learned consequents into one number, α: the share of the decision that gaze gets.",
  verdict: "The fused prediction is α × gaze + (1 − α) × EEG. This is where fusion helps, and where it fails.",
  gaze: "A vision transformer reads the two players' gaze heat maps as one image (early fusion).",
  eeg: "A dual-brain transformer reads both EEG recordings, together with tokens of inter-brain synchrony.",
  view: "Every value of the window that is on screen now.",
  fusion: "The whole gate at a glance: memberships, rules and α, and what happens when one input is disturbed.",
  events: "Every moment of the replay where the phase changed, or where fusion fixed a wrong modality. Pick one to go there.",
  timeline: "The weight α for every window of the replay. Pick a point on the curve to go there.",
};

/* ---------- blocks and their sources ---------- */

const FILES_SHOWN = 4;

/** "REAL · run · N 4 465 · SAMPLE-LEVEL SPLIT", then the files. */
export function realSource(source: Source): string {
  const parts = ["REAL", source.run.toUpperCase(), `N ${source.atMost ? "≤ " : ""}${count(source.n)}`];
  if (source.pairs !== undefined) parts.push(`${count(source.pairs)} PAIRS`);
  if (source.split) parts.push(`${source.split.toUpperCase()} SPLIT`);
  const more = source.files.length - FILES_SHOWN;
  const files = source.files.slice(0, FILES_SHOWN).join(" · ") + (more > 0 ? ` · + ${more} MORE FILES` : "");
  return `<footer class="d-src" data-kind="real"><b>${esc(parts.join(" · "))}</b><span>${esc(files)}</span></footer>`;
}

/** The replayed trace: its source name, and which window when the block shows one. */
export function synthSource(trace: HyperscanData, window?: number): string {
  const parts = [trace.source.toUpperCase(), "REPLAYED TRACE", window === undefined ? `${count(trace.n)} WINDOWS` : `WINDOW ${window + 1} OF ${count(trace.n)}`, "FUSION MATH REAL"];
  return `<footer class="d-src" data-kind="synth"><b>${esc(parts.join(" · "))}</b><span>public/data/hyperscan.json</span></footer>`;
}

export const block = (title: string, body: string, source: string, cls = "") =>
  `<section class="d-block${cls ? ` ${cls}` : ""}"><h3>${esc(title)}</h3>${body}${source}</section>`;

const WAITING: Record<Exclude<DetailsState, Details>, string> = {
  idle: "LOADING DETAIL DATA",
  loading: "LOADING DETAIL DATA",
  missing: `DETAIL DATA MISSING · run ${PACK_COMMAND}`,
  unreadable: `DETAIL DATA UNREADABLE · run ${PACK_COMMAND} again`,
};

/** The blocks that need the packed results, or one block saying why they are not here. */
export function withResults<K extends SectionName>(ctx: ViewContext, name: K, render: (section: Details["sections"][K], details: Details) => string): string {
  if (hasDetails(ctx.results)) return render(ctx.results.sections[name], ctx.results);
  return `<section class="d-block d-wait" data-state="${ctx.results === "idle" ? "loading" : ctx.results}"><p>${esc(WAITING[ctx.results])}</p></section>`;
}

/* ---------- the pages ---------- */

/** Filled by the stories that follow: until then a page says only what its cell is. */
export const VIEWS: Partial<Record<CellId, View>> = {};

/** The whole body of one detail page. */
export function renderDetail(id: CellId, ctx: ViewContext, views: Partial<Record<CellId, View>> = VIEWS): string {
  return `<p class="d-about">${esc(ABOUT[id])}</p><div class="d-grid">${views[id]?.(ctx) ?? ""}</div>`;
}

export const titleOf = (id: CellId) => CELLS.find((cell) => cell.id === id)!.title;
