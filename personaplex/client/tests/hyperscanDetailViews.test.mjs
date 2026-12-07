/* What the detail pages say. The trace is the one the dashboard replays (public/data), and the
   results are the invented ones that tests/packHyperscanDetails.test.mjs packs. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { CELLS } from "../src/dashboard/hyperscan/cells";
import { FIRST_PICKS, PACK_COMMAND, block, eventText, realSource, renderDetail as render, replaySource, titleOf, withResults } from "../src/dashboard/hyperscan/detailViews";
import { VIEWS } from "../src/dashboard/hyperscan/pages";

/** A page as the dashboard shows it, unless a test gives its own views. */
const renderDetail = (id, ctx, views = VIEWS) => render(id, ctx, views);

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const details = json("../e2e/fixtures/hyperscan_details.json");
const trace = { ...json("../public/data/hyperscan.json"), file: "public/data/hyperscan.json", gazeU8: new Uint8Array(0), eegI8: new Int8Array(0) };
const context = (state = details, window = 0) => ({ trace, window, results: state, picks: FIRST_PICKS });
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("every page", () => {
  test.each(CELLS.map((cell) => cell.id))("%s starts by saying what its cell is", (id) => {
    const html = renderDetail(id, context(), {});
    expect(html).toMatch(/^<p class="d-about">[A-Z][^<]{40,}\.<\/p><div class="d-grid"><\/div>$/);
    expect(titleOf(id)).toBe(CELLS.find((cell) => cell.id === id).title);
  });

  test("no two pages say the same", () => {
    expect(new Set(CELLS.map((cell) => renderDetail(cell.id, context(), {}))).size).toBe(14);
  });

  test("a page shows the blocks of its view", () => {
    expect(renderDetail("gaze", context(), { gaze: () => "<section>one</section>" })).toContain('<div class="d-grid"><section>one</section></div>');
  });
});

describe("where a block's numbers come from", () => {
  test("real results name the run, the number of samples, the split and the files", () => {
    expect(text(realSource(details.sections.fusion.source))).toBe(
      "REAL · MULTIMODAL_FUZZY_FUSION/FULL · N 30 · SAMPLE-LEVEL SPLIT raw_result/fuzzy_fusion/01_core_metrics/confusion_matrix.csv · "
      + "raw_result/fuzzy_fusion/01_core_metrics/overall_metrics.csv · raw_result/fuzzy_fusion/06_modality_comparison/fusion_gain.csv · "
      + "raw_result/fuzzy_fusion/06_modality_comparison/modality_accuracy.csv · + 2 MORE FILES");
    expect(realSource(details.sections.fusion.source)).toContain('<footer class="d-src" data-kind="real">');
  });

  test("an evaluation that was not split by sample says how many pairs it had instead", () => {
    expect(text(realSource(details.sections.gaze.source))).toMatch(/^REAL · GAZE_EARLYFUSION\/CONCAT · N 12 · 2 PAIRS raw_result/);
  });

  test("a count that is only a limit is shown as one", () => {
    expect(text(realSource(details.sections.gradcam.source))).toMatch(/^REAL · DUALEEG\/OLD_EEG · N ≤ 5 · SAMPLE-LEVEL SPLIT /);
  });

  test("a large count is grouped, and a short list of files is shown whole", () => {
    expect(text(realSource({ kind: "real", run: "a/b", split: null, n: 1234, files: ["one.csv"] }))).toBe("REAL · A/B · N 1 234 one.csv");
  });

  test("the replayed trace is named as what it is", () => {
    expect(text(replaySource(trace))).toBe("SYNTH · REPLAYED TRACE · 240 WINDOWS · FUSION MATH REAL public/data/hyperscan.json");
    expect(text(replaySource(trace, 16))).toBe("SYNTH · REPLAYED TRACE · WINDOW 17 OF 240 · FUSION MATH REAL public/data/hyperscan.json");
    expect(replaySource(trace)).toContain('data-kind="synth"');
  });

  test("a block ends with its source", () => {
    expect(block("A <TITLE>", "<p>body</p>", "<footer>source</footer>", "wide"))
      .toBe('<section class="d-block wide"><h3>A &#60;TITLE&#62;</h3><p>body</p><footer>source</footer></section>');
  });
});

describe("a block that needs the packed results", () => {
  const written = (state) => withResults(context(state), "calibrate", (section) => `tau ${section.temperatures.img}`);

  test("shows them once they are here", () => {
    expect(written(details)).toBe("tau 1.25");
  });

  test.each([
    ["idle", "loading", "LOADING DETAIL DATA"],
    ["loading", "loading", "LOADING DETAIL DATA"],
    ["missing", "missing", `DETAIL DATA MISSING · run ${PACK_COMMAND}`],
    ["unreadable", "unreadable", `DETAIL DATA UNREADABLE · run ${PACK_COMMAND} again`],
  ])("says why not while they are %s", (state, shown, message) => {
    expect(written(state)).toBe(`<section class="d-block d-wait" data-state="${shown}"><p>${message}</p></section>`);
  });

  test("the command it names is the one that packs them", () => {
    expect(PACK_COMMAND).toBe("node tools/pack_hyperscan_details.mjs");
  });
});

/* ---- Story H5: the three pages that the replayed trace fills ---- */

const f4 = (x) => x.toFixed(4);
const signed4 = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(4)}`;
const blocks = (html) => html.match(/<section class="d-block[^"]*">/g) ?? [];
const sources = (html) => [...html.matchAll(/<footer class="d-src" data-kind="(\w+)"><b>([^<]*)<\/b>/g)].map(([, kind, label]) => `${kind}: ${label.replace(/&#\d+;/g, "'")}`);
const recovered = trace.events.find((event) => event.kind === "recovered");
const phase = trace.events.find((event) => event.kind === "phase");

describe("DYADIC SESSION · THIS WINDOW", () => {
  test.each([0, recovered.w, trace.n - 1])("shows every value of window %i as the trace has it", (w) => {
    const html = renderDetail("view", context(details, w));
    const shown = text(html);
    const name = (i) => trace.classes[i].toUpperCase();
    const mark = (key) => `${name(trace.pred[key][w])} ${trace.pred[key][w] === trace.labels[w] ? "✓" : "✗"}`;
    expect(shown).toContain(`${name(trace.labels[w])} TRUTH`);
    expect(shown).toContain(`${mark("img")} GAZE SAID`);
    expect(shown).toContain(`${mark("eeg")} EEG SAID`);
    expect(shown).toContain(`${mark("fused")} FUSED SAID`);
    for (const [label, key] of [["GAZE", "img"], ["EEG", "eeg"], ["FUSED", "fused"]]) expect(shown).toContain(`${label} ${trace.prob[key][w].map(f4).join(" ")}`);
    expect(shown).toContain(`GAZE ${f4(trace.H.img[w])} ${f4(trace.mu.img_rel[w])} ${f4(trace.mu.img_unrel[w])}`);
    expect(shown).toContain(`EEG ${f4(trace.H.eeg[w])} ${f4(trace.mu.eeg_rel[w])} ${f4(trace.mu.eeg_unrel[w])}`);
    expect(shown).toContain(`${signed4(trace.H.eeg[w] - trace.H.img[w])} ΔH · EEG − GAZE`);
    expect(shown).toContain(`${f4(trace.params.max_entropy)} H MAX`);
    trace.firing[w].forEach((value, i) => expect(shown).toContain(`${f4(value)} ${f4(trace.params.consequents[i])}`));
    expect(shown).toContain(`${f4(trace.alpha[w])} α · GAZE WEIGHT`);
    expect(shown).toContain(trace.alpha[w] >= 0.5 ? "TRUSTING GAZE" : "TRUSTING EEG");
    expect(trace.ibs[w].length).toBe(8);
    trace.ibs[w].forEach((r, i) => expect(shown).toContain(`${["FP1", "FP2", "F3", "F4", "C3", "C4", "P3", "P4"][i]} ${signed4(r)}`));
  });

  test("every block says that it is the replayed trace, and which window", () => {
    const html = renderDetail("view", context(details, 16));
    expect(blocks(html).length).toBe(5);
    expect(sources(html)).toEqual(Array.from({ length: 5 }, () => "synth: SYNTH · REPLAYED TRACE · WINDOW 17 OF 240 · FUSION MATH REAL"));
  });

  test("needs no packed results", () => {
    for (const state of ["idle", "loading", "missing", "unreadable"]) expect(renderDetail("view", context(state, 3))).toBe(renderDetail("view", context(details, 3)));
  });
});

describe("IV · EVENT LOG", () => {
  const html = renderDetail("events", context());

  test("lists every event of the replay, in order, each with the window it goes to", () => {
    const jumps = [...html.matchAll(/<button type="button" class="(rec|ph)" data-jump="(\d+)">/g)].map(([, kind, w]) => [kind, Number(w)]);
    expect(jumps).toEqual(trace.events.map((event) => [event.kind === "recovered" ? "rec" : "ph", event.w]));
    expect(jumps.length).toBeGreaterThan(7);        // the panel itself shows the last seven only
    const count = trace.events.filter((event) => event.kind === "recovered").length;
    expect(text(html)).toContain(`${trace.events.length} EVENTS ${count} RECOVERED BY FUSION ${trace.events.length - count} PHASE CHANGES`);
  });

  test("an event reads as it does in the panel's log", () => {
    const w = recovered.w, truth = trace.labels[w], ok = (key) => (trace.pred[key][w] === truth ? "✓" : "✗");
    expect(text(html)).toContain(`W ${String(w + 1).padStart(3, "0")} GAZE ${ok("img")} · EEG ${ok("eeg")} → FUSED ✓ ${trace.classes[truth].toUpperCase()} α ${trace.alpha[w].toFixed(2)}`);
    expect(text(html)).toContain(`W ${String(phase.w + 1).padStart(3, "0")} PHASE → ${trace.classes[phase.to].toUpperCase()} α ${trace.alpha[phase.w].toFixed(2)}`);
    expect(eventText(trace, phase.w, "phase", phase.to)).toBe(`PHASE → ${trace.classes[phase.to].toUpperCase()}`);
  });

  test("is one block of the replayed trace, whatever the state of the results", () => {
    expect(sources(html)).toEqual(["synth: SYNTH · REPLAYED TRACE · 240 WINDOWS · FUSION MATH REAL"]);
    expect(renderDetail("events", context("missing"))).toBe(html);
  });
});

describe("α · FUSION WEIGHT OVER TIME", () => {
  const html = renderDetail("timeline", context(details, 100));

  test("has one place to pick for every window, and marks the window that is on screen", () => {
    const hits = [...html.matchAll(/<rect class="hit" data-jump="(\d+)"/g)].map(([, w]) => Number(w));
    expect(hits).toEqual(Array.from({ length: trace.n }, (_, w) => w));
    expect(html).toContain("<title>WINDOW 101 · α " + trace.alpha[100].toFixed(2) + "</title>");
    expect(html.match(/<polyline class="al" points="([^"]*)"/)[1].split(" ").length).toBe(trace.n);
    const x = ((100.5 / trace.n) * 1500).toFixed(1);
    expect(html).toContain(`<line class="head" x1="${x}" y1="0" x2="${x}"`);
    expect(html.match(/<circle class="ev"/g).length).toBe(trace.events.filter((event) => event.kind === "recovered").length);
  });

  test("keeps the replay and the real results in blocks of their own", () => {
    expect(sources(html)).toEqual([
      "synth: SYNTH · REPLAYED TRACE · 240 WINDOWS · FUSION MATH REAL",
      "real: REAL · MULTIMODAL_FUZZY_FUSION/FULL · N 30 · SAMPLE-LEVEL SPLIT",
    ]);
    const [replay, real] = html.split('<section class="d-block">');
    expect(text(replay)).toContain(`${trace.summary.alpha_std.toFixed(3)} STD`);
    expect(text(replay)).toContain(`${trace.summary.corr_dh_alpha.toFixed(2)} r(ΔH, α)`);
    // the invented results: mean 0.55, std 0.05, α between 0.277 and 0.772, r 0.75 once ΔH is EEG − gaze
    expect(text(real)).toContain("α OVER THE REAL VALIDATION SAMPLES 0.550 MEAN α 0.050 STD 0.28 – 0.77 RANGE 0.75 r(ΔH, α)");
  });

  test.each([
    ["loading", "LOADING DETAIL DATA"],
    ["missing", "DETAIL DATA MISSING · run node tools/pack_hyperscan_details.mjs"],
    ["unreadable", "DETAIL DATA UNREADABLE · run node tools/pack_hyperscan_details.mjs again"],
  ])("still shows the replay while the results are %s", (state, message) => {
    const without = renderDetail("timeline", context(state, 100));
    expect(without.match(/<rect class="hit"/g).length).toBe(trace.n);
    expect(sources(without)).toEqual(["synth: SYNTH · REPLAYED TRACE · 240 WINDOWS · FUSION MATH REAL"]);
    expect(text(without)).toContain(message);
    expect(without).not.toContain('data-kind="real"');
  });
});

test("the three pages of the replay are the ones the dashboard shows", () => {
  expect(Object.keys(VIEWS)).toEqual(expect.arrayContaining(["view", "events", "timeline"]));
  for (const id of ["view", "events", "timeline"]) expect(renderDetail(id, context()), id).toContain('<section class="d-block');
});

/* ---- Phase B: a real trace is replayed ---- */

describe("when the replay is a real trace", () => {
  const real = { ...json("../e2e/fixtures/hyperscan_real.json"), file: "public/data/hyperscan_real.json", gazeU8: new Uint8Array(0), eegI8: new Int8Array(0) };
  const realContext = (w = 0) => ({ trace: real, window: w, results: details, picks: FIRST_PICKS });

  test("its blocks are REAL, and name the dyad, the split and the file", () => {
    expect(text(replaySource(real))).toBe("REAL · REPLAYED TRACE · PAIR 99 · 12 WINDOWS · SAMPLE-LEVEL SPLIT public/data/hyperscan_real.json");
    expect(text(replaySource(real, 5))).toBe("REAL · REPLAYED TRACE · PAIR 99 · WINDOW 6 OF 12 · SAMPLE-LEVEL SPLIT public/data/hyperscan_real.json");
    expect(replaySource(real)).toContain('data-kind="real"');
    expect(sources(renderDetail("view", realContext(5)))).toEqual(Array.from({ length: 5 }, () => "real: REAL · REPLAYED TRACE · PAIR 99 · WINDOW 6 OF 12 · SAMPLE-LEVEL SPLIT"));
  });

  test("THIS WINDOW says which trial and validation sample the window is", () => {
    // window 5 is the second of the four windows of trial 21, and validation sample 105
    expect(text(renderDetail("view", realContext(5)))).toContain("21 TRIAL 2 OF 4 WINDOW IN THE TRIAL 105 VALIDATION SAMPLE");
    expect(text(renderDetail("view", realContext(8)))).toContain("33 TRIAL 1 OF 4 WINDOW IN THE TRIAL 108 VALIDATION SAMPLE");
    expect(text(renderDetail("view", context(details, 5)))).not.toContain("VALIDATION SAMPLE");
  });

  test("THIS WINDOW lists all 32 channels by name", () => {
    const shown = text(renderDetail("view", realContext(8)));
    for (const name of ["FP1", "FZ", "TP10", "FP2"]) expect(shown).toContain(`${name} `);
    expect(renderDetail("view", realContext(8)).match(/<span>[A-Z0-9]+<\/span><i style="--p:/g).length).toBe(32);
  });
});
