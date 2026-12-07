/* Story H1: tools/pack_hyperscan_details.mjs packs the results for the detail pages. Every test
   packs an invented folder (tools/fake_hyperscan_analysis.mjs): no real result is in this
   repository, and the packed real results are ignored by git. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { fakeAnalysis, writeFakeAnalysis } from "../../../tools/fake_hyperscan_analysis.mjs";
import { MAX_BYTES, OUTPUT_NAME, PackError, packDetails, serialize } from "../../../tools/pack_hyperscan_details.mjs";

const CLI = fileURLToPath(new URL("../../../tools/pack_hyperscan_details.mjs", import.meta.url));
const FIXTURE = fileURLToPath(new URL("../e2e/fixtures/hyperscan_details.json", import.meta.url));
const folders = [];
const folder = () => { const made = mkdtempSync(join(tmpdir(), "nexus-hyperscan-")); folders.push(made); return made; };
afterAll(() => { for (const made of folders) rmSync(made, { recursive: true, force: true }); });

/** An invented folder, with some files changed: text, a function of the old text, or null to remove. */
function analysis(changes = {}) {
  const root = writeFakeAnalysis(folder());
  for (const [path, change] of Object.entries(changes)) {
    const file = join(root, path);
    expect(existsSync(file), `${path} is in the invented folder`).toBe(true);
    if (change === null) rmSync(file); else writeFileSync(file, typeof change === "function" ? change(readFileSync(file, "utf8")) : change);
  }
  return root;
}
const quoted = () => fakeAnalysis().quoted;
const pack = (changes) => packDetails(analysis(changes), quoted());

const FUSION = "raw_result/fuzzy_fusion";
const EEG = "raw_result/dualEEG_old_eeg";
const SECTIONS = [
  "fusion", "classes", "calibrate", "entropy", "fuzzify", "rules", "defuzzify", "verdict", "perturbation",
  "gaze", "gazeEntropy", "eeg", "gradcam", "eegEntropy", "pseudoSample", "pseudoPair", "identity", "measures", "ibsPseudo",
];
const PSEUDO = "results/pseudo_dyad";

/** The numbers of a packed matrix, read without the page's own code. */
function unpack(packed, size) {
  if ("constant" in packed) return Array.from({ length: size * size }, () => packed.constant);
  const bytes = Buffer.from(packed.data, "base64");
  return Array.from({ length: size * size }, (_, i) =>
    Number((packed.min + (packed.bytes === 2 ? bytes.readUInt16LE(i * 2) : bytes.readUInt32LE(i * 4)) / 1e6).toFixed(6)));
}

describe("what is packed", () => {
  const root = analysis();
  const details = packDetails(root, quoted());

  test("every section says where it comes from, and those files exist", () => {
    expect(Object.keys(details.sections)).toEqual(SECTIONS);
    for (const [name, { source }] of Object.entries(details.sections)) {
      expect(source.kind, name).toBe("real");
      expect(source.run, name).toMatch(/^[\w/]+$/);
      expect(Number.isInteger(source.n) && source.n > 0, name).toBe(true);
      expect([null, "sample-level", "pair-level"], name).toContain(source.split);
      expect(source.files.length, name).toBeGreaterThan(0);
      for (const file of source.files) expect(existsSync(join(root, file)), `${name}: ${file}`).toBe(true);
    }
  });

  test("each section counts its own samples", () => {
    const n = Object.fromEntries(Object.entries(details.sections).map(([name, { source }]) => [name, source.n]));
    expect(n).toMatchObject({ fusion: 30, verdict: 30, perturbation: 8, gaze: 12, gazeEntropy: 90, eeg: 31, gradcam: 5, eegEntropy: 6 });
    expect(details.sections.gaze.source.pairs).toBe(2);
    expect(details.sections.gradcam.source.atMost).toBe(true);
    expect(details.sections.fusion.source.atMost).toBeUndefined();
    // phase C: the pseudo-dyad checks of the EEG encoder's run, and of another model held out by pair
    expect(n).toMatchObject({ pseudoSample: 31, pseudoPair: 40, identity: 31, measures: 31, ibsPseudo: 12 });
    expect(details.sections.pseudoPair.source).toMatchObject({ run: "dualEEG/split_pair", split: "pair-level", nFrom: "accuracies" });
    expect(details.sections.identity.source.pairs).toBe(2);
    expect(details.sections.pseudoSample.source.nFrom).toBeUndefined();
  });

  test("the pseudo-dyad checks keep every seed, and each number where the files put it", () => {
    const sample = details.sections.pseudoSample, eeg = details.sections.eeg;
    expect(sample.real.accuracy).toBe(eeg.metrics.accuracy);
    expect(sample.real).toMatchObject({ f1: 0.63, ibsAccuracy: 21 / 31, ibsF1: 0.64 });
    expect(sample.seeds.map((s) => [s.seed, Math.round(s.accuracy * 31), Math.round(s.ibsAccuracy * 31), s.onlyRealRight, s.onlyPseudoRight, s.p]))
      .toEqual([[42, 17, 15, 5, 2, 0.03], [43, 19, 18, 3, 2, 0.4], [44, 18, 17, 4, 2, 0.2], [45, 16, 16, 6, 2, 0.01], [46, 20, 19, 2, 2, 1]]);
    expect(sample.pseudo.accuracy.mean).toBeCloseTo(18 / 31, 12);
    expect(sample.pseudo.accuracy.std).toBeCloseTo(Math.sqrt(2) / 31, 12);
    expect(sample.seeds[0].ci[0]).toBeCloseTo(3 / 31 - 0.05, 12);
    expect(sample.seeds[0].ci[1]).toBeCloseTo(3 / 31 + 0.06, 12);

    const pair = details.sections.pseudoPair;
    expect([pair.real.accuracy, pair.real.ibsAccuracy, pair.seeds.map((s) => s.accuracy * 40)]).toEqual([16 / 40, 18 / 40, [14, 12, 15, 13, 11]]);
    expect(details.sections.identity).toMatchObject({ pairs: 2, state: { decoded: 0.58 }, pair: { decoded: 0.81, chance: 0.5 }, distance: { samePairOtherState: 0.62, sameStateOtherPair: 0.4 } });

    const { head, identity } = details.sections.measures;
    expect(head.accuracy).toBe(sample.real.ibsAccuracy);
    expect(head.measures.map((m) => [m.name, m.drop])).toEqual([["PLV", 0.002], ["PLI", -0.001], ["wPLI", 0.004], ["Coherence", 0], ["Power_Corr", 0.007], ["Phase_Diff", 0.003], ["Time_Corr", -0.002]]);
    expect(identity.decoded).toBe(0.77);
    expect(identity.measures.map((m) => m.drop)).toEqual([0.01, 0.03, -0.02, 0.005, 0.02, 0, 0.015]);

    // the files list the 42 rows by p; the page gets them band by band
    const ibs = details.sections.ibsPseudo;
    expect(ibs.rows.map((r) => `${r.band} ${r.measure}`).slice(0, 8)).toEqual([
      "broadband PLV", "broadband PLI", "broadband wPLI", "broadband Coherence", "broadband Power_Corr", "broadband Phase_Diff", "broadband Time_Corr", "delta PLV"]);
    expect(ibs.rows.filter((r) => r.significant).map((r) => `${r.band} ${r.measure}`)).toEqual(["delta wPLI", "alpha wPLI"]);
    expect([ibs.nReal, ibs.nPseudo]).toEqual([12, 12]);
    expect(ibs.reductions).toEqual([
      { name: "offdiag", significant: 0, of: 42, realAbove: 16, largestD: 0.9 },
      { name: "diag", significant: 2, of: 42, realAbove: 16, largestD: 0.9 },
      { name: "maxoff", significant: 0, of: 42, realAbove: 18, largestD: -0.9 },
    ]);
  });

  test("the files under outputs/ are never read", () => {
    const files = Object.values(details.sections).flatMap(({ source }) => source.files);
    expect(files.filter((file) => file.startsWith("outputs/"))).toEqual([]);
    expect(existsSync(join(root, "outputs"))).toBe(false);
  });

  test("the same folder always gives the same bytes, which are the ones the browser tests show", () => {
    expect(serialize(packDetails(root, quoted()))).toBe(serialize(details));
    expect(serialize(details)).toBe(readFileSync(FIXTURE, "utf8"));
    expect(Buffer.byteLength(serialize(details))).toBeLessThan(MAX_BYTES);
    expect(MAX_BYTES).toBe(1024 * 1024);
  });

  test("ΔH is EEG minus gaze, as the page shows it, and the correlations change sign with it", () => {
    const { deltaH, correlation, scatter } = details.sections.defuzzify;
    expect(deltaH).toBe("eeg minus gaze");
    expect(correlation).toEqual({ pearson: 0.75, spearman: 0.65 });     // the files hold −0.75 and −0.65
    expect(scatter.deltaH.slice(0, 2)).toEqual([0.68, 0.011]);           // sample 0: H EEG 0.7, H gaze 0.02; sample 1: 0.032, 0.021
    expect(scatter.deltaH.length).toBe(30);
    expect(scatter.correct).toBe("111011110111101111111110111111");   // samples 3, 8, 13 and 23
  });

  test("a synchrony matrix keeps every value to six decimals, whether it takes two bytes, four or one number", () => {
    const { channels, bands, measures, matrices } = details.sections.eeg.ibs;
    expect([channels, bands.length, measures.length, Object.keys(matrices).length]).toEqual([["Fp1", "PZ", "Cz"], 6, 7, 126]);
    const read = (name) => readFileSync(join(root, `${EEG}/ibs_connectivity/ibs_mean_by_class/${name}.csv`), "utf8").trim().split("\n").flatMap((line) => line.split(",").map(Number));
    for (const [key, kind] of [["Single|alpha|PLV", 2], ["Cooperation|gamma|Phase_Diff", 4], ["Competition|theta|Coherence", "constant"]]) {
      const packed = matrices[key];
      expect("constant" in packed ? "constant" : packed.bytes, key).toBe(kind);
      expect(unpack(packed, 3), key).toEqual(read(key.replace(/\|/g, "_")));
    }
  });

  test("the channel entropy is the mean of the rows of each condition, whatever case the names have", () => {
    expect(details.sections.eegEntropy.channels).toEqual(["Fp1", "PZ", "Cz"]);
    expect(details.sections.eegEntropy.byChannel).toEqual([[5.25, 4.25, 3.25], [6.25, 5.25, 4.25], [7.25, 6.25, 5.25]]);
  });

  test("counts are taken from the rows", () => {
    expect(details.sections.fusion.confusion).toEqual([[10, 2, 0], [0, 8, 1], [1, 0, 8]]);
    expect(details.sections.verdict.corrections).toEqual([
      { type: "all_correct", count: 16 }, { type: "fusion_used_img", count: 6 }, { type: "fusion_used_eeg", count: 4 }, { type: "all_wrong", count: 3 },
      { type: "fusion_broke_img_correct", count: 1 },
    ]);
    expect(details.sections.verdict.failures.total).toBe(4);
    // every group of the oracle has a count of its own, and the oracle is above the fused accuracy
    expect(details.sections.fusion.oracle).toMatchObject({ both: 16, imgOnly: 7, eegOnly: 4, neither: 3, accuracy: 0.9 });
    expect(details.sections.fusion.modalities[0].accuracy).toBeCloseTo(26 / 30, 12);
    expect(details.sections.rules.dominant.reduce((a, b) => a + b, 0)).toBe(30);
    expect(details.sections.gaze.pairs.map((p) => p.pair)).toEqual([91, 92]);
  });
});

describe("what stops the packing", () => {
  const cases = [
    ["a missing file", { [`${FUSION}/01_core_metrics/predictions.csv`]: null }, /predictions\.csv: the file is missing/],
    ["a missing matrix", { [`${EEG}/ibs_connectivity/ibs_mean_by_class/Single_beta_wPLI.csv`]: null }, /Single_beta_wPLI\.csv: the file is missing/],
    ["a renamed column", { [`${FUSION}/02_entropy_alpha/entropy_alpha_scatter.csv`]: (text) => text.replace("Alpha,Correct", "Alfa,Correct") },
      /entropy_alpha_scatter\.csv: column "Alpha" is missing \(found: .*Alfa/],
    ["a cell that is not a number", { [`${FUSION}/03_fuzzy_params/learned_temperatures.csv`]: (text) => text.replace("eeg,0.75", "eeg,n/a") },
      /learned_temperatures\.csv: column "Temperature", line 3: "n\/a" is not a number/],
    ["an empty cell", { [`${FUSION}/03_fuzzy_params/learned_temperatures.csv`]: (text) => text.replace("img,1.25", "img,") },
      /learned_temperatures\.csv: column "Temperature", line 2: "" is not a number/],
    ["a file with a header only", { [`${FUSION}/05_perturbation/perturbation_summary.csv`]: (text) => `${text.split("\n")[0]}\n` }, /perturbation_summary\.csv: there are no rows/],
    ["a file that lost a row", { [`${FUSION}/04_rule_analysis/firing_strengths.csv`]: (text) => `${text.trim().split("\n").slice(0, -1).join("\n")}\n` },
      /firing_strengths\.csv: 29 rows, but there are 30 predictions/],
    ["an accuracy that the predictions do not give", { [`${FUSION}/01_core_metrics/overall_metrics.csv`]: (text) => text.replace(/^Accuracy,.*$/m, "Accuracy,0.95") },
      /overall_metrics\.csv: Accuracy is 0\.95, but the confusion matrix gives 0\.8666/],
    ["a label that disagrees with its prediction", { [`${FUSION}/01_core_metrics/predictions.csv`]: (text) => text.replace("\n0,Single,Single,1,", "\n0,Single,Single,0,") },
      /predictions\.csv: column "Correct", line 2 disagrees with the two labels/],
    ["a comparison from another run", { "results/pseudo_dyad/adaptive_vs_fixed_mcnemar.json": (text) => text.replace(/"acc_adaptive": [\d.]+/, '"acc_adaptive": 0.91') },
      /adaptive_vs_fixed_mcnemar\.json: acc_adaptive is 0\.91, but .*modality_accuracy\.csv says 0\.8666\d* for Fused/],
    ["b and c the wrong way round", { "results/pseudo_dyad/adaptive_vs_fixed_mcnemar.json": (text) => text.replace('"mcnemar_b": 3', '"mcnemar_b": 2').replace('"mcnemar_c": 2', '"mcnemar_c": 3') },
      /adaptive_vs_fixed_mcnemar\.json: \(mcnemar_b − mcnemar_c\) \/ n is not delta_pp/],
    ["a gain that is not fused minus the best single", { [`${FUSION}/06_modality_comparison/fusion_gain.csv`]: (text) => text.replace(/^(F1,(?:[^,]*,){4})[^,]*/m, "$10.5") },
      /fusion_gain\.csv: column "Gain", line 3 is not Fused minus Best_Single/],
    ["a coverage that is not a percentage of the samples", { [`${FUSION}/04_rule_analysis/rule_coverage.csv`]: (text) => text.replace(/^(0,[^,]*,30,7,)[^,]*/m, "$10.233") },
      /rule_coverage\.csv: Coverage_Pct of "R1: Img_Reliable & EEG_Unreliable" is not Active_Samples \/ Total_Samples in percent/],
    ["a pair accuracy in percent", { "raw_result/early_(concat)/pair_stats.csv": (text) => text.replace(/^(91,6,7,)[^,\n]*/m, "$185.7") },
      /pair_stats\.csv: column "accuracy", line \d is not correct_count \/ total_count/],
    ["t-SNE codes that name other states", { "raw_result/early_(concat)/tsne_coords.csv": (text) => text.replace(/,0,Single,/, ",1,Single,") },
      /tsne_coords\.csv: line 2: label 1 is not "Single"; the colours would name the wrong state/],
    ["a comparison on other samples", { "results/pseudo_dyad/adaptive_vs_fixed_mcnemar.json": (text) => text.replace('"n": 30', '"n": 31') },
      /adaptive_vs_fixed_mcnemar\.json: n is 31, but there are 30 predictions/],
    ["JSON that is cut short", { "results/pseudo_dyad/adaptive_vs_fixed_mcnemar.json": (text) => text.slice(0, 40) }, /adaptive_vs_fixed_mcnemar\.json: not valid JSON/],
    ["a matrix of another size", { [`${EEG}/ibs_connectivity/ibs_mean_by_class/Single_alpha_PLV.csv`]: (text) => `${text.trim().split("\n").slice(0, 2).join("\n")}\n` },
      /Single_alpha_PLV\.csv: expected 3 rows of 3 numbers, found 2 rows of 3/],
    ["a class without a row", { [`${FUSION}/01_core_metrics/classification_report.csv`]: (text) => text.replace("Cooperation,", "Co-operation,") },
      /classification_report\.csv: no row for the class "Cooperation" in column "Class"/],
    ["a channel that the entropy file does not have", { "raw_result/entropy_analysis/eeg_entropy_raw_corrected.csv": (text) => text.replace(",Cz\n", ",C9\n") },
      /eeg_entropy_raw_corrected\.csv: column "Cz" is missing/],
    ["an analysis script that no longer limits Grad-CAM", { "python_scripts/analyze_eeg.py": "def run_gradcam_analysis(model):\n    pass\n" },
      /analyze_eeg\.py: run_gradcam_analysis no longer passes max_samples/],
    ["failures that are not the wrong samples", { [`${FUSION}/06_modality_comparison/failure_cases.csv`]: (text) => `${text.trim().split("\n").slice(0, -1).join("\n")}\n` },
      /failure_cases\.csv: 3 rows, but .*correction_samples\.csv has 4 samples that the fusion got wrong/],
    // phase C
    ["a pseudo-dyad file that is missing", { [`${PSEUDO}/identity_probe_summary.json`]: null }, /identity_probe_summary\.json: the file is missing/],
    ["a seed that the summary does not average", { [`${PSEUDO}/p2_sample_level_pseudo_reps.csv`]: (text) => text.replace(/^(0,42,)[^,]*/m, "$10.6") },
      /p2_sample_level_summary\.json: pseudo_main_acc_mean is not the mean of pseudo_main_acc/],
    ["a spread with the count less one", { [`${PSEUDO}/p2_pair_level_summary.json`]: (text) => text.replace(/"pseudo_ibs_acc_std": [\d.e-]+/, '"pseudo_ibs_acc_std": 0.044') },
      /p2_pair_level_summary\.json: pseudo_ibs_acc_std is not the spread of pseudo_ibs_acc/],
    ["a real partner from another run than the EEG encoder's", { [`${PSEUDO}/p2_sample_level_summary.json`]: (text) => text.replace(/"real_main_f1": [\d.]+/, '"real_main_f1": 0.7') },
      /p2_sample_level_summary\.json: real_main_f1 is 0\.7, but the EEG encoder's run says 0\.63/],
    ["a pair-level summary of the sample-level model", { [`${PSEUDO}/p2_pair_level_summary.json`]: (text) => text.replace("split_pair", "old_eeg") },
      /p2_pair_level_summary\.json: the checkpoint is .*old_eeg.*, not one of dualEEG\/split_pair/],
    ["b and c of a seed the wrong way round", { [`${PSEUDO}/p2_significance_main.json`]: (text) => text.replace('"mcnemar_b": 5', '"mcnemar_b": 2').replace('"mcnemar_c": 2,\n      "mcnemar_p": 0.03', '"mcnemar_c": 5,\n      "mcnemar_p": 0.03') },
      /p2_significance_main\.json: seed 42: \(mcnemar_b − mcnemar_c\) \/ n_paired is not the drop/],
    ["a test on other samples", { [`${PSEUDO}/p2_significance_main.json`]: (text) => text.replace(/"n_paired": 31/, '"n_paired": 30') },
      /p2_significance_main\.json: seed 42 paired 30 samples, but the EEG encoder's run has 31/],
    ["an identity probe on other samples", { [`${PSEUDO}/identity_probe_summary.json`]: (text) => text.replace('"n": 31', '"n": 32') },
      /identity_probe_summary\.json: n is 32, but the EEG encoder's run has 31/],
    ["a head that is not the IBS head", { [`${PSEUDO}/ibs_measure_importance.json`]: (text) => text.replace(/"baseline_acc": [\d.]+/, '"baseline_acc": 0.6451612903225806') },
      /ibs_measure_importance\.json: baseline_acc and baseline_f1 are not the IBS head's/],
    ["measures in another order", { [`${PSEUDO}/ibs_measure_identity_leakage.json`]: (text) => text.replace('"PLV",\n    "PLI"', '"PLI",\n    "PLV"') },
      /ibs_measure_identity_leakage\.json: measure_order is not PLV, PLI/],
    ["an FDR that is not Benjamini–Hochberg", { [`${PSEUDO}/ibs_real_vs_pseudo.csv`]: (text) => text.replace(/^(delta,wPLI,(?:[^,]*,){9})[^,]*/m, "$10.0049") },
      /ibs_real_vs_pseudo\.csv: line 2: p_fdr is 0\.0049, but Benjamini–Hochberg gives 0\.0042/],
    ["a verdict that its p does not give", { [`${PSEUDO}/diagnostic_reductions.csv`]: (text) => text.replace(/^(diag,delta,wPLI,.*),True$/m, "$1,False") },
      /diagnostic_reductions\.csv \(diag\): line 2: significant is False, but p_fdr is/],
    ["a reduction with a row too many", { [`${PSEUDO}/diagnostic_reductions.csv`]: (text) => `${text}diag,kappa,PLV,0.1,0.1,0,0.5,1,False\n` },
      /diagnostic_reductions\.csv \(diag\): 43 rows, not 42/],
    ["a band and measure twice", { [`${PSEUDO}/ibs_real_vs_pseudo.csv`]: (text) => text.replace(/^theta,Phase_Diff,/m, "delta,wPLI,") },
      /ibs_real_vs_pseudo\.csv: 2 rows for delta wPLI, not one/],
  ];

  test.each(cases)("%s", (_name, changes, message) => {
    let thrown;
    try { pack(changes); } catch (error) { thrown = error; }
    expect(thrown).toBeInstanceOf(PackError);
    expect(thrown.message).toMatch(message);
  });

  test("a quoted number that the files do not give", () => {
    const wrong = { ...quoted(), gazeEarlyConcat: { value: 0.7782, n: 1276, source: "invented.csv · invented" } };
    expect(() => packDetails(analysis(), wrong)).toThrow(/quoted\.json: gazeEarlyConcat\.value is 0\.7782, but the files give 0\.75\nquoted\.json: gazeEarlyConcat\.n is 1276, but the files give 12/);
    const noLevel = { ...quoted(), eegNoise: { level: 0.3, value: 0.75, n: 8, source: "invented.csv · invented" } };
    expect(() => packDetails(analysis(), noLevel)).toThrow(/quoted\.json: eegNoise\.level is 0\.3, which the perturbation summary does not have/);
  });
});

describe("the command", () => {
  const run = (root, out) => spawnSync(process.execPath, [CLI, "--analysis", root, "--quoted", join(root, "quoted.json"), "--out", out], { encoding: "utf8" });

  test("writes one file and says where each section comes from", () => {
    const out = folder();
    const result = run(analysis(), out);
    expect(result.status, result.stderr).toBe(0);
    expect(readdirSync(out)).toEqual([OUTPUT_NAME]);
    expect(readFileSync(join(out, OUTPUT_NAME), "utf8")).toBe(readFileSync(FIXTURE, "utf8"));
    expect(result.stdout).toContain("gradcam       dualEEG/old_eeg · n ≤ 5 · sample-level split");
    expect(result.stdout).toContain("gaze          gaze_earlyfusion/concat · n 12 ·");
  });

  test("writes nothing when anything is wrong, and names the file and the column", () => {
    const out = folder();
    const result = run(analysis({ [`${FUSION}/03_fuzzy_params/rule_consequents.csv`]: (text) => text.replace("Beta_Raw", "Beta") }), out);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("nothing was written");
    expect(result.stderr).toContain('rule_consequents.csv: column "Beta_Raw" is missing');
    expect(readdirSync(out)).toEqual([]);
  });

  test("leaves an older output as it was when the new one cannot be made", () => {
    const out = folder();
    writeFileSync(join(out, OUTPUT_NAME), "the older output");
    expect(run(analysis({ [`${FUSION}/01_core_metrics/confusion_matrix.csv`]: null }), out).status).toBe(1);
    expect(readFileSync(join(out, OUTPUT_NAME), "utf8")).toBe("the older output");
  });

  test("says so when the folder is not there", () => {
    const result = run(join(folder(), "nowhere"), folder());
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the folder .*nowhere does not exist/);
  });
});

test("git ignores the packed real results and a real trace, and only those", () => {
  const ignore = readFileSync(new URL("../public/data/.gitignore", import.meta.url), "utf8").split("\n").filter((line) => line && !line.startsWith("#"));
  expect(ignore).toEqual([`/${OUTPUT_NAME}`, "/hyperscan_real.json", "/hyperscan_real.bin"]);
});
