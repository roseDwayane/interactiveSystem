#!/usr/bin/env node
/* A small, invented 7_Analysis folder in the layout that pack_hyperscan_details.mjs reads. Every
   number is made up here: 30 samples, 3 channels and 2 pairs. The tests pack it, and the packed
   result is the detail data that the browser tests show (e2e/fixtures/hyperscan_details.json).

     node tools/fake_hyperscan_analysis.mjs <folder>     writes the folder and its quoted.json

   No real result may ever be copied into this file. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const CLASSES = ["Single", "Competition", "Cooperation"];
const SUPPORT = [12, 9, 9];
const RULES = ["R1: Img_Reliable & EEG_Unreliable", "R2: Img_Unreliable & EEG_Reliable", "R3: Both_Reliable", "R4: Both_Unreliable"];
const BANDS = ["broadband", "delta", "theta", "alpha", "beta", "gamma"];
const MEASURES = ["PLV", "PLI", "wPLI", "Coherence", "Power_Corr", "Phase_Diff", "Time_Corr"];
const CHANNELS = ["Fp1", "PZ", "Cz"];             // the entropy file spells the second one "Pz"
const FUSION = "raw_result/fuzzy_fusion";
const EEG = "raw_result/dualEEG_old_eeg";
const GAZE = "raw_result/early_(concat)";

const csv = (header, rows) => [header, ...rows].map((row) => row.join(",")).join("\n") + "\n";
const f = (x) => String(Number(x.toFixed(6)));
const sum = (list) => list.reduce((a, b) => a + b, 0);

/** Thirty samples that every file below is counted from, so that the files agree. */
function samples() {
  const list = [];
  CLASSES.forEach((_, c) => {
    for (let k = 0; k < SUPPORT[c]; k++) {
      const id = list.length, other = (c + 1) % 3;
      // every group has a count of its own, so that two of them swapped would show
      const kind = id % 10 === 3 ? "all_wrong" : id % 10 === 6 || id === 9 ? "fusion_used_eeg" : id === 8 ? "fusion_broke_img_correct"
        : id % 5 === 0 ? "fusion_used_img" : "all_correct";
      const img = kind === "all_wrong" || kind === "fusion_used_eeg" ? other : c;
      const eeg = kind === "all_wrong" || kind === "fusion_used_img" || kind === "fusion_broke_img_correct" ? other : c;
      const fused = kind === "all_wrong" || kind === "fusion_broke_img_correct" ? other : c;
      const hImg = img === c ? 0.02 + id * 0.001 : 0.6;
      const hEeg = eeg === c ? 0.03 + id * 0.002 : 0.7;
      const alpha = 0.5 + (hEeg - hImg) * 0.4;
      const firing = [(1 - hImg) * hEeg, hImg * (1 - hEeg), (1 - hImg) * (1 - hEeg), hImg * hEeg];
      list.push({ id, truth: c, img, eeg, fused, kind, hImg, hEeg, alpha, firing, dominant: firing.indexOf(Math.max(...firing)) });
    }
  });
  return list;
}

function confusionOf(rows, predicted) {
  const m = CLASSES.map(() => CLASSES.map(() => 0));
  for (const row of rows) m[row.truth][row[predicted]]++;
  return m;
}
const confusionCsv = (m, prefix) => csv(["", ...CLASSES.map((c) => `${prefix}${c}`)], m.map((row, i) => [`True_${CLASSES[i]}`, ...row]));
const accuracyOf = (m) => sum(m.map((row, i) => row[i])) / sum(m.flat());

/** { path inside the folder: text }, and the quoted.json that goes with it. */
export function fakeAnalysis() {
  const files = {};
  const all = samples(), n = all.length;
  const fusedMatrix = confusionOf(all, "fused");
  const accuracy = accuracyOf(fusedMatrix), fixed = (sum(fusedMatrix.map((row, i) => row[i])) - 1) / n;
  const right = (key) => all.filter((s) => s[key] === s.truth).length;
  const label = (c) => CLASSES[c];

  /* ---- fuzzy fusion ---- */
  files[`${FUSION}/01_core_metrics/predictions.csv`] = csv(
    ["Sample_ID", "True_Label", "Pred_Label", "Correct", "Prob_Single", "Prob_Competition", "Prob_Cooperation", "Alpha", "Entropy_Img", "Entropy_EEG"],
    all.map((s) => [s.id, label(s.truth), label(s.fused), s.fused === s.truth ? 1 : 0, ...CLASSES.map((_, c) => (c === s.fused ? 0.8 : 0.1)), f(s.alpha), f(s.hImg), f(s.hEeg)]));
  files[`${FUSION}/01_core_metrics/overall_metrics.csv`] = csv(["Metric", "Value"], [["Accuracy", accuracy], ["Macro_Precision", 0.81], ["Macro_Recall", 0.82], ["Macro_F1", 0.83]]);
  files[`${FUSION}/01_core_metrics/confusion_matrix.csv`] = confusionCsv(fusedMatrix, "Predicted_");
  files[`${FUSION}/01_core_metrics/classification_report.csv`] = csv(["Class", "Precision", "Recall", "F1", "Support"],
    CLASSES.map((name, c) => [name, 0.7 + c * 0.1, 0.75 + c * 0.05, 0.72 + c * 0.06, SUPPORT[c]]));

  files[`${FUSION}/02_entropy_alpha/entropy_alpha_scatter.csv`] = csv(
    ["Sample_ID", "True_Label", "Pred_Label", "True_Label_ID", "Pred_Label_ID", "Entropy_Img", "Entropy_EEG", "Entropy_Diff", "Alpha", "Correct"],
    all.map((s) => [s.id, label(s.truth), label(s.fused), s.truth, s.fused, f(s.hImg), f(s.hEeg), f(s.hImg - s.hEeg), f(s.alpha), s.fused === s.truth ? 1 : 0]));
  files[`${FUSION}/02_entropy_alpha/entropy_alpha_correlation.csv`] = csv(["Metric", "Value"], [
    ["entropy_diff_vs_alpha_pearson_r", -0.75], ["entropy_diff_vs_alpha_pearson_p", 0.001], ["entropy_diff_vs_alpha_spearman_rho", -0.65],
    ["entropy_diff_vs_alpha_spearman_p", 0.002], ["alpha_range", 0.3], ["alpha_mean", 0.55], ["alpha_std", 0.05],
  ]);
  files[`${FUSION}/02_entropy_alpha/entropy_alpha_by_class.csv`] = csv(
    ["Class", "N_Samples", "Alpha_Mean", "Alpha_Std", "Alpha_Min", "Alpha_Max", "Entropy_Img_Mean", "Entropy_Img_Std", "Entropy_EEG_Mean", "Entropy_EEG_Std"],
    CLASSES.map((name, c) => [name, SUPPORT[c], 0.51 + c * 0.01, 0.04, 0.41, 0.61, 0.11 + c * 0.01, 0.21, 0.12 + c * 0.01, 0.22]));

  files[`${FUSION}/03_fuzzy_params/learned_temperatures.csv`] = csv(["Modality", "Temperature"], [["img", 1.25], ["eeg", 0.75]]);
  files[`${FUSION}/03_fuzzy_params/membership_params.csv`] = csv(["Modality", "Type", "Parameter", "Value"], [
    ["img", "reliable", "center", 0], ["img", "unreliable", "center", 0.8], ["img", "reliable", "sigma", 0.3], ["img", "unreliable", "sigma", 0.35],
    ["eeg", "reliable", "center", 0], ["eeg", "unreliable", "center", 0.9], ["eeg", "reliable", "sigma", 0.33], ["eeg", "unreliable", "sigma", 0.32],
  ]);
  for (const [modality, center] of [["img", 0.8], ["eeg", 0.9]]) {
    files[`${FUSION}/03_fuzzy_params/membership_curves_${modality}.csv`] = csv(["Entropy", "Mu_Reliable", "Mu_Unreliable"],
      Array.from({ length: 11 }, (_, i) => { const h = i * 0.11; return [f(h), f(Math.exp(-h * h / 0.18)), f(Math.exp(-((h - center) ** 2) / 0.24))]; }));
  }
  files[`${FUSION}/03_fuzzy_params/rule_consequents.csv`] = csv(["Rule_ID", "Rule_Name", "Beta_Raw", "Alpha_Consequent"],
    RULES.map((name, id) => [id, name, [1.5, -1.5, 0.25, 0][id], [0.8, 0.2, 0.56, 0.5][id]]));

  files[`${FUSION}/04_rule_analysis/firing_strengths.csv`] = csv(["Sample_ID", "True_Label", ...RULES, "Dominant_Rule"],
    all.map((s) => [s.id, label(s.truth), ...s.firing.map(f), s.dominant]));
  files[`${FUSION}/04_rule_analysis/rule_coverage.csv`] = csv(["Rule_ID", "Rule_Name", "Total_Samples", "Active_Samples", "Coverage_Pct", "Mean_Firing", "Max_Firing"],
    RULES.map((name, id) => {
      const active = all.filter((s) => s.firing[id] > 0.5).length;
      return [id, name, n, active, (active / n) * 100, f(sum(all.map((s) => s.firing[id])) / n), f(Math.max(...all.map((s) => s.firing[id])))];
    }));
  files[`${FUSION}/04_rule_analysis/rule_firing_heatmap.csv`] = csv(["Class", "R1", "R2", "R3", "R4"],
    CLASSES.map((name, c) => [name, ...RULES.map((_, id) => f(sum(all.filter((s) => s.truth === c).map((s) => s.firing[id])) / SUPPORT[c]))]));

  files[`${FUSION}/05_perturbation/perturbation_summary.csv`] = csv(
    ["Condition", "N_Samples", "Alpha_Mean_Original", "Alpha_Mean_Perturbed", "Delta_Alpha_Mean", "Accuracy_Original", "Accuracy_Perturbed"],
    [["eeg_noise_0.1", 8, 0.55, 0.56, 0.01, 0.875, 0.875], ["eeg_noise_0.5", 8, 0.55, 0.6, 0.05, 0.875, 0.75], ["img_blur_0.5", 8, 0.55, 0.45, -0.1, 0.875, 0.625]]);

  files[`${FUSION}/06_modality_comparison/modality_accuracy.csv`] = csv(["Accuracy", "Precision", "Recall", "F1", "Modality", "fixed_alpha"], [
    [accuracy, 0.81, 0.82, 0.83, "Fused", ""], [right("img") / n, 0.71, 0.72, 0.73, "Img_Only", ""],
    [right("eeg") / n, 0.61, 0.62, 0.63, "EEG_Only", ""], [fixed, 0.76, 0.77, 0.78, "Fixed_Alpha_0.5", 0.5],
  ]);
  const best = Math.max(right("img"), right("eeg")) / n;
  files[`${FUSION}/06_modality_comparison/fusion_gain.csv`] = csv(["Metric", "Fused", "Img_Only", "EEG_Only", "Best_Single", "Gain", "Pct_Improvement"], [
    ["Accuracy", accuracy, right("img") / n, right("eeg") / n, best, f(accuracy - best), f(((accuracy - best) / best) * 100)],
    ["F1", 0.83, 0.73, 0.63, 0.73, 0.1, 13.7],
  ]);
  const group = (img, eeg) => all.filter((s) => (s.img === s.truth) === img && (s.eeg === s.truth) === eeg).length;
  files[`${FUSION}/06_modality_comparison/oracle_analysis.csv`] = csv(["Metric", "Value"], [
    ["oracle_accuracy", (n - group(false, false)) / n], ["img_accuracy", right("img") / n], ["eeg_accuracy", right("eeg") / n],
    ["oracle_n_correct", n - group(false, false)], ["img_only_correct", group(true, false)], ["eeg_only_correct", group(false, true)],
    ["both_correct", group(true, true)], ["both_wrong", group(false, false)],
  ]);
  files[`${FUSION}/06_modality_comparison/correction_samples.csv`] = csv(
    ["Sample_ID", "True_Label", "Img_Pred", "EEG_Pred", "Fused_Pred", "Correct_Img", "Correct_EEG", "Correct_Fused", "Alpha", "Correction_Type"],
    all.map((s) => [s.id, label(s.truth), label(s.img), label(s.eeg), label(s.fused), ...["img", "eeg", "fused"].map((k) => (s[k] === s.truth ? 1 : 0)), f(s.alpha), s.kind]));
  files[`${FUSION}/06_modality_comparison/failure_cases.csv`] = csv(
    ["Sample_ID", "True_Label", "Fused_Pred", "Alpha", "Entropy_Img", "Entropy_EEG", "Confidence", "Failure_Type"],
    all.filter((s) => s.fused !== s.truth).map((s, i) => [s.id, label(s.truth), label(s.fused), f(s.alpha), f(s.hImg), f(s.hEeg), 0.8, i % 2 ? "balanced_wrong" : "high_confidence_wrong"]));
  files["results/pseudo_dyad/adaptive_vs_fixed_mcnemar.json"] = JSON.stringify({
    checkpoint: "invented", n, acc_adaptive: accuracy, acc_fixed: fixed, delta_pp: (accuracy - fixed) * 100,
    mcnemar_b: 3, mcnemar_c: 2, mcnemar_p: 0.25, boot_diff_pp: (accuracy - fixed) * 100, boot_ci_pp: [-1.5, 8.5],
  }, null, 2);

  /* ---- gaze: 12 samples from pairs 91 and 92 ---- */
  const gaze = Array.from({ length: 12 }, (_, i) => ({ truth: i % 3, pred: i === 4 || i === 9 || i === 11 ? (i + 1) % 3 : i % 3, pair: i < 7 ? 91 : 92 }));
  const gazeMatrix = confusionOf(gaze.map((g) => ({ truth: g.truth, fused: g.pred })), "fused");
  const gazeAccuracy = accuracyOf(gazeMatrix);
  const models = ["Early (Add)", "Early (Concat)", "Early (Multiply)", "Early (Subtract)", "Late Fusion (Add)", "Late Fusion (Concat)", "Late Fusion (Full)", "Late Fusion (Multiply)", "Late Fusion (Subtract)"];
  files["tables/table_comparison.csv"] = csv(["model", "accuracy", "precision_macro", "precision_weighted", "recall_macro", "recall_weighted", "f1_macro", "f1_weighted"],
    models.map((name, i) => { const a = name === "Early (Concat)" ? gazeAccuracy : 0.5 + i * 0.02; return [name, a, f(a - 0.03), f(a - 0.01), f(a - 0.02), a, f(a - 0.025), f(a - 0.005)]; }));
  files[`${GAZE}/predictions.csv`] = csv(["true_label", "pred_label", "correct", "confidence", "pair_id", "prob_Single", "prob_Competition", "prob_Cooperation"],
    gaze.map((g) => [g.truth, g.pred, g.truth === g.pred ? "True" : "False", 0.9, g.pair, ...CLASSES.map((_, c) => (c === g.pred ? 0.9 : 0.05))]));
  files[`${GAZE}/conf_mat.csv`] = confusionCsv(gazeMatrix, "Pred_");
  files[`${GAZE}/pair_stats.csv`] = csv(["pair_id", "correct_count", "total_count", "accuracy"], [92, 91].map((pair) => {
    const own = gaze.filter((g) => g.pair === pair), correct = own.filter((g) => g.truth === g.pred).length;
    return [pair, correct, own.length, correct / own.length];
  }));
  files[`${GAZE}/roc_data.csv`] = csv(["class", "fpr", "tpr", "auc"],
    [...CLASSES, "micro", "macro"].flatMap((name, c) => [0, 0.25, 0.5, 0.75, 1].map((fpr) => [name, fpr, f(Math.min(1, fpr + (1 - fpr) * (0.5 + c * 0.1))), 0.7 + c * 0.05])));
  files[`${GAZE}/tsne_coords.csv`] = csv(["tsne_1", "tsne_2", "label", "label_name", "prediction", "correct"],
    gaze.map((g, i) => [f(g.truth * 10 + (i % 4) - 1.5), f(i * 1.5 - 8), g.truth, label(g.truth), g.pred, g.truth === g.pred ? "True" : "False"]));
  files["raw_result/entropy_analysis/matlab_gaze_summary.csv"] = csv(
    ["condition", "GroupCount", "mean_spatial_entropy", "std_spatial_entropy", "min_spatial_entropy", "max_spatial_entropy"],
    CLASSES.map((name, c) => [name, 40 - c * 10, 20 + c * 0.25, 0.5, 19, 22]));

  /* ---- EEG: its own run, with three channels ---- */
  // 31 samples: another count than the fusion run's
  const eegMatrix = [[9, 1, 2], [1, 5, 3], [2, 2, 6]];
  files[`${EEG}/core_metrics/overall_metrics.csv`] = csv(["Metric", "Value"], [["Accuracy", accuracyOf(eegMatrix)], ["Macro_Precision", 0.61], ["Macro_Recall", 0.62], ["Macro_F1", 0.63]]);
  files[`${EEG}/core_metrics/confusion_matrix.csv`] = confusionCsv(eegMatrix, "Predicted_");
  files[`${EEG}/ibs_connectivity/channel_names.csv`] = csv(["Index", "Channel_Name"], CHANNELS.map((name, i) => [i, name]));
  CLASSES.forEach((name, c) => BANDS.forEach((band, b) => MEASURES.forEach((measure, m) => {
    // Coherence has one value for every pair of channels; Phase_Diff spans more than two bytes hold
    const step = measure === "Coherence" ? 0 : measure === "Phase_Diff" ? 0.01 : 0.000125;
    const base = 0.1 + c * 0.01 + b * 0.002 + m * 0.0005;
    files[`${EEG}/ibs_connectivity/ibs_mean_by_class/${name}_${band}_${measure}.csv`] =
      CHANNELS.map((_, i) => CHANNELS.map((_, j) => f(base + step * (i * 3 + j))).join(",")).join("\n") + "\n";
  })));
  const perClass = (rowName, rows, value) => csv([rowName, ...CLASSES], rows.map((row, r) => [row, ...CLASSES.map((_, c) => f(value(r, c)))]));
  files["python_scripts/analyze_eeg.py"] = "def run_gradcam_analysis(model, dataloader):\n    cams = compute(model, dataloader, max_samples=5)\n";
  files["figures/gradcam_matlab/gradcam_band_stats.csv"] = perClass("Row", ["Delta", "Theta", "Alpha", "Beta", "Gamma"], (r, c) => 0.0001 * (r + 1) + c * 0.00001);
  files["figures/gradcam_matlab/gradcam_frequency_profile.csv"] = perClass("Frequency_Hz", [0, 10, 20, 30], (r, c) => 0.0002 * (4 - r) + c * 0.00002);
  files["raw_result/entropy_analysis/matlab_eeg_summary.csv"] = csv(
    ["condition", "GroupCount", "mean_mean_entropy", "std_mean_entropy", "min_mean_entropy", "max_mean_entropy"],
    CLASSES.map((name, c) => [name, 2, 5.5 + c * 0.25, 0.25 + c * 0.05, 4, 6]));
  files["raw_result/entropy_analysis/eeg_entropy_raw_corrected.csv"] = csv(["pair_id", "player", "trial_idx", "condition", "mean_entropy", "Fp1", "Pz", "Cz"],
    CLASSES.flatMap((name, c) => [0, 1].map((trial) => [91, "A_player", trial, name, 5, 5 + c + trial * 0.5, 4 + c + trial * 0.5, 3 + c + trial * 0.5])));

  const quoted = {
    gazeEarlyConcat: { value: Number(gazeAccuracy.toFixed(4)), n: gaze.length, source: "invented.csv · invented" },
    eegNoise: { level: 0.5, value: 0.75, n: 8, source: "invented.csv · invented" },
    ibsTokens: { value: 42, source: "invented.py · invented" },
    ibsFeatures: { value: 7, source: "invented.py · invented" },
  };
  return { files, quoted };
}

/** Writes the invented folder, and quoted.json beside the results. */
export function writeFakeAnalysis(folder) {
  const { files, quoted } = fakeAnalysis();
  for (const [path, text] of Object.entries({ ...files, "quoted.json": JSON.stringify(quoted, null, 2) })) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) { console.error("usage: node tools/fake_hyperscan_analysis.mjs <folder>"); process.exitCode = 1; }
  else console.log(`wrote ${Object.keys(fakeAnalysis().files).length} invented files to ${writeFakeAnalysis(resolve(process.argv[2]))}`);
}
