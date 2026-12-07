/* What each detail page of the HYPERSCANNING dashboard says, as text. A page is a row of blocks,
   and every block ends with where its numbers come from: REAL results (a run, how many samples,
   how they were split) or the trace that the dashboard replays, which is SYNTH or a REAL dyad.
   A block of the replay and a block of the packed results never share their numbers.
   Nothing here touches the page, so the tests can read the markup as it is. */
import { CLASS_COLORS, CLASS_SHORT, channelsOf, type HyperscanData } from "./data";
import { CELLS, type CellId } from "./cells";
import { bars, count, esc, figures, fixed, lines, pct, signed, table } from "./charts";
import { hasDetails, type Details, type DetailsState, type SectionName, type Source } from "./details";

export const PACK_COMMAND = "node tools/pack_hyperscan_details.mjs";

/** The four rules. RELIABLE and UNRELIABLE are memberships of a modality's entropy: they say how sure
    the encoder is, not whether it is right (✓ and ✗ mean right and wrong elsewhere on the pages). */
export const RULE_NAMES = [
  "R1 · GAZE RELIABLE · EEG UNRELIABLE", "R2 · GAZE UNRELIABLE · EEG RELIABLE", "R3 · BOTH RELIABLE", "R4 · BOTH UNRELIABLE",
];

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

/** "REAL · run · N 1 234 · SAMPLE-LEVEL SPLIT", then the files. */
export function realSource(source: Source): string {
  const parts = ["REAL", source.run.toUpperCase(), `N ${source.atMost ? "≤ " : ""}${count(source.n)}${source.nFrom === "accuracies" ? " FROM THE ACCURACIES" : ""}`];
  if (source.pairs !== undefined) parts.push(`${count(source.pairs)} PAIRS`);
  if (source.split) parts.push(`${source.split.toUpperCase()} SPLIT`);
  const more = source.files.length - FILES_SHOWN;
  const files = source.files.slice(0, FILES_SHOWN).join(" · ") + (more > 0 ? ` · + ${more} MORE FILES` : "");
  return `<footer class="d-src" data-kind="real"><b>${esc(parts.join(" · "))}</b><span>${esc(files)}</span></footer>`;
}

/** The replayed trace: synthetic, or a real dyad with its split; and which window when the block shows one. */
export function replaySource(trace: HyperscanData, window?: number): string {
  const windows = window === undefined ? `${count(trace.n)} WINDOWS` : `WINDOW ${window + 1} OF ${count(trace.n)}`;
  const real = trace.real;
  const parts = real
    ? ["REAL", "REPLAYED TRACE", `PAIR ${real.pair}`, windows, `${real.split.toUpperCase()} SPLIT`]
    : [trace.source.toUpperCase(), "REPLAYED TRACE", windows, "FUSION MATH REAL"];
  return `<footer class="d-src" data-kind="${real ? "real" : "synth"}"><b>${esc(parts.join(" · "))}</b><span>${esc(trace.file)}</span></footer>`;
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

/* ---------- the three pages that the replayed trace fills ---------- */

const f4 = (x: number) => x.toFixed(4);
const mark = (predicted: number, truth: number) => (predicted === truth ? "✓" : "✗");

const viewPage: View = ({ trace: d, window: w }) => {
  const truth = d.labels[w], name = (i: number) => d.classes[i].toUpperCase();
  const src = replaySource(d, w);
  const where = d.real && d.windowTrial
    ? figures([
      { label: "TRIAL", text: String(d.real.trials[d.windowTrial[w]]) },
      { label: "WINDOW IN THE TRIAL", text: `${d.windowTrial.slice(0, w + 1).filter((t) => t === d.windowTrial![w]).length} OF ${d.windowTrial.filter((t) => t === d.windowTrial![w]).length}` },
      { label: "VALIDATION SAMPLE", text: String(d.real.sampleIds[w]) },
    ])
    : "";
  const said = (key: "img" | "eeg" | "fused") => `${name(d.pred[key][w])} ${mark(d.pred[key][w], truth)}`;
  const hi = d.H.img[w], he = d.H.eeg[w];
  const verdict = where + figures([
    { label: "TRUTH", text: name(truth) }, { label: "GAZE SAID", text: said("img"), cls: "g" },
    { label: "EEG SAID", text: said("eeg"), cls: "c" }, { label: "FUSED SAID", text: said("fused"), cls: "f" },
  ]);
  const probabilities = table(["", ...d.classes.map((c) => c.toUpperCase())], (["img", "eeg", "fused"] as const).map((key) =>
    [{ img: "GAZE", eeg: "EEG", fused: "FUSED" }[key], ...d.prob[key][w].map((p) => ({ text: f4(p), shade: p }))]));
  const entropy = table(["", "H", "μ RELIABLE", "μ UNRELIABLE"], [
    ["GAZE", f4(hi), f4(d.mu.img_rel[w]), f4(d.mu.img_unrel[w])],
    ["EEG", f4(he), f4(d.mu.eeg_rel[w]), f4(d.mu.eeg_unrel[w])],
  ]) + figures([{ label: "ΔH · EEG − GAZE", text: signed(he - hi, 4) }, { label: "H MAX", text: f4(d.params.max_entropy) }]);
  const rules = table(["RULE", "FIRING", "α IF IT FIRED ALONE"], d.firing[w].map((v, i) => [RULE_NAMES[i], { text: f4(v), shade: v }, f4(d.params.consequents[i])]))
    + figures([{ label: "α · GAZE WEIGHT", text: f4(d.alpha[w]), cls: "f" }, { label: d.alpha[w] >= 0.5 ? "TRUSTING GAZE" : "TRUSTING EEG", text: pct(d.alpha[w] >= 0.5 ? d.alpha[w] : 1 - d.alpha[w], 0) }]);
  const channels = channelsOf(d);
  const ibs = bars(d.ibs[w].map((r, i) => ({ label: channels[i] ?? `CH ${i + 1}`, value: Math.abs(r), text: signed(r, 4), color: "var(--cyan)" })), 1);
  return block("VERDICT", verdict, src) + block("PROBABILITIES", probabilities, src) + block("ENTROPY → MEMBERSHIP", entropy, src)
    + block("RULES → α", rules, src) + block("INTER-BRAIN r · PER CHANNEL", ibs, src);
};

/** One line for an event, as the log on the page writes it. */
export function eventText(d: HyperscanData, w: number, kind: "phase" | "recovered", to?: number): string {
  const truth = d.labels[w];
  if (kind === "phase") return `PHASE → ${d.classes[to ?? truth].toUpperCase()}`;
  return `GAZE ${mark(d.pred.img[w], truth)} · EEG ${mark(d.pred.eeg[w], truth)} → FUSED ${mark(d.pred.fused[w], truth)} ${d.classes[truth].toUpperCase()}`;
}

const eventsPage: View = ({ trace: d }) => {
  const recovered = d.events.filter((e) => e.kind === "recovered").length;
  const head = figures([
    { label: "EVENTS", text: count(d.events.length) }, { label: "RECOVERED BY FUSION", text: count(recovered), cls: "f" },
    { label: "PHASE CHANGES", text: count(d.events.length - recovered) },
  ]);
  const list = `<ol class="d-events">${d.events.map((e) =>
    `<li><button type="button" class="${e.kind === "recovered" ? "rec" : "ph"}" data-jump="${e.w}"><span class="w">W ${String(e.w + 1).padStart(3, "0")}</span>`
    + `<span class="t">${esc(eventText(d, e.w, e.kind, e.to))}</span><span class="a">α ${fixed(d.alpha[e.w])}</span></button></li>`).join("")}</ol>`;
  return block("ALL EVENTS OF THE REPLAY", head + list, replaySource(d), "wide");
};

const TL = { w: 1500, h: 260, top: 14, bottom: 22 };

const timelinePage: View = (ctx) => {
  const d = ctx.trace, n = d.n;
  const tx = (w: number) => (w / n) * TL.w, ty = (a: number) => TL.top + (1 - a) * (TL.h - TL.top - TL.bottom);
  const curve = d.alpha.map((a, i) => `${tx(i + 0.5).toFixed(1)},${ty(a).toFixed(1)}`).join(" ");
  const svg = `<svg class="d-timeline" viewBox="0 0 ${TL.w} ${TL.h}" preserveAspectRatio="none">`
    + d.runs.map(([c, s, e]) => `<rect class="band" x="${tx(s).toFixed(1)}" y="0" width="${(tx(e) - tx(s)).toFixed(1)}" height="${TL.h - TL.bottom}" fill="${CLASS_COLORS[c]}"/>`
      + `<text x="${(tx(s) + 6).toFixed(1)}" y="${TL.h - 7}">${esc(CLASS_SHORT[c] ?? d.classes[c].toUpperCase())}</text>`).join("")
    + `<line class="mid" x1="0" y1="${ty(0.5)}" x2="${TL.w}" y2="${ty(0.5)}"/><polyline class="al" points="${curve}"/>`
    + d.events.filter((e) => e.kind === "recovered").map((e) => `<circle class="ev" cx="${tx(e.w + 0.5).toFixed(1)}" cy="${ty(d.alpha[e.w]).toFixed(1)}" r="3.5"/>`).join("")
    + `<line class="head" x1="${tx(ctx.window + 0.5).toFixed(1)}" y1="0" x2="${tx(ctx.window + 0.5).toFixed(1)}" y2="${TL.h - TL.bottom}"/>`
    + d.alpha.map((a, w) => `<rect class="hit" data-jump="${w}" x="${tx(w).toFixed(1)}" y="0" width="${(TL.w / n).toFixed(2)}" height="${TL.h - TL.bottom}"><title>${esc(`WINDOW ${w + 1} · α ${fixed(a)}`)}</title></rect>`).join("")
    + "</svg>";
  const replay = figures([
    { label: "MEAN α", text: fixed(d.alpha.reduce((a, b) => a + b, 0) / n, 3) }, { label: "STD", text: fixed(d.summary.alpha_std, 3) },
    { label: "RANGE", text: `${fixed(d.summary.alpha_min)} – ${fixed(d.summary.alpha_max)}` }, { label: "r(ΔH, α)", text: fixed(d.summary.corr_dh_alpha) },
  ]);
  const real = withResults(ctx, "defuzzify", (s) => block("α OVER THE REAL VALIDATION SAMPLES",
    figures([
      { label: "MEAN α", text: fixed(s.alpha.mean, 3) }, { label: "STD", text: fixed(s.alpha.std, 3) },
      { label: "RANGE", text: `${fixed(s.alpha.min)} – ${fixed(s.alpha.max)}` }, { label: "r(ΔH, α)", text: fixed(s.correlation.pearson) },
    ]) + lines([{ name: "SAMPLES PER BIN OF α", color: "var(--violet)", x: s.alpha.histogram.counts.map((_, i) => (s.alpha.histogram.edges[i] + s.alpha.histogram.edges[i + 1]) / 2), y: s.alpha.histogram.counts }],
      "α", "SAMPLES", { x: [0, 1] }, (v) => (Number.isInteger(v) ? count(v) : fixed(v))), realSource(s.source)));
  return block("α IN THE REPLAY · PICK A POINT TO GO THERE", svg + replay, replaySource(d), "wide") + real;
};

export const TRACE_VIEWS: Partial<Record<CellId, View>> = { view: viewPage, events: eventsPage, timeline: timelinePage };

/** The whole body of one detail page: what its cell is, then the blocks of its view (pages.ts). */
export function renderDetail(id: CellId, ctx: ViewContext, views: Partial<Record<CellId, View>>): string {
  return `<p class="d-about">${esc(ABOUT[id])}</p><div class="d-grid">${views[id]?.(ctx) ?? ""}</div>`;
}

export const titleOf = (id: CellId) => CELLS.find((cell) => cell.id === id)!.title;
