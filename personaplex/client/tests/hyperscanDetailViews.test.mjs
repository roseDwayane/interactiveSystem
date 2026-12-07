/* What the detail pages say. The trace is the one the dashboard replays (public/data), and the
   results are the invented ones that tests/packHyperscanDetails.test.mjs packs. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { CELLS } from "../src/dashboard/hyperscan/cells";
import { FIRST_PICKS, PACK_COMMAND, block, realSource, renderDetail, synthSource, titleOf, withResults } from "../src/dashboard/hyperscan/detailViews";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const details = json("../e2e/fixtures/hyperscan_details.json");
const trace = { ...json("../public/data/hyperscan.json"), gazeU8: new Uint8Array(0), eegI8: new Int8Array(0) };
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
    expect(text(realSource({ kind: "real", run: "a/b", split: null, n: 4465, files: ["one.csv"] }))).toBe("REAL · A/B · N 4 465 one.csv");
  });

  test("the replayed trace is named as what it is", () => {
    expect(text(synthSource(trace))).toBe("SYNTH · REPLAYED TRACE · 240 WINDOWS · FUSION MATH REAL public/data/hyperscan.json");
    expect(text(synthSource(trace, 16))).toBe("SYNTH · REPLAYED TRACE · WINDOW 17 OF 240 · FUSION MATH REAL public/data/hyperscan.json");
    expect(synthSource(trace)).toContain('data-kind="synth"');
  });

  test("a block ends with its source", () => {
    expect(block("A <TITLE>", "<p>body</p>", "<footer>source</footer>", "wide"))
      .toBe('<section class="d-block wide"><h3>A &#60;TITLE&#62;</h3><p>body</p><footer>source</footer></section>');
  });
});

describe("a block that needs the packed results", () => {
  const render = (state) => withResults(context(state), "calibrate", (section) => `tau ${section.temperatures.img}`);

  test("shows them once they are here", () => {
    expect(render(details)).toBe("tau 1.25");
  });

  test.each([
    ["idle", "loading", "LOADING DETAIL DATA"],
    ["loading", "loading", "LOADING DETAIL DATA"],
    ["missing", "missing", `DETAIL DATA MISSING · run ${PACK_COMMAND}`],
    ["unreadable", "unreadable", `DETAIL DATA UNREADABLE · run ${PACK_COMMAND} again`],
  ])("says why not while they are %s", (state, shown, message) => {
    expect(render(state)).toBe(`<section class="d-block d-wait" data-state="${shown}"><p>${message}</p></section>`);
  });

  test("the command it names is the one that packs them", () => {
    expect(PACK_COMMAND).toBe("node tools/pack_hyperscan_details.mjs");
  });
});
