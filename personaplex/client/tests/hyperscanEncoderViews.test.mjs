/* Story H4: the pages of the two encoders. Each was evaluated on its own, so every block names its
   own source. The results are the invented ones that tests/packHyperscanDetails.test.mjs packs. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { FIRST_PICKS, renderDetail } from "../src/dashboard/hyperscan/detailViews";
import { ENCODER_VIEWS } from "../src/dashboard/hyperscan/encoderViews";
import { VIEWS } from "../src/dashboard/hyperscan/pages";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const details = json("../e2e/fixtures/hyperscan_details.json");
const trace = { ...json("../public/data/hyperscan.json"), file: "public/data/hyperscan.json", gazeU8: new Uint8Array(0), eegI8: new Int8Array(0) };
const page = (id, results = details, picks = FIRST_PICKS) => renderDetail(id, { trace, window: 0, results, picks }, VIEWS);
const blocks = (html) => html.replace(/^<p class="d-about">[^<]*<\/p>/, "").split("</section>").slice(0, -1).map((block) => block.replace(/<svg[\s\S]*?<\/svg>/g, " [CHART] ").replace(/<footer[\s\S]*<\/footer>/, "")
  .replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim());
const sources = (html) => [...html.matchAll(/<footer class="d-src" data-kind="(\w+)"><b>([^<]*)<\/b>/g)].map(([, kind, label]) => `${kind}: ${label}`);
const titles = (html) => [...html.matchAll(/<title>([^<]*)<\/title>/g)].map(([, title]) => title);
const GAZE = "real: REAL · GAZE_EARLYFUSION/CONCAT · N 12 · 2 PAIRS";
const EEG = "real: REAL · DUALEEG/OLD_EEG · N 31 · SAMPLE-LEVEL SPLIT";

test("the two pages are the ones the dashboard shows", () => {
  expect(Object.keys(ENCODER_VIEWS)).toEqual(["gaze", "eeg"]);
  expect([VIEWS.gaze, VIEWS.eeg]).toEqual([ENCODER_VIEWS.gaze, ENCODER_VIEWS.eeg]);
});

describe("I · GAZE ENCODER", () => {
  const html = page("gaze"), [models, confusion, pairs, roc, tsne, entropy] = blocks(html);

  test("says that this is another evaluation than the fusion run's", () => {
    expect(models).toContain("Evaluated on 12 samples from 2 pairs. The page shows Early (Concat). This is not the GAZE ONLY figure of the fusion run, which was measured on other samples.");
  });

  test("compares the nine models, and marks the one the page shows", () => {
    expect(models).toContain("MODEL ACCURACY PRECISION RECALL F1 EARLY (ADD) 50.0 % 47.0 % 48.0 % 47.5 % EARLY (CONCAT) 75.0 % 72.0 % 73.0 % 72.5 % EARLY (MULTIPLY) 54.0 %");
    expect(models).toContain("LATE FUSION (SUBTRACT) 66.0 % 63.0 % 64.0 % 63.5 %");
    expect(html.match(/<td class="best">([^<]*)<\/td>/g)).toEqual(['<td class="best">EARLY (CONCAT)</td>']);
    expect(html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1].match(/<tr>/g).length).toBe(9);
  });

  test("its confusion matrix and its accuracy in each pair, by pair number only", () => {
    expect(confusion).toBe("CONFUSION · EARLY (CONCAT) TRUE ↓ · PREDICTED → SINGLE COMPETITION COOPERATION SINGLE 3 1 0 COMPETITION 0 3 1 COOPERATION 1 0 3");
    expect(pairs).toBe("ACCURACY · BY PAIR PAIR 91 85.7 % · 6 / 7 PAIR 92 60.0 % · 3 / 5");
  });

  test("a ROC curve for each state, with its area", () => {
    expect(roc).toBe("ROC · EACH STATE AGAINST THE OTHER TWO [CHART] SINGLE · AUC 0.700 COMPETITION · AUC 0.750 COOPERATION · AUC 0.800");
  });

  test("one dot for each sample in the t-SNE, coloured by its state", () => {
    const dots = html.match(/<g class="dots">([\s\S]*?)<\/g>/)[1];
    expect(dots.match(/<circle/g).length).toBe(12);
    for (const colour of ["#5d9dff", "#ffb347", "#59e0a8"]) expect(dots.match(new RegExp(`fill:${colour}`, "g")).length).toBe(4);
    expect(tsne).toBe("t-SNE OF THE ENCODER'S FEATURES · ONE DOT PER SAMPLE [CHART] SINGLE COMPETITION COOPERATION");
  });

  test("the entropy of the gaze maps is of other recordings, and says so", () => {
    expect(entropy).toBe("SPATIAL ENTROPY OF THE GAZE MAPS · BY CONDITION CONDITION RECORDINGS MEAN ± STD SINGLE 40 20.000 ± 0.500 COMPETITION 30 20.250 ± 0.500 COOPERATION 20 20.500 ± 0.500");
    expect(sources(html)).toEqual([GAZE, GAZE, GAZE, GAZE, GAZE, "real: REAL · ENTROPY_ANALYSIS · N 90"]);
  });
});

describe("II · EEG ENCODER", () => {
  const html = page("eeg"), [own, ibs, byBand, gradcam, entropy] = blocks(html);

  test("the encoder on its own", () => {
    // 20 right out of 31: another number of samples than the fusion run's 30
    expect(own).toBe("THE EEG ENCODER ON ITS OWN This is the EEG encoder's own run, not the EEG ONLY figure of the fusion run. "
      + "64.5 % ACCURACY 61.0 % PRECISION 62.0 % RECALL 63.0 % F1 TRUE ↓ · PREDICTED → SINGLE COMPETITION COOPERATION SINGLE 9 1 2 COMPETITION 1 5 3 COOPERATION 2 2 6");
  });

  test("the synchrony matrix that is picked first, with every value as the file has it", () => {
    expect(ibs).toContain("INTER-BRAIN SYNCHRONY · PLV · ROWS: PLAYER A'S CHANNELS · COLUMNS: PLAYER B'S");
    expect(ibs).toContain("0.106000 SMALLEST 0.107000 LARGEST 0.106500 MEAN");
    expect(titles(html).filter((title) => title.startsWith("A "))).toEqual([
      "A Fp1 · B Fp1 · 0.106000", "A Fp1 · B PZ · 0.106125", "A Fp1 · B Cz · 0.106250",
      "A PZ · B Fp1 · 0.106375", "A PZ · B PZ · 0.106500", "A PZ · B Cz · 0.106625",
      "A Cz · B Fp1 · 0.106750", "A Cz · B PZ · 0.106875", "A Cz · B Cz · 0.107000",
    ]);
  });

  test("a button for every state, band and measure, with the picked ones pressed", () => {
    const picks = [...html.matchAll(/<button type="button" data-pick="([^"]*)" aria-pressed="(true|false)">([^<]*)<\/button>/g)].map(([, pick, pressed, label]) => [pick, pressed, label]);
    expect(picks.map(([pick]) => pick)).toEqual([
      "ibsClass:0", "ibsClass:1", "ibsClass:2",
      "ibsBand:broadband", "ibsBand:delta", "ibsBand:theta", "ibsBand:alpha", "ibsBand:beta", "ibsBand:gamma",
      "ibsMeasure:PLV", "ibsMeasure:PLI", "ibsMeasure:wPLI", "ibsMeasure:Coherence", "ibsMeasure:Power_Corr", "ibsMeasure:Phase_Diff", "ibsMeasure:Time_Corr",
    ]);
    expect(picks.filter(([, pressed]) => pressed === "true").map(([pick]) => pick)).toEqual(["ibsClass:0", "ibsBand:alpha", "ibsMeasure:PLV"]);
    expect(picks.find(([pick]) => pick === "ibsMeasure:Power_Corr")[2]).toBe("POWER CORR");
  });

  test("another pick shows that matrix, and the band table follows the measure", () => {
    const other = page("eeg", details, { ibsClass: 2, ibsBand: "gamma", ibsMeasure: "Phase_Diff" });
    expect(titles(other).filter((title) => title.startsWith("A "))[8]).toBe("A Cz · B Cz · 0.212500");
    const [, drawn, table] = blocks(other);
    expect(drawn).toContain("INTER-BRAIN SYNCHRONY · PHASE DIFF ·");
    expect(drawn).toContain("0.132500 SMALLEST 0.212500 LARGEST 0.172500 MEAN");
    expect(table).toContain("PHASE DIFF · MEAN OVER ALL PAIRS OF CHANNELS BAND SINGLE COMPETITION COOPERATION BROADBAND 0.142500 0.152500 0.162500");
  });

  test("a measure with one value for every pair of channels is said, not drawn", () => {
    const uniform = page("eeg", details, { ibsClass: 1, ibsBand: "theta", ibsMeasure: "Coherence" });
    expect(blocks(uniform)[1]).toContain("EVERY PAIR OF CHANNELS HAS THE SAME VALUE, 0.115500 · THERE IS NO PATTERN TO DRAW");
    expect(uniform).not.toContain('class="d-heat"');
    expect(blocks(uniform)[2]).toContain("THETA 0.105500 0.115500 0.125500");
  });

  test("a pick that the file does not have falls back to the first, and a matrix that is gone is said to be", () => {
    const html = page("eeg", details, { ibsClass: 9, ibsBand: "mu", ibsMeasure: "none" });
    expect(blocks(html)[1]).toContain("INTER-BRAIN SYNCHRONY · PLV ·");
    expect(html).toContain('data-pick="ibsBand:broadband" aria-pressed="true"');
    const gone = structuredClone(details);
    delete gone.sections.eeg.ibs.matrices["Single|alpha|PLV"];
    expect(blocks(page("eeg", gone))[1]).toContain("THIS MATRIX IS NOT IN THE FILE");
    expect(blocks(page("eeg", gone))[2]).toContain("ALPHA — 0.116500 0.126500");
  });

  test("the mean of each band for the picked measure", () => {
    expect(byBand).toBe("PLV · MEAN OVER ALL PAIRS OF CHANNELS BAND SINGLE COMPETITION COOPERATION BROADBAND 0.100500 0.110500 0.120500 DELTA 0.102500 0.112500 0.122500 "
      + "THETA 0.104500 0.114500 0.124500 ALPHA 0.106500 0.116500 0.126500 BETA 0.108500 0.118500 0.128500 GAMMA 0.110500 0.120500 0.130500");
  });

  test("Grad-CAM keeps its small numbers readable, and says that its count is only a limit", () => {
    expect(gradcam).toContain("BAND SINGLE COMPETITION COOPERATION DELTA 1.00e-4 1.10e-4 1.20e-4 THETA 2.00e-4 2.10e-4 2.20e-4");
    expect(gradcam).toContain("GAMMA 5.00e-4 5.10e-4 5.20e-4 [CHART] SINGLE COMPETITION COOPERATION");
    expect(sources(html)[3]).toBe("real: REAL · DUALEEG/OLD_EEG · N ≤ 5 · SAMPLE-LEVEL SPLIT");
  });

  test("the axes of the Grad-CAM chart are readable whatever the size of the values", () => {
    const ticks = (results) => {
      const chart = page("eeg", results).split("GRAD-CAM · WHERE THE ENCODER LOOKS")[1].match(/<svg class="d-chart"[\s\S]*?<\/svg>/)[0];
      // the x ticks lie under the axis, the y ticks left of it (x = 39)
      const at = (pattern) => [...chart.matchAll(pattern)].map(([, text]) => text);
      return { x: at(/<text x="[^"]*" y="206" text-anchor="[^"]*">([^<]*)<\/text>/g), y: at(/<text x="39" y="[^"]*" text-anchor="end">([^<]*)<\/text>/g) };
    };
    // the invented values are near 1e-4; the frequencies are whole numbers
    expect(ticks(details)).toEqual({ x: ["0", "30"], y: ["2.00e-4", "8.40e-4"] });
    const larger = structuredClone(details);
    larger.sections.gradcam.byFrequency.values = [[0.12, 0.42, 0.3, 0.2], [0.13, 0.4, 0.3, 0.2], [0.14, 0.41, 0.3, 0.2]];
    expect(ticks(larger)).toEqual({ x: ["0", "30"], y: ["0.1200", "0.4200"] });
  });

  test("the entropy of the recordings, by condition and by channel", () => {
    expect(entropy).toBe("ENTROPY OF THE EEG RECORDINGS · BY CONDITION CONDITION RECORDINGS MEAN ± STD SINGLE 2 5.500 ± 0.250 COMPETITION 2 5.750 ± 0.300 COOPERATION 2 6.000 ± 0.350 "
      + "CHANNEL SINGLE COMPETITION COOPERATION FP1 5.2500 6.2500 7.2500 PZ 4.2500 5.2500 6.2500 CZ 3.2500 4.2500 5.2500");
  });

  test("its sources: the encoder's run, the limited Grad-CAM, the recordings, then the pseudo-dyad checks", () => {
    expect(sources(html)).toEqual([EEG, EEG, EEG, "real: REAL · DUALEEG/OLD_EEG · N ≤ 5 · SAMPLE-LEVEL SPLIT", "real: REAL · ENTROPY_ANALYSIS · N 6",
      EEG, `${EEG.replace("N 31", "N 31 · 2 PAIRS")}`, "real: REAL · DUALEEG/SPLIT_PAIR · N 40 FROM THE ACCURACIES · PAIR-LEVEL SPLIT",
      `${EEG.replace("N 31", "N 31 · 2 PAIRS")}`, "real: REAL · PSEUDO_DYAD_BOOTSTRAP · N 12 · SAMPLE-LEVEL SPLIT"]);
  });

  test("nothing from the failed run is shown", () => {
    expect(html).not.toMatch(/FREQUENCY SENSITIVITY|MASKED/i);
    expect(JSON.stringify(details.sections.eeg.source.files)).not.toMatch(/outputs\/|frequency_sensitivity/);
  });
});

/* Phase C: is it the interaction, or who the players are? Every seed is shown, and each block names
   its run; the pair-level model is another one, and its count comes from its accuracies. */
describe("II · EEG ENCODER · the pseudo-dyad checks", () => {
  const html = page("eeg"), [sample, identity, pair, measures, raw] = blocks(html).slice(5);

  test("come after the encoder's own blocks, under a heading of their own", () => {
    expect(blocks(html)).toHaveLength(10);
    expect(sample).toMatch(/^IS IT THE INTERACTION, OR WHO THE PLAYERS ARE\? · PSEUDO-DYAD CHECKS REAL PARTNER AGAINST A PSEUDO PARTNER · THE MODEL OF THIS PAGE /);
  });

  test("the model of this page with a pseudo partner: every seed, its test, and how many are significant alone", () => {
    expect(sample).toContain("64.5 % REAL PARTNER 58.1 % ± 4.6 PSEUDO PARTNER · MEAN ± STD OF 5 SEEDS +0.0 pp … +12.9 pp DROP · SMALLEST TO LARGEST 33.3 % CHANCE");
    expect(sample).toContain("SEED PSEUDO PARTNER DROP ONLY REAL RIGHT ONLY PSEUDO RIGHT McNEMAR p 95 % INTERVAL OF THE DROP BOOTSTRAP p "
      + "42 54.8 % +9.7 pp 5 2 0.030 +4.7 pp … +15.7 pp 0.020 43 61.3 % +3.2 pp 3 2 0.400 −2.8 pp … +10.2 pp 0.300 "
      + "44 58.1 % +6.5 pp 4 2 0.200 −0.5 pp … +14.5 pp 0.150 45 51.6 % +12.9 pp 6 2 0.010 +4.9 pp … +21.9 pp 0.008 "
      + "46 64.5 % +0.0 pp 2 2 1.000 −9.0 pp … +10.0 pp 0.600");
    expect(sample).toContain("2 of 5 seeds are significant on their own (McNEMAR p below 0.05). The IBS head, which sees only the 42 synchrony tokens: "
      + "67.7 % with the real partner, 54.8 % ± 4.6 with a pseudo partner.");
    expect([...html.matchAll(/<td class="num best">([^<]*)<\/td>/g)].map(([, p]) => p).slice(0, 2)).toEqual(["0.030", "0.010"]);
  });

  test("what the features tell: the state and the pair, each against its chance", () => {
    expect(identity).toBe("WHICH PAIR IS IT? · WHAT THE MODEL'S FEATURES HOLD Linear probes on the frozen features of the model of this page, for every validation sample: "
      + "one tells the state, one tells which of the 2 pairs it is. 58.0 % STATE TOLD · CHANCE 33.3 % 81.0 % PAIR TOLD · CHANCE 50.0 % "
      + "MEAN DISTANCE BETWEEN FEATURES DISTANCE SAME PAIR · OTHER STATE 0.620 SAME STATE · OTHER PAIR 0.400 RATIO 1.55");
  });

  test("the model held out by pair says that it is another model, and where its count comes from", () => {
    expect(pair).toContain("It is not the model of this page.");
    expect(pair).toContain("40.0 % REAL PARTNER 32.5 % ± 3.5 PSEUDO PARTNER · MEAN ± STD OF 5 SEEDS +7.5 pp DROP 33.3 % CHANCE "
      + "SEED PSEUDO PARTNER IBS HEAD · PSEUDO PARTNER 42 35.0 % 32.5 % 43 30.0 % 37.5 % 44 37.5 % 30.0 % 45 32.5 % 35.0 % 46 27.5 % 42.5 %");
    expect(pair).toContain("The IBS head: 45.0 % with the real partner, 35.5 % ± 4.3 with a pseudo partner.");
  });

  test("each measure left out changes the IBS head and the pair identity by the file's amounts, with the sign of the change", () => {
    expect(measures).toContain("67.7 % IBS HEAD · ALL 42 TOKENS 77.0 % PAIR TOLD FROM THE TOKENS · CHANCE 50.0 % "
      + "MEASURE LEFT OUT IBS HEAD CHANGE PAIR TOLD CHANGE PLV 67.54 % −0.2 pp 76.00 % −1.0 pp PLI 67.84 % +0.1 pp 74.00 % −3.0 pp "
      + "WPLI 67.34 % −0.4 pp 79.00 % +2.0 pp COHERENCE 67.74 % +0.0 pp 76.50 % −0.5 pp POWER CORR 67.04 % −0.7 pp 75.00 % −2.0 pp "
      + "PHASE DIFF 67.44 % −0.3 pp 77.00 % +0.0 pp TIME CORR 67.94 % +0.2 pp 75.50 % −1.5 pp");
  });

  test("raw synchrony: 42 rows band by band, the significant ones marked, and the other reductions", () => {
    expect(raw).toContain("The first window of each of 12 validation trials");
    expect(raw).toContain("corrected for the 42 tests (Benjamini–Hochberg). 2 OF 42 SIGNIFICANT AFTER CORRECTION d +0.900 LARGEST EFFECT · DELTA WPLI");
    expect(raw).toContain("DELTA WPLI 0.1270 ± 0.0200 0.1070 ± 0.0210 +0.900 1.0e-4 0.004 DELTA COHERENCE");
    const rows = html.slice(html.indexOf("RAW SYNCHRONY")).match(/<tr><td>[A-Z]+<\/td><td class="num">/g);
    expect(rows).toHaveLength(42);
    expect(raw).toContain("MATRIX REDUCED TO SIGNIFICANT REAL ABOVE PSEUDO LARGEST COHEN d MEAN OVER PAIRS OF DIFFERENT CHANNELS 0 OF 42 16 OF 42 +0.900 "
      + "SAME CHANNEL IN BOTH PLAYERS 2 OF 42 16 OF 42 +0.900 STRONGEST PAIR OF CHANNELS 0 OF 42 18 OF 42 −0.900");
    expect(raw).toContain("Each matrix is reduced to the mean over every pair of two different channels.");
    expect(raw).toContain("The same test on a subsample of trials whose size the file does not give, with each matrix reduced in three ways (the first as above):");
  });

  test("a file packed before them still shows the encoder, and says that these need packing again", () => {
    const older = JSON.parse(JSON.stringify(details));
    for (const name of ["pseudoSample", "pseudoPair", "identity", "measures", "ibsPseudo"]) delete older.sections[name];
    const shown = page("eeg", older);
    expect(blocks(shown)).toHaveLength(6);
    expect(blocks(shown)[5]).toBe("PSEUDO-DYAD CHECKS ARE NOT IN THIS FILE · run node tools/pack_hyperscan_details.mjs again");
    expect(shown).toContain('data-state="older"');
  });
});

describe("without the packed results", () => {
  test.each(["loading", "missing", "unreadable"])("each page is one block that says they are %s", (state) => {
    for (const id of ["gaze", "eeg"]) {
      const html = page(id, state);
      expect(html.match(/<section class="d-block/g).length, id).toBe(1);
      expect(html, id).toContain(`data-state="${state}"`);
    }
  });
});

test("nothing from the file becomes markup", () => {
  const evil = JSON.parse(JSON.stringify(details).replace(/Early \(Concat\)/g, "<img src=x>").replace(/"Fp1"/g, '"<b>ch</b>"').replace(/"alpha"/g, '"<i>band</i>"')
    .replace(/"Delta"/g, '"<u>d</u>"').replace(/gaze_earlyfusion\/concat/g, "<s>run</s>"));
  for (const id of ["gaze", "eeg"]) {
    const html = page(id, evil, { ibsClass: 0, ibsBand: "<i>band</i>", ibsMeasure: "PLV" });
    for (const tag of ["<img", "<b>ch", "<i>band", "<u>d", "<s>run"]) expect(html, `${id}: ${tag}`).not.toContain(tag);
  }
});
