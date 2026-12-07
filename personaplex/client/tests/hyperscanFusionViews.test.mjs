/* Story H3: the nine pages of the fusion gate. Every number on them is one of the packed results,
   which here are the invented ones (30 samples) that tests/packHyperscanDetails.test.mjs packs. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { FIRST_PICKS, renderDetail } from "../src/dashboard/hyperscan/detailViews";
import { FUSION_VIEWS } from "../src/dashboard/hyperscan/fusionViews";
import { VIEWS } from "../src/dashboard/hyperscan/pages";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const details = json("../e2e/fixtures/hyperscan_details.json");
const trace = { ...json("../public/data/hyperscan.json"), file: "public/data/hyperscan.json", gazeU8: new Uint8Array(0), eegI8: new Int8Array(0) };
const page = (id, results = details) => renderDetail(id, { trace, window: 0, results, picks: FIRST_PICKS }, VIEWS);
/** The words of a page, block by block, without the markup and without the charts' own labels. */
const blocks = (html) => html.replace(/^<p class="d-about">[^<]*<\/p>/, "").split("</section>").slice(0, -1).map((block) => block.replace(/<svg[\s\S]*?<\/svg>/g, " [CHART] ").replace(/<footer[\s\S]*<\/footer>/, "")
  .replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim());
const sources = (html) => [...html.matchAll(/<footer class="d-src" data-kind="(\w+)"><b>([^<]*)<\/b>/g)].map(([, kind, label]) => `${kind}: ${label}`);
const FUSION = "real: REAL · MULTIMODAL_FUZZY_FUSION/FULL · N 30 · SAMPLE-LEVEL SPLIT";
const REPLAY = "synth: SYNTH · REPLAYED TRACE · 240 WINDOWS · FUSION MATH REAL";
const PAGES = ["accuracy", "phases", "calibrate", "entropy", "fuzzify", "rules", "defuzzify", "verdict", "fusion"];

test("the nine pages of the gate are the ones the dashboard shows", () => {
  expect(Object.keys(FUSION_VIEWS).sort()).toEqual([...PAGES].sort());
  for (const id of PAGES) expect(VIEWS[id], id).toBe(FUSION_VIEWS[id]);
});

describe("ACCURACY · GAZE, EEG AND FUSED", () => {
  const html = page("accuracy"), [accuracy, confusion, gain, oracle, fixed] = blocks(html);

  test("the three modalities and the fixed weight, on the same samples", () => {
    expect(accuracy).toContain("FUSED · ADAPTIVE α 86.7 % GAZE ONLY 76.7 % EEG ONLY 66.7 % FIXED α 0.5 83.3 %");
    expect(accuracy).toContain("ACCURACY PRECISION RECALL F1 FUSED · ADAPTIVE α 86.7 % 81.0 % 82.0 % 83.0 % GAZE ONLY 76.7 % 71.0 % 72.0 % 73.0 % EEG ONLY 66.7 % 61.0 % 62.0 % 63.0 % FIXED α 0.5 83.3 % 76.0 % 77.0 % 78.0 %");
    expect(html).toContain('style="--p:76.7%;--c:var(--pink)"');     // the bar of GAZE ONLY is as long as its accuracy
    // phase C: the split is said, and where the pseudo-dyad checks are; no number of another run is set beside these
    expect(accuracy).toContain("These come from a sample-level split: other windows of the same pairs are in training. "
      + "II · EEG ENCODER shows the pseudo-dyad checks, and what an EEG model does with whole pairs held out.");
  });

  test("the confusion matrix of the fused prediction", () => {
    expect(confusion).toBe("CONFUSION · FUSED TRUE ↓ · PREDICTED → SINGLE COMPETITION COOPERATION SINGLE 10 2 0 COMPETITION 0 8 1 COOPERATION 1 0 8");
  });

  test("the gain over the best single modality, in points", () => {
    expect(gain).toContain("METRIC FUSED BEST SINGLE GAIN ACCURACY 86.7 % 76.7 % +10.00 pp F1 83.0 % 73.0 % +10.00 pp");
  });

  test("what a perfect choice between the two would reach, and how the samples divide", () => {
    expect(oracle).toContain("90.0 % ORACLE ACCURACY 86.7 % FUSED BOTH RIGHT 16 ONLY GAZE RIGHT 7 ONLY EEG RIGHT 4 NEITHER RIGHT 3");
  });

  test("the adaptive weight against a fixed one, with its test", () => {
    expect(fixed).toBe("ADAPTIVE α AGAINST A FIXED α OF 0.5 86.7 % ADAPTIVE 83.3 % FIXED +3.33 pp DIFFERENCE p = 0.250 McNEMAR "
      + "Only the adaptive weight was right on 3 samples, only the fixed weight on 2. 95 % interval of the difference: −1.50 to +8.50 pp.");
  });

  test("a very small p is written with its exponent", () => {
    const small = structuredClone(details);
    small.sections.fusion.adaptiveVsFixed.p = 4.987984264648723e-8;
    expect(blocks(page("accuracy", small))[4]).toContain("p = 5.0e-8 McNEMAR");
  });

  test("all five blocks are real results of the fusion run", () => {
    expect(sources(html)).toEqual([FUSION, FUSION, FUSION, FUSION, FUSION]);
  });
});

describe("INTERACTION PHASES", () => {
  const html = page("phases"), [report, replay] = blocks(html);

  test("how well each state is named, and how many samples it has", () => {
    expect(report).toBe("HOW WELL THE FUSED MODEL NAMES EACH STATE STATE PRECISION RECALL F1 SAMPLES SINGLE 70.0 % 75.0 % 72.0 % 12 "
      + "COMPETITION 80.0 % 80.0 % 78.0 % 9 COOPERATION 90.0 % 85.0 % 84.0 % 9 SINGLE 12 SAMPLES COMPETITION 9 SAMPLES COOPERATION 9 SAMPLES");
  });

  test("the phases of the replay are the runs of the trace, in a block of their own", () => {
    expect(replay).toBe(`PHASES OF THE REPLAY PHASE WINDOWS LENGTH ${trace.runs.map(([c, s, e]) => `${trace.classes[c].toUpperCase()} ${s + 1} – ${e} ${e - s}`).join(" ")}`);
    expect(sources(html)).toEqual([FUSION, REPLAY]);
  });
});

describe("STEP 1 · CALIBRATE", () => {
  test("the learned temperatures, and beside them those of the replay", () => {
    const html = page("calibrate"), [learned, replay] = blocks(html);
    expect(learned).toContain("LEARNED TEMPERATURES 1.2500 τ GAZE 0.7500 τ EEG");
    expect(replay).toBe(`τ IN THE REPLAY ${trace.params.temp_img.toFixed(4)} τ GAZE ${trace.params.temp_eeg.toFixed(4)} τ EEG`);
    expect(sources(html)).toEqual([FUSION, REPLAY]);
  });
});

describe("STEP 2 · ENTROPY", () => {
  const html = page("entropy"), [histogram, byState] = blocks(html);

  test("how many samples fall in each range of H, for each encoder", () => {
    // invented: gaze is unsure (H 0.6) on the 7 samples it gets wrong and sure on the other 23; EEG is unsure
    // (H 0.7) on its 10 wrong ones and sure on 20, with H 0.03 + 0.002 for each sample number: 6 of them below 0.05
    const titles = [...html.matchAll(/<title>([^<]*)<\/title>/g)].map(([, title]) => title);
    expect(titles.filter((title) => !title.endsWith(" · 0"))).toEqual([
      "GAZE · 0.01–0.05 · 23", "GAZE · 0.60–0.80 · 7", "EEG · 0.01–0.05 · 6", "EEG · 0.05–0.10 · 14", "EEG · 0.60–0.80 · 10",
    ]);
    expect(titles.length).toBe(16);
    expect(histogram).toContain("1.0986 H MAX · ln 3");
  });

  test("the mean and spread of H in each state", () => {
    expect(byState).toBe("MEAN ± STD OF H · BY STATE STATE SAMPLES H GAZE H EEG SINGLE 12 0.110 ± 0.210 0.120 ± 0.220 "
      + "COMPETITION 9 0.120 ± 0.210 0.130 ± 0.220 COOPERATION 9 0.130 ± 0.210 0.140 ± 0.220");
    expect(sources(html)).toEqual([FUSION, FUSION]);
  });
});

describe("STEP 3 · FUZZIFY", () => {
  const html = page("fuzzify"), [curves, params, replay] = blocks(html);

  test("four learned curves, two for each modality", () => {
    expect(html.match(/<polyline class="ln"/g).length).toBe(2);
    expect(html.match(/<polyline class="ln dash"/g).length).toBe(2);
    expect(curves).toBe("LEARNED MEMBERSHIP CURVES [CHART] GAZE · RELIABLE GAZE · UNRELIABLE EEG · RELIABLE EEG · UNRELIABLE");
  });

  test("their centres and widths, and those of the replay apart", () => {
    expect(params).toBe("CENTRE AND WIDTH RELIABLE CENTRE RELIABLE σ UNRELIABLE CENTRE UNRELIABLE σ GAZE 0.0000 0.3000 0.8000 0.3500 EEG 0.0000 0.3300 0.9000 0.3200");
    const p = trace.params;
    expect(replay).toBe(`THE CURVES OF THE REPLAY RELIABLE σ UNRELIABLE CENTRE UNRELIABLE σ GAZE ${[p.s_rel_img, p.c_unr_img, p.s_unr_img].map((v) => v.toFixed(4)).join(" ")} `
      + `EEG ${[p.s_rel_eeg, p.c_unr_eeg, p.s_unr_eeg].map((v) => v.toFixed(4)).join(" ")}`);
    expect(sources(html)).toEqual([FUSION, FUSION, REPLAY]);
  });
});

describe("STEP 4 · RULES", () => {
  const html = page("rules"), [coverage, byState] = blocks(html);

  test("how often each rule is active, and where it is the strongest", () => {
    expect(coverage).toContain("R1 · GAZE RELIABLE · EEG UNRELIABLE 23.3 % · 7 R2 · GAZE UNRELIABLE · EEG RELIABLE 13.3 % · 4 R3 · BOTH RELIABLE 53.3 % · 16 R4 · BOTH UNRELIABLE 0.0 % · 0");
    expect(coverage).toContain("RULE ACTIVE SAMPLES MEAN FIRING MAX FIRING STRONGEST IN R1 · GAZE RELIABLE · EEG UNRELIABLE 7 0.2210 0.6860 7 R2 · GAZE UNRELIABLE · EEG RELIABLE 4 0.1135 0.5748 4 "
      + "R3 · BOTH RELIABLE 16 0.6123 0.9477 16 R4 · BOTH UNRELIABLE 0 0.0532 0.4200 3");
    expect(html).toContain('style="--p:53.3%"');
  });

  test("the mean firing of each rule in each state", () => {
    expect(byState).toBe("MEAN FIRING · BY STATE STATE R1 R2 R3 R4 SINGLE 0.2699 0.1231 0.5611 0.0459 COMPETITION 0.2168 0.1038 0.6215 0.0579 COOPERATION 0.1602 0.1104 0.6714 0.0581");
    expect(sources(html)).toEqual([FUSION, FUSION]);
  });
});

describe("STEP 5 · DEFUZZIFY", () => {
  const html = page("defuzzify"), [scatter, votes, alpha, byState] = blocks(html);

  test("one dot for each sample, amber where the fused model was wrong", () => {
    const dots = html.match(/<g class="dots">([\s\S]*?)<\/g>/)[1];
    expect(dots.match(/<circle/g).length).toBe(30);
    expect(dots.match(/fill:var\(--amber\)/g).length).toBe(4);
    expect(dots.match(/fill:var\(--violet\)/g).length).toBe(26);
    expect(scatter).toContain("+0.750 PEARSON r +0.650 SPEARMAN ρ");
    expect(html).toContain("ΔH · EEG − GAZE");
  });

  test("what each rule votes for", () => {
    expect(votes).toBe("WHAT EACH RULE VOTES FOR RULE β α IF IT FIRED ALONE R1 · GAZE RELIABLE · EEG UNRELIABLE +1.5000 0.8000 R2 · GAZE UNRELIABLE · EEG RELIABLE −1.5000 0.2000 "
      + "R3 · BOTH RELIABLE +0.2500 0.5600 R4 · BOTH UNRELIABLE +0.0000 0.5000");
  });

  test("α over all samples and in each state", () => {
    expect(alpha).toContain("α OVER ALL SAMPLES 0.550 MEAN α 0.050 STD 0.28 – 0.77 RANGE");
    expect(byState).toBe("α · BY STATE STATE MEAN ± STD MIN MAX SINGLE 0.510 ± 0.040 0.410 0.610 COMPETITION 0.520 ± 0.040 0.410 0.610 COOPERATION 0.530 ± 0.040 0.410 0.610");
    expect(sources(html)).toEqual([FUSION, FUSION, FUSION, FUSION]);
  });
});

describe("STEP 6 · VERDICT", () => {
  const html = page("verdict"), [did, wrong, first] = blocks(html);

  test("what the fusion did with each sample, in plain words", () => {
    expect(did).toBe("WHAT THE FUSION DID WITH EACH SAMPLE BOTH RIGHT → FUSED RIGHT 16 · 53.3 % ONLY GAZE RIGHT → FUSED RIGHT 6 · 20.0 % "
      + "ONLY EEG RIGHT → FUSED RIGHT 4 · 13.3 % BOTH WRONG → FUSED WRONG 3 · 10.0 % ONLY GAZE RIGHT → FUSED WRONG 1 · 3.3 %");
    expect(html.match(/--c:var\(--amber\)/g).length).toBe(2 + 2);   // the two kinds that end wrong, and the two kinds of failure
  });

  test("the kinds the invented results do not have are named too", () => {
    const more = structuredClone(details);
    more.sections.verdict.corrections = ["fusion_broke_img_correct", "fusion_broke_eeg_correct", "fusion_rescued_both_wrong", "something_new"].map((type) => ({ type, count: 1 }));
    expect(blocks(page("verdict", more))[0]).toBe("WHAT THE FUSION DID WITH EACH SAMPLE ONLY GAZE RIGHT → FUSED WRONG 1 · 3.3 % ONLY EEG RIGHT → FUSED WRONG 1 · 3.3 % "
      + "BOTH WRONG → FUSED RIGHT 1 · 3.3 % SOMETHING NEW 1 · 3.3 %");
  });

  test("the samples it got wrong, and the first of them", () => {
    expect(wrong).toBe("THE SAMPLES IT GOT WRONG 4 WRONG 13.3 % OF ALL SAMPLES BALANCED WRONG 2 HIGH CONFIDENCE WRONG 2");
    // sample 8: only gaze was right (H 0.028), EEG was unsure (H 0.7), so α leaned to gaze: 0.5 + 0.672 × 0.4
    expect(first).toBe("THE FIRST 4 OF THEM SAMPLE TRUTH FUSED SAID α H GAZE H EEG CONFIDENCE KIND 3 SINGLE COMPETITION 0.540 0.6000 0.7000 80.0 % HIGH CONFIDENCE WRONG "
      + "8 SINGLE COMPETITION 0.769 0.0280 0.7000 80.0 % BALANCED WRONG 13 COMPETITION COOPERATION 0.540 0.6000 0.7000 80.0 % HIGH CONFIDENCE WRONG "
      + "23 COOPERATION SINGLE 0.540 0.6000 0.7000 80.0 % BALANCED WRONG");
    expect(sources(html)).toEqual([FUSION, FUSION, FUSION]);
  });
});

describe("III · FUZZY FUSION", () => {
  const html = page("fusion"), [membership, rules, alpha, disturbed] = blocks(html);

  test("the gate at a glance, each part with the source of its own section", () => {
    expect(membership).toBe("MEMBERSHIP [CHART] GAZE · RELIABLE GAZE · UNRELIABLE EEG · RELIABLE EEG · UNRELIABLE");
    expect(rules).toBe("RULES · ACTIVE SAMPLES R1 · GAZE RELIABLE · EEG UNRELIABLE 23.3 % · 7 R2 · GAZE UNRELIABLE · EEG RELIABLE 13.3 % · 4 R3 · BOTH RELIABLE 53.3 % · 16 R4 · BOTH UNRELIABLE 0.0 % · 0");
    expect(alpha).toContain("α 0.550 MEAN α 0.050 STD 0.28 – 0.77 RANGE RULE β α IF IT FIRED ALONE R1 · GAZE RELIABLE · EEG UNRELIABLE +1.5000 0.8000");
  });

  test("the disturbances are on a subset, which the block and its source both say", () => {
    expect(disturbed).toBe("WHEN ONE INPUT IS DISTURBED Measured on a subset of 8 samples, so these accuracies and mean α are not to be set beside those over all samples. "
      + "DISTURBANCE ACCURACY BEFORE AFTER CHANGE MEAN α BEFORE AFTER CHANGE EEG NOISE σ 0.1 87.50 % 87.50 % +0.00 pp 0.5500 0.5600 +0.0100 "
      + "EEG NOISE σ 0.5 87.50 % 75.00 % −12.50 pp 0.5500 0.6000 +0.0500 GAZE BLUR 0.5 87.50 % 62.50 % −25.00 pp 0.5500 0.4500 −0.1000");
    expect(sources(html)).toEqual([FUSION, FUSION, FUSION, "real: REAL · MULTIMODAL_FUZZY_FUSION/FULL · N 8 · SAMPLE-LEVEL SPLIT"]);
  });

  test("a disturbance of another kind keeps its own name", () => {
    const more = structuredClone(details);
    more.sections.perturbation.conditions[0].name = "both_noise_0.2";
    more.sections.perturbation.conditions[1].name = "channel_drop_3";
    const text = blocks(page("fusion", more))[3];
    expect(text).toContain("BOTH · NOISE σ 0.2 87.50 %");
    expect(text).toContain("CHANNEL DROP 3 87.50 %");
  });
});

describe("without the packed results", () => {
  test.each([
    ["loading", "LOADING DETAIL DATA"],
    ["missing", "DETAIL DATA MISSING · run node tools/pack_hyperscan_details.mjs"],
    ["unreadable", "DETAIL DATA UNREADABLE · run node tools/pack_hyperscan_details.mjs again"],
  ])("every page says once that they are %s, and keeps what the replay gives it", (state, message) => {
    for (const id of PAGES) {
      const html = page(id, state);
      expect(html.match(/class="d-block d-wait"/g)?.length, id).toBe(1);
      expect(html, id).toContain(`<p>${message}</p>`);
      expect(html, id).not.toContain('data-kind="real"');
      expect(sources(html), id).toEqual(["phases", "calibrate", "fuzzify"].includes(id) ? [REPLAY] : []);
    }
  });
});

test("nothing from the file becomes markup", () => {
  const evil = JSON.parse(JSON.stringify(details).replace(/"Single"/g, '"<img src=x onerror=alert(1)>"').replace(/all_correct/g, "<script>alert(1)</script>")
    .replace(/eeg_noise_0\.1/g, "<b>bold</b>").replace(/multimodal_fuzzy_fusion\/full/g, "<i>run</i>").replace(/high_confidence_wrong/g, "<u>kind</u>"));
  for (const id of PAGES) {
    const html = page(id, evil);
    for (const tag of ["<img", "<script", "<b>bold", "<i>run", "<u>kind"]) expect(html, `${id}: ${tag}`).not.toContain(tag);
  }
});
