#!/usr/bin/env node
/* Packs the results in EyeGaze-Multimodal/7_Analysis for the detail pages of the HYPERSCANNING
   dashboard. Writes personaplex/client/public/data/hyperscan_details.json, which git ignores:
   the results are real and this repository is public.

     node tools/pack_hyperscan_details.mjs [--analysis <7_Analysis folder>] [--out <folder>]
                                           [--quoted <quoted.json>]

   Without options it reads ../EyeGaze-Multimodal/7_Analysis, beside this repository, and checks the
   numbers that the page quotes (src/dashboard/hyperscan/quoted.json) against those files.

   Every section says where it comes from (files, run, number of samples, how the data was split).
   Nothing is written unless every file, column and cross-check is right; the error names the file
   and the column. The files under outputs/ are never read: one of the runs there did not learn.
   The same input always gives the same bytes, so a test can compare the output with a saved one. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export class PackError extends Error {}

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ANALYSIS = resolve(HERE, "../../EyeGaze-Multimodal/7_Analysis");
const DEFAULT_OUT = resolve(HERE, "../personaplex/client/public/data");
const QUOTED = resolve(HERE, "../personaplex/client/src/dashboard/hyperscan/quoted.json");
export const OUTPUT_NAME = "hyperscan_details.json";
export const MAX_BYTES = 1024 * 1024;

const CLASSES = ["Single", "Competition", "Cooperation"];
const FUSION = "raw_result/fuzzy_fusion";
const EEG = "raw_result/dualEEG_old_eeg";
const GAZE = "raw_result/early_(concat)";
const SAMPLE_LEVEL = "sample-level";
const ENTROPY_EDGES = [0, 0.01, 0.05, 0.1, 0.2, 0.4, 0.6, 0.8];   // the last bin ends at ln 3
const ALPHA_BINS = 50;                                             // 0 … 1 in steps of 0.02
const ROC_POINTS = 60;
const FAILURES_SHOWN = 12;

const round = (x, digits = 4) => Number(Number(x).toFixed(digits));
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

/* ---------- reading ---------- */

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== "");
}

/** Reads from one 7_Analysis folder and remembers which files each section used. */
function reader(root) {
  let used = [];
  const text = (file) => {
    const path = join(root, file);
    if (!existsSync(path)) throw new PackError(`${file}: the file is missing`);
    if (!used.includes(file)) used.push(file);
    return readFileSync(path, "utf8").replace(/^﻿/, "");
  };
  const number = (file, column, value, line) => {
    const n = Number(value);
    if (value === undefined || value.trim() === "" || !Number.isFinite(n)) {
      throw new PackError(`${file}: column "${column}", line ${line}: "${value}" is not a number`);
    }
    return n;
  };
  return {
    text,
    /** Rows as objects. `numeric` columns become numbers; every named column must exist. */
    table(file, columns, numeric = []) {
      const [header, ...rows] = parseCsv(text(file));
      if (!header) throw new PackError(`${file}: the file is empty`);
      for (const column of [...columns, ...numeric]) {
        if (!header.includes(column)) throw new PackError(`${file}: column "${column}" is missing (found: ${header.join(", ")})`);
      }
      if (rows.length === 0) throw new PackError(`${file}: there are no rows`);
      return rows.map((cells, r) => Object.fromEntries(header.map((name, i) =>
        [name, numeric.includes(name) ? number(file, name, cells[i], r + 2) : cells[i]])));
    },
    /** A table of numbers without a header, which must have this shape. */
    matrix(file, height, width) {
      const rows = parseCsv(text(file)).map((cells, r) => cells.map((cell, c) => number(file, String(c + 1), cell, r + 1)));
      if (rows.length !== height || rows.some((row) => row.length !== width)) {
        throw new PackError(`${file}: expected ${height} rows of ${width} numbers, found ${rows.length} rows of ${rows[0]?.length ?? 0}`);
      }
      return rows;
    },
    json(file) {
      try { return JSON.parse(text(file)); } catch (error) {
        if (error instanceof PackError) throw error;
        throw new PackError(`${file}: not valid JSON`);
      }
    },
    /** The files read since the last call. */
    takeFiles() { const files = used; used = []; return files.sort(); },
  };
}

/** A two-column table of name and value, as an object. */
function pairs(read, file, key, value) {
  return Object.fromEntries(read.table(file, [key], [value]).map((row) => [row[key], row[value]]));
}
function need(file, object, names) {
  for (const name of names) if (!(name in object)) throw new PackError(`${file}: the row "${name}" is missing`);
  return object;
}
function byClass(file, rows, column) {
  return CLASSES.map((name) => {
    const row = rows.find((r) => r[column] === name);
    if (!row) throw new PackError(`${file}: no row for the class "${name}" in column "${column}"`);
    return row;
  });
}
function confusion(read, file, prefix) {
  const rows = read.table(file, [""], CLASSES.map((name) => `${prefix}${name}`));
  return CLASSES.map((name) => {
    const row = rows.find((r) => r[""] === `True_${name}`);
    if (!row) throw new PackError(`${file}: no row "True_${name}"`);
    return CLASSES.map((predicted) => row[`${prefix}${predicted}`]);
  });
}
const total = (matrix) => matrix.flat().reduce((a, b) => a + b, 0);
const diagonal = (matrix) => matrix.reduce((sum, row, i) => sum + row[i], 0);

function histogram(values, edges, last) {
  const counts = new Array(edges.length).fill(0);
  for (const v of values) {
    let bin = edges.length - 1;
    while (bin > 0 && v < edges[bin]) bin--;
    counts[bin]++;
  }
  return { edges: [...edges, last], counts };
}
function evenly(list, count) {
  if (list.length <= count) return list;
  return Array.from({ length: count }, (_, i) => list[Math.round((i * (list.length - 1)) / (count - 1))]);
}

/** Exact to six decimals: whole millionths above the smallest value, two or four bytes each. */
function packMatrix(rows) {
  const flat = rows.flat();
  const min = Math.min(...flat), max = Math.max(...flat);
  if (max === min) return { constant: min };
  const steps = flat.map((v) => Math.round((v - min) * 1e6));
  const bytes = Math.max(...steps) > 0xffff ? 4 : 2;
  const buffer = Buffer.alloc(steps.length * bytes);
  steps.forEach((step, i) => (bytes === 2 ? buffer.writeUInt16LE(step, i * 2) : buffer.writeUInt32LE(step, i * 4)));
  return { min, max, bytes, data: buffer.toString("base64") };
}

/* ---------- sections ---------- */

function packFusion(read, n) {
  const metricsFile = `${FUSION}/06_modality_comparison/modality_accuracy.csv`;
  const rows = read.table(metricsFile, ["Modality"], ["Accuracy", "Precision", "Recall", "F1"]);
  const modality = (name) => {
    const row = rows.find((r) => r.Modality === name);
    if (!row) throw new PackError(`${metricsFile}: no row for "${name}" in column "Modality"`);
    return { name, accuracy: row.Accuracy, precision: row.Precision, recall: row.Recall, f1: row.F1 };
  };
  const modalities = ["Fused", "Img_Only", "EEG_Only", "Fixed_Alpha_0.5"].map(modality);

  const overallFile = `${FUSION}/01_core_metrics/overall_metrics.csv`;
  const overall = need(overallFile, pairs(read, overallFile, "Metric", "Value"), ["Accuracy"]);
  const confusionFile = `${FUSION}/01_core_metrics/confusion_matrix.csv`;
  const matrix = confusion(read, confusionFile, "Predicted_");
  if (total(matrix) !== n) throw new PackError(`${confusionFile}: the cells add up to ${total(matrix)}, but there are ${n} predictions`);
  if (!close(diagonal(matrix) / n, overall.Accuracy)) throw new PackError(`${overallFile}: Accuracy is ${overall.Accuracy}, but the confusion matrix gives ${diagonal(matrix) / n}`);
  if (!close(modalities[0].accuracy, overall.Accuracy)) throw new PackError(`${metricsFile}: Fused accuracy is ${modalities[0].accuracy}, but ${overallFile} says ${overall.Accuracy}`);

  const gainFile = `${FUSION}/06_modality_comparison/fusion_gain.csv`;
  const gainRows = read.table(gainFile, ["Metric"], ["Fused", "Best_Single", "Gain", "Pct_Improvement"]);
  gainRows.forEach((row, i) => {
    if (!close(row.Gain, row.Fused - row.Best_Single, 1e-6)) throw new PackError(`${gainFile}: column "Gain", line ${i + 2} is not Fused minus Best_Single`);
  });
  const gain = gainRows
    .map((row) => ({ metric: row.Metric, fused: row.Fused, bestSingle: row.Best_Single, gain: row.Gain, percent: row.Pct_Improvement }));

  const oracleFile = `${FUSION}/06_modality_comparison/oracle_analysis.csv`;
  const oracle = need(oracleFile, pairs(read, oracleFile, "Metric", "Value"),
    ["oracle_accuracy", "oracle_n_correct", "img_only_correct", "eeg_only_correct", "both_correct", "both_wrong"]);
  const counted = oracle.img_only_correct + oracle.eeg_only_correct + oracle.both_correct + oracle.both_wrong;
  if (counted !== n) throw new PackError(`${oracleFile}: the four groups add up to ${counted}, but there are ${n} predictions`);

  // this file ties the comparison with a fixed weight to the same run and the same samples
  const mcnemarFile = "results/pseudo_dyad/adaptive_vs_fixed_mcnemar.json";
  const mcnemar = need(mcnemarFile, read.json(mcnemarFile),
    ["n", "acc_adaptive", "acc_fixed", "delta_pp", "mcnemar_b", "mcnemar_c", "mcnemar_p", "boot_ci_pp"]);
  if (mcnemar.n !== n) throw new PackError(`${mcnemarFile}: n is ${mcnemar.n}, but there are ${n} predictions`);
  if (!close(mcnemar.acc_adaptive, modalities[0].accuracy)) throw new PackError(`${mcnemarFile}: acc_adaptive is ${mcnemar.acc_adaptive}, but ${metricsFile} says ${modalities[0].accuracy} for Fused`);
  // b counts the samples only the adaptive weight got right: (b − c) / n is the difference in accuracy
  if (!close(((mcnemar.mcnemar_b - mcnemar.mcnemar_c) / n) * 100, mcnemar.delta_pp, 1e-6)) {
    throw new PackError(`${mcnemarFile}: (mcnemar_b − mcnemar_c) / n is not delta_pp, so b and c are not "only adaptive right" and "only fixed right"`);
  }
  if (!close(mcnemar.acc_fixed, modalities[3].accuracy)) throw new PackError(`${mcnemarFile}: acc_fixed is ${mcnemar.acc_fixed}, but ${metricsFile} says ${modalities[3].accuracy} for Fixed_Alpha_0.5`);

  return {
    modalities,
    confusion: matrix,
    gain,
    oracle: {
      accuracy: oracle.oracle_accuracy, correct: oracle.oracle_n_correct, imgOnly: oracle.img_only_correct,
      eegOnly: oracle.eeg_only_correct, both: oracle.both_correct, neither: oracle.both_wrong,
    },
    adaptiveVsFixed: {
      adaptive: mcnemar.acc_adaptive, fixed: mcnemar.acc_fixed, deltaPoints: mcnemar.delta_pp,
      onlyAdaptiveRight: mcnemar.mcnemar_b, onlyFixedRight: mcnemar.mcnemar_c, p: mcnemar.mcnemar_p,
      ciPoints: mcnemar.boot_ci_pp,
    },
  };
}

function packClasses(read, n) {
  const file = `${FUSION}/01_core_metrics/classification_report.csv`;
  const rows = byClass(file, read.table(file, ["Class"], ["Precision", "Recall", "F1", "Support"]), "Class");
  const support = rows.reduce((sum, row) => sum + row.Support, 0);
  if (support !== n) throw new PackError(`${file}: Support adds up to ${support}, but there are ${n} predictions`);
  return { report: rows.map((row) => ({ name: row.Class, precision: row.Precision, recall: row.Recall, f1: row.F1, support: row.Support })) };
}

function packCalibrate(read) {
  const file = `${FUSION}/03_fuzzy_params/learned_temperatures.csv`;
  const t = need(file, pairs(read, file, "Modality", "Temperature"), ["img", "eeg"]);
  return { temperatures: { img: t.img, eeg: t.eeg } };
}

function packEntropy(read, predictions) {
  const file = `${FUSION}/02_entropy_alpha/entropy_alpha_by_class.csv`;
  const rows = byClass(file, read.table(file, ["Class"], ["N_Samples", "Entropy_Img_Mean", "Entropy_Img_Std", "Entropy_EEG_Mean", "Entropy_EEG_Std"]), "Class");
  const max = Math.log(CLASSES.length);
  return {
    max,
    byClass: rows.map((row) => ({
      name: row.Class, n: row.N_Samples,
      img: { mean: row.Entropy_Img_Mean, std: row.Entropy_Img_Std }, eeg: { mean: row.Entropy_EEG_Mean, std: row.Entropy_EEG_Std },
    })),
    histogram: {
      img: histogram(predictions.map((p) => p.Entropy_Img), ENTROPY_EDGES, max),
      eeg: histogram(predictions.map((p) => p.Entropy_EEG), ENTROPY_EDGES, max),
    },
  };
}

function packFuzzify(read) {
  const file = `${FUSION}/03_fuzzy_params/membership_params.csv`;
  const rows = read.table(file, ["Modality", "Type", "Parameter"], ["Value"]);
  const value = (modality, type, parameter) => {
    const row = rows.find((r) => r.Modality === modality && r.Type === type && r.Parameter === parameter);
    if (!row) throw new PackError(`${file}: no row for ${modality}, ${type}, ${parameter}`);
    return row.Value;
  };
  const params = (modality) => ({
    reliable: { center: value(modality, "reliable", "center"), sigma: value(modality, "reliable", "sigma") },
    unreliable: { center: value(modality, "unreliable", "center"), sigma: value(modality, "unreliable", "sigma") },
  });
  const curve = (modality) => {
    const points = evenly(read.table(`${FUSION}/03_fuzzy_params/membership_curves_${modality}.csv`, [], ["Entropy", "Mu_Reliable", "Mu_Unreliable"]), 51);
    return { entropy: points.map((p) => round(p.Entropy)), reliable: points.map((p) => round(p.Mu_Reliable)), unreliable: points.map((p) => round(p.Mu_Unreliable)) };
  };
  return { params: { img: params("img"), eeg: params("eeg") }, curves: { img: curve("img"), eeg: curve("eeg") } };
}

const RULES = ["R1: Img_Reliable & EEG_Unreliable", "R2: Img_Unreliable & EEG_Reliable", "R3: Both_Reliable", "R4: Both_Unreliable"];

function packRules(read, n) {
  const coverageFile = `${FUSION}/04_rule_analysis/rule_coverage.csv`;
  const coverage = read.table(coverageFile, ["Rule_Name"], ["Rule_ID", "Total_Samples", "Active_Samples", "Coverage_Pct", "Mean_Firing", "Max_Firing"]);
  const rules = RULES.map((name, id) => {
    const row = coverage.find((r) => r.Rule_Name === name && r.Rule_ID === id);
    if (!row) throw new PackError(`${coverageFile}: no row for rule ${id}, "${name}"`);
    if (row.Total_Samples !== n) throw new PackError(`${coverageFile}: Total_Samples is ${row.Total_Samples} for "${name}", but there are ${n} predictions`);
    if (!close(row.Coverage_Pct, (row.Active_Samples / n) * 100, 1e-6)) throw new PackError(`${coverageFile}: Coverage_Pct of "${name}" is not Active_Samples / Total_Samples in percent`);
    return { name, active: row.Active_Samples, percent: row.Coverage_Pct, mean: row.Mean_Firing, max: row.Max_Firing };
  });

  const heatFile = `${FUSION}/04_rule_analysis/rule_firing_heatmap.csv`;
  const heat = byClass(heatFile, read.table(heatFile, ["Class"], ["R1", "R2", "R3", "R4"]), "Class");

  const firingFile = `${FUSION}/04_rule_analysis/firing_strengths.csv`;
  const firing = read.table(firingFile, ["Sample_ID"], ["Dominant_Rule"]);
  if (firing.length !== n) throw new PackError(`${firingFile}: ${firing.length} rows, but there are ${n} predictions`);
  const dominant = RULES.map((_, id) => firing.filter((row) => row.Dominant_Rule === id).length);
  if (dominant.reduce((a, b) => a + b, 0) !== n) throw new PackError(`${firingFile}: column "Dominant_Rule" has a value that is not 0, 1, 2 or 3`);

  return { rules, meanByClass: heat.map((row) => [row.R1, row.R2, row.R3, row.R4]), dominant };
}

function packDefuzzify(read, n) {
  const consequentsFile = `${FUSION}/03_fuzzy_params/rule_consequents.csv`;
  const rows = read.table(consequentsFile, ["Rule_Name"], ["Rule_ID", "Beta_Raw", "Alpha_Consequent"]);
  const consequents = RULES.map((name, id) => {
    const row = rows.find((r) => r.Rule_Name === name && r.Rule_ID === id);
    if (!row) throw new PackError(`${consequentsFile}: no row for rule ${id}, "${name}"`);
    return { name, beta: row.Beta_Raw, alpha: row.Alpha_Consequent };
  });

  const scatterFile = `${FUSION}/02_entropy_alpha/entropy_alpha_scatter.csv`;
  const scatter = read.table(scatterFile, ["Sample_ID"], ["Entropy_Img", "Entropy_EEG", "Entropy_Diff", "Alpha", "Correct"]);
  if (scatter.length !== n) throw new PackError(`${scatterFile}: ${scatter.length} rows, but there are ${n} predictions`);
  scatter.forEach((row, i) => {
    if (!close(row.Entropy_Diff, row.Entropy_Img - row.Entropy_EEG, 1e-5)) {
      throw new PackError(`${scatterFile}: column "Entropy_Diff", line ${i + 2}: expected Entropy_Img minus Entropy_EEG`);
    }
  });
  const alphas = scatter.map((row) => row.Alpha);

  const correlationFile = `${FUSION}/02_entropy_alpha/entropy_alpha_correlation.csv`;
  const c = need(correlationFile, pairs(read, correlationFile, "Metric", "Value"),
    ["entropy_diff_vs_alpha_pearson_r", "entropy_diff_vs_alpha_spearman_rho", "alpha_mean", "alpha_std"]);

  const classFile = `${FUSION}/02_entropy_alpha/entropy_alpha_by_class.csv`;
  const classes = byClass(classFile, read.table(classFile, ["Class"], ["Alpha_Mean", "Alpha_Std", "Alpha_Min", "Alpha_Max"]), "Class");

  return {
    consequents,
    alpha: {
      mean: c.alpha_mean, std: c.alpha_std, min: Math.min(...alphas), max: Math.max(...alphas),
      histogram: histogram(alphas, Array.from({ length: ALPHA_BINS }, (_, i) => round(i / ALPHA_BINS, 2)), 1),
      byClass: classes.map((row) => ({ name: row.Class, mean: row.Alpha_Mean, std: row.Alpha_Std, min: row.Alpha_Min, max: row.Alpha_Max })),
    },
    /* The page shows ΔH as EEG minus gaze, so that a positive value means "trust gaze". The files
       hold gaze minus EEG: both the differences and the correlations change sign here. */
    deltaH: "eeg minus gaze",
    correlation: { pearson: -c.entropy_diff_vs_alpha_pearson_r, spearman: -c.entropy_diff_vs_alpha_spearman_rho },
    scatter: {
      deltaH: scatter.map((row) => round(row.Entropy_EEG - row.Entropy_Img)),
      alpha: alphas.map((a) => round(a)),
      correct: scatter.map((row) => (row.Correct ? 1 : 0)).join(""),
    },
  };
}

function packVerdict(read, n) {
  const file = `${FUSION}/06_modality_comparison/correction_samples.csv`;
  const rows = read.table(file, ["Correction_Type"], ["Correct_Img", "Correct_EEG", "Correct_Fused"]);
  if (rows.length !== n) throw new PackError(`${file}: ${rows.length} rows, but there are ${n} predictions`);
  const count = (list, key) => {
    const counts = new Map();
    for (const row of list) counts.set(row[key], (counts.get(row[key]) ?? 0) + 1);
    return [...counts].map(([type, value]) => ({ type, count: value })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
  };
  const failuresFile = `${FUSION}/06_modality_comparison/failure_cases.csv`;
  const failures = read.table(failuresFile, ["True_Label", "Fused_Pred", "Failure_Type"], ["Sample_ID", "Alpha", "Entropy_Img", "Entropy_EEG", "Confidence"]);
  const wrong = rows.filter((row) => row.Correct_Fused === 0).length;
  if (failures.length !== wrong) throw new PackError(`${failuresFile}: ${failures.length} rows, but ${file} has ${wrong} samples that the fusion got wrong`);
  return {
    corrections: count(rows, "Correction_Type"),
    failures: {
      total: failures.length,
      byType: count(failures, "Failure_Type"),
      first: failures.slice(0, FAILURES_SHOWN).map((row) => ({
        sample: row.Sample_ID, truth: row.True_Label, predicted: row.Fused_Pred, alpha: round(row.Alpha),
        entropyImg: round(row.Entropy_Img), entropyEeg: round(row.Entropy_EEG), confidence: round(row.Confidence), type: row.Failure_Type,
      })),
    },
  };
}

function packPerturbation(read) {
  const file = `${FUSION}/05_perturbation/perturbation_summary.csv`;
  const rows = read.table(file, ["Condition"], ["N_Samples", "Alpha_Mean_Original", "Alpha_Mean_Perturbed", "Delta_Alpha_Mean", "Accuracy_Original", "Accuracy_Perturbed"]);
  const n = rows[0].N_Samples;
  if (rows.some((row) => row.N_Samples !== n)) throw new PackError(`${file}: column "N_Samples" differs between the conditions`);
  return {
    n,
    conditions: rows.map((row) => ({
      name: row.Condition, alphaBefore: row.Alpha_Mean_Original, alphaAfter: row.Alpha_Mean_Perturbed,
      deltaAlpha: row.Delta_Alpha_Mean, accuracyBefore: row.Accuracy_Original, accuracyAfter: row.Accuracy_Perturbed,
    })),
  };
}

function packGaze(read) {
  const tableFile = "tables/table_comparison.csv";
  const models = read.table(tableFile, ["model"], ["accuracy", "precision_macro", "recall_macro", "f1_macro"])
    .map((row) => ({ name: row.model, accuracy: row.accuracy, precision: row.precision_macro, recall: row.recall_macro, f1: row.f1_macro }));
  const shown = models.find((model) => model.name === "Early (Concat)");
  if (!shown) throw new PackError(`${tableFile}: no row for "Early (Concat)" in column "model"`);

  const predictionsFile = `${GAZE}/predictions.csv`;
  const predictions = read.table(predictionsFile, ["correct"], ["true_label", "pred_label", "pair_id"]);
  const n = predictions.length;
  const confusionFile = `${GAZE}/conf_mat.csv`;
  const matrix = confusion(read, confusionFile, "Pred_");
  if (total(matrix) !== n) throw new PackError(`${confusionFile}: the cells add up to ${total(matrix)}, but ${predictionsFile} has ${n} rows`);
  if (!close(diagonal(matrix) / n, shown.accuracy)) throw new PackError(`${tableFile}: accuracy of Early (Concat) is ${shown.accuracy}, but ${confusionFile} gives ${diagonal(matrix) / n}`);

  const pairFile = `${GAZE}/pair_stats.csv`;
  const pairRows = read.table(pairFile, [], ["pair_id", "correct_count", "total_count", "accuracy"]);
  pairRows.forEach((row, i) => {
    if (!close(row.accuracy, row.correct_count / row.total_count, 1e-9)) throw new PackError(`${pairFile}: column "accuracy", line ${i + 2} is not correct_count / total_count`);
  });
  const pairTotal = pairRows.reduce((sum, row) => sum + row.total_count, 0);
  if (pairTotal !== n) throw new PackError(`${pairFile}: total_count adds up to ${pairTotal}, but ${predictionsFile} has ${n} rows`);

  const rocFile = `${GAZE}/roc_data.csv`;
  const rocRows = read.table(rocFile, ["class"], ["fpr", "tpr", "auc"]);
  const roc = CLASSES.map((name) => {
    const points = rocRows.filter((row) => row.class === name);
    if (points.length === 0) throw new PackError(`${rocFile}: no rows for the class "${name}" in column "class"`);
    const kept = evenly(points, ROC_POINTS);
    return { name, auc: points[0].auc, fpr: kept.map((p) => round(p.fpr)), tpr: kept.map((p) => round(p.tpr)) };
  });

  const tsneFile = `${GAZE}/tsne_coords.csv`;
  const tsne = read.table(tsneFile, ["correct", "label_name"], ["tsne_1", "tsne_2", "label"]);
  tsne.forEach((row, i) => {
    if (CLASSES[row.label] !== row.label_name) throw new PackError(`${tsneFile}: line ${i + 2}: label ${row.label} is not "${row.label_name}"; the colours would name the wrong state`);
  });
  if (tsne.length !== n) throw new PackError(`${tsneFile}: ${tsne.length} rows, but ${predictionsFile} has ${n} rows`);

  return {
    n,
    pairCount: pairRows.length,
    models,
    confusion: matrix,
    pairs: pairRows.map((row) => ({ pair: row.pair_id, correct: row.correct_count, total: row.total_count, accuracy: row.accuracy }))
      .sort((a, b) => a.pair - b.pair),
    roc,
    tsne: {
      x: tsne.map((p) => round(p.tsne_1, 1)), y: tsne.map((p) => round(p.tsne_2, 1)),
      label: tsne.map((p) => p.label).join(""), correct: tsne.map((p) => (p.correct === "True" ? 1 : 0)).join(""),
    },
  };
}

/** Entropy of the recordings themselves, by condition. These are other samples than any model's. */
function packGazeEntropy(read) {
  const file = "raw_result/entropy_analysis/matlab_gaze_summary.csv";
  const rows = byClass(file, read.table(file, ["condition"], ["GroupCount", "mean_spatial_entropy", "std_spatial_entropy"]), "condition");
  return {
    n: rows.reduce((sum, row) => sum + row.GroupCount, 0),
    byCondition: rows.map((row) => ({ name: row.condition, n: row.GroupCount, mean: row.mean_spatial_entropy, std: row.std_spatial_entropy })),
  };
}

function packEegEntropy(read, channels) {
  const file = "raw_result/entropy_analysis/matlab_eeg_summary.csv";
  const rows = byClass(file, read.table(file, ["condition"], ["GroupCount", "mean_mean_entropy", "std_mean_entropy"]), "condition");

  // the two files spell some channels differently (PZ and Pz), in the same order
  const rawFile = "raw_result/entropy_analysis/eeg_entropy_raw_corrected.csv";
  const header = Object.keys(read.table(rawFile, ["condition"])[0]);
  const columns = channels.map((channel) => {
    const column = header.find((name) => name.toUpperCase() === channel.toUpperCase());
    if (!column) throw new PackError(`${rawFile}: column "${channel}" is missing (found: ${header.join(", ")})`);
    return column;
  });
  const raw = read.table(rawFile, ["condition"], columns);
  const byChannel = rows.map((summary) => {
    const own = raw.filter((row) => row.condition === summary.condition);
    if (own.length !== summary.GroupCount) throw new PackError(`${rawFile}: ${own.length} rows for the condition "${summary.condition}", but ${file} counts ${summary.GroupCount}`);
    return columns.map((column) => round(own.reduce((sum, row) => sum + row[column], 0) / own.length));
  });
  return {
    n: raw.length,
    byCondition: rows.map((row) => ({ name: row.condition, n: row.GroupCount, mean: row.mean_mean_entropy, std: row.std_mean_entropy })),
    channels,
    byChannel,
  };
}

/** Grad-CAM is computed on a limited number of samples, which only the analysis script states. */
function packGradcam(read) {
  const scriptFile = "python_scripts/analyze_eeg.py";
  const script = read.text(scriptFile);
  const limit = /def run_gradcam_analysis[\s\S]*?max_samples\s*=\s*(\d+)/.exec(script)?.[1];
  if (!limit) throw new PackError(`${scriptFile}: run_gradcam_analysis no longer passes max_samples, so the number of samples is unknown`);
  const table = (file, key) => read.table(file, [key], CLASSES).map((row) => ({ name: row[key], values: CLASSES.map((c) => row[c]) }));
  const profileFile = "figures/gradcam_matlab/gradcam_frequency_profile.csv";
  const profile = read.table(profileFile, [], ["Frequency_Hz", ...CLASSES]);
  return {
    limit: Number(limit),
    byBand: table("figures/gradcam_matlab/gradcam_band_stats.csv", "Row"),
    byFrequency: { hz: profile.map((p) => p.Frequency_Hz), values: CLASSES.map((name) => profile.map((p) => p[name])) },
  };
}

const BANDS = ["broadband", "delta", "theta", "alpha", "beta", "gamma"];
const MEASURES = ["PLV", "PLI", "wPLI", "Coherence", "Power_Corr", "Phase_Diff", "Time_Corr"];

function packEeg(read) {
  const overallFile = `${EEG}/core_metrics/overall_metrics.csv`;
  const overall = need(overallFile, pairs(read, overallFile, "Metric", "Value"), ["Accuracy", "Macro_Precision", "Macro_Recall", "Macro_F1"]);
  const confusionFile = `${EEG}/core_metrics/confusion_matrix.csv`;
  const matrix = confusion(read, confusionFile, "Predicted_");
  const n = total(matrix);
  if (!close(diagonal(matrix) / n, overall.Accuracy)) throw new PackError(`${overallFile}: Accuracy is ${overall.Accuracy}, but the confusion matrix gives ${diagonal(matrix) / n}`);

  const channelFile = `${EEG}/ibs_connectivity/channel_names.csv`;
  const channels = read.table(channelFile, ["Channel_Name"], ["Index"]).sort((a, b) => a.Index - b.Index).map((row) => row.Channel_Name);
  const size = channels.length;
  const matrices = {};
  for (const name of CLASSES) for (const band of BANDS) for (const measure of MEASURES) {
    matrices[`${name}|${band}|${measure}`] = packMatrix(read.matrix(`${EEG}/ibs_connectivity/ibs_mean_by_class/${name}_${band}_${measure}.csv`, size, size));
  }

  return {
    n,
    metrics: { accuracy: overall.Accuracy, precision: overall.Macro_Precision, recall: overall.Macro_Recall, f1: overall.Macro_F1 },
    confusion: matrix,
    ibs: { channels, bands: BANDS, measures: MEASURES, matrices },
  };
}

/** The numbers the page quotes must be the ones in the files they name. */
function checkQuoted(quoted, gaze, perturbation) {
  const problems = [];
  const expect = (name, field, actual) => {
    if (quoted?.[name]?.[field] !== actual) problems.push(`quoted.json: ${name}.${field} is ${quoted?.[name]?.[field]}, but the files give ${actual}`);
  };
  const shown = gaze.models.find((model) => model.name === "Early (Concat)");
  expect("gazeEarlyConcat", "value", round(shown.accuracy));
  expect("gazeEarlyConcat", "n", gaze.n);
  const condition = perturbation.conditions.find((c) => c.name === `eeg_noise_${quoted?.eegNoise?.level}`);
  if (!condition) problems.push(`quoted.json: eegNoise.level is ${quoted?.eegNoise?.level}, which the perturbation summary does not have`);
  else { expect("eegNoise", "value", round(condition.accuracyAfter)); expect("eegNoise", "n", perturbation.n); }
  if (problems.length) throw new PackError(problems.join("\n"));
}

/* ---------- the whole file ---------- */

/** Everything the detail pages show, or a PackError naming the first thing that is wrong. */
export function packDetails(analysisDir, quoted) {
  const read = reader(analysisDir);
  const section = (source, data) => ({ source: { kind: "real", ...source, files: read.takeFiles() }, ...data });

  const predictionsFile = `${FUSION}/01_core_metrics/predictions.csv`;
  const predictions = read.table(predictionsFile, ["True_Label", "Pred_Label"], ["Correct", "Alpha", "Entropy_Img", "Entropy_EEG"]);
  const n = predictions.length;
  predictions.forEach((row, i) => {
    if (!CLASSES.includes(row.True_Label)) throw new PackError(`${predictionsFile}: column "True_Label", line ${i + 2}: "${row.True_Label}" is not a class`);
    if ((row.True_Label === row.Pred_Label ? 1 : 0) !== row.Correct) throw new PackError(`${predictionsFile}: column "Correct", line ${i + 2} disagrees with the two labels`);
  });
  read.takeFiles();

  const fusionRun = { run: "multimodal_fuzzy_fusion/full", split: SAMPLE_LEVEL, n };
  const withPredictions = (data) => { read.table(predictionsFile, ["Sample_ID"]); return data; };

  const sections = {};
  sections.fusion = section(fusionRun, packFusion(read, n));
  sections.classes = section(fusionRun, packClasses(read, n));
  sections.calibrate = section(fusionRun, packCalibrate(read));
  sections.entropy = section(fusionRun, withPredictions(packEntropy(read, predictions)));
  sections.fuzzify = section(fusionRun, packFuzzify(read));
  sections.rules = section(fusionRun, packRules(read, n));
  sections.defuzzify = section(fusionRun, packDefuzzify(read, n));
  sections.verdict = section(fusionRun, packVerdict(read, n));
  const perturbation = packPerturbation(read);
  sections.perturbation = section({ ...fusionRun, n: perturbation.n }, perturbation);
  const gaze = packGaze(read);
  sections.gaze = section({ run: "gaze_earlyfusion/concat", split: null, n: gaze.n, pairs: gaze.pairCount }, gaze);
  const gazeEntropy = packGazeEntropy(read);
  sections.gazeEntropy = section({ run: "entropy_analysis", split: null, n: gazeEntropy.n }, gazeEntropy);
  const eeg = packEeg(read);
  sections.eeg = section({ run: "dualEEG/old_eeg", split: SAMPLE_LEVEL, n: eeg.n }, eeg);
  const gradcam = packGradcam(read);
  sections.gradcam = section({ run: "dualEEG/old_eeg", split: SAMPLE_LEVEL, n: gradcam.limit, atMost: true }, gradcam);
  const eegEntropy = packEegEntropy(read, eeg.ibs.channels);
  sections.eegEntropy = section({ run: "entropy_analysis", split: null, n: eegEntropy.n }, eegEntropy);

  checkQuoted(quoted, gaze, perturbation);
  return { version: 1, classes: CLASSES, sections };
}

export const serialize = (details) => JSON.stringify(details);

function main(argv) {
  const option = (name, fallback) => { const i = argv.indexOf(name); return i < 0 ? fallback : resolve(argv[i + 1] ?? ""); };
  const analysis = option("--analysis", DEFAULT_ANALYSIS), out = option("--out", DEFAULT_OUT), quoted = option("--quoted", QUOTED);
  try {
    if (!existsSync(analysis)) throw new PackError(`the folder ${analysis} does not exist (pass --analysis)`);
    const text = serialize(packDetails(analysis, JSON.parse(readFileSync(quoted, "utf8"))));
    if (Buffer.byteLength(text) > MAX_BYTES) throw new PackError(`the output is ${Buffer.byteLength(text)} bytes, more than ${MAX_BYTES}`);
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, OUTPUT_NAME), text);
    const details = JSON.parse(text);
    console.log(`${OUTPUT_NAME}: ${(Buffer.byteLength(text) / 1024).toFixed(0)} KB · ${Object.keys(details.sections).length} sections`);
    for (const [name, { source }] of Object.entries(details.sections)) {
      console.log(`  ${name.padEnd(13)} ${source.run} · n ${source.atMost ? "≤ " : ""}${source.n}${source.split ? ` · ${source.split} split` : ""} · ${source.files.length} files`);
    }
  } catch (error) {
    if (!(error instanceof PackError)) throw error;
    console.error(`pack_hyperscan_details: nothing was written.\n${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
