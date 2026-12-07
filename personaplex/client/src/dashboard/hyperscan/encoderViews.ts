/* The detail pages of the two encoders, panels I and II. Each encoder was also evaluated on its
   own: those are other runs, and for gaze other samples, than the fusion run, so every block names
   its own source and no number here is set beside one of the fusion run. */
import type { CellId } from "./cells";
import { bars, confusion, count, esc, figures, fixed, heat, legend, lines, pct, scatter, table, tiny } from "./charts";
import { CLASS_COLORS } from "./data";
import { block, realSource, withResults, type Picks, type View } from "./detailViews";
import { isUniform, matrixKey, unpackMatrix, type Details } from "./details";
import { pseudoBlocks } from "./pseudoViews";

const SHOWN_MODEL = "Early (Concat)";
const spread = (s: { mean: number; std: number }, digits = 3) => `${s.mean.toFixed(digits)} ± ${s.std.toFixed(digits)}`;
const mean = (rows: number[][]) => { const flat = rows.flat(); return flat.reduce((a, b) => a + b, 0) / flat.length; };

const gazePage: View = (ctx) => withResults(ctx, "gaze", (s, all) => {
  const src = realSource(s.source), entropy = all.sections.gazeEntropy;
  const classes = all.classes.map((c) => c.toUpperCase());
  return block(`${count(s.models.length)} WAYS TO JOIN THE TWO GAZE MAPS`,
      `<p>Evaluated on ${count(s.n)} samples from ${count(s.pairCount)} pairs. The page shows ${esc(SHOWN_MODEL)}. `
      + "This is not the GAZE ONLY figure of the fusion run, which was measured on other samples.</p>"
      + table(["MODEL", "ACCURACY", "PRECISION", "RECALL", "F1"], s.models.map((m) =>
        [{ text: m.name.toUpperCase(), cls: m.name === SHOWN_MODEL ? "best" : "" }, pct(m.accuracy), pct(m.precision), pct(m.recall), pct(m.f1)])), src, "two")
    + block(`CONFUSION · ${SHOWN_MODEL.toUpperCase()}`, confusion(s.confusion, all.classes), src)
    + block("ACCURACY · BY PAIR", bars(s.pairs.map((p) => ({ label: `PAIR ${p.pair}`, value: p.accuracy, text: `${pct(p.accuracy)} · ${count(p.correct)} / ${count(p.total)}`, color: "var(--pink)" })), 1), src)
    + block("ROC · EACH STATE AGAINST THE OTHER TWO",
      lines(s.roc.map((r, i) => ({ name: `${r.name.toUpperCase()} · AUC ${fixed(r.auc, 3)}`, color: CLASS_COLORS[i], x: r.fpr, y: r.tpr })), "FALSE POSITIVE RATE", "TRUE POSITIVE RATE", { x: [0, 1], y: [0, 1] }), src)
    + block("t-SNE OF THE ENCODER'S FEATURES · ONE DOT PER SAMPLE",
      scatter(s.tsne.x, s.tsne.y, [...s.tsne.label].map(Number), CLASS_COLORS, "t-SNE 1", "t-SNE 2") + legend(classes.map((name, i) => ({ name, color: CLASS_COLORS[i] }))), src)
    + block("SPATIAL ENTROPY OF THE GAZE MAPS · BY CONDITION",
      table(["CONDITION", "RECORDINGS", "MEAN ± STD"], entropy.byCondition.map((c) => [c.name.toUpperCase(), count(c.n), spread(c)])), realSource(entropy.source));
});

/** The pick, or the first one when the file has no such band or measure. */
const picked = (ibs: Details["sections"]["eeg"]["ibs"], classes: string[], picks: Picks) => ({
  state: classes[picks.ibsClass] ? picks.ibsClass : 0,
  band: ibs.bands.includes(picks.ibsBand) ? picks.ibsBand : ibs.bands[0],
  measure: ibs.measures.includes(picks.ibsMeasure) ? picks.ibsMeasure : ibs.measures[0],
});

const picker = (label: string, key: string, options: { value: string | number; text: string }[], current: string | number) =>
  `<div class="d-picks"><span>${esc(label)}</span>${options.map((o) =>
    `<button type="button" data-pick="${esc(`${key}:${o.value}`)}" aria-pressed="${o.value === current}">${esc(o.text)}</button>`).join("")}</div>`;

const eegPage: View = (ctx) => withResults(ctx, "eeg", (s, all) => {
  const src = realSource(s.source), ibs = s.ibs, size = ibs.channels.length;
  const { state, band, measure } = picked(ibs, all.classes, ctx.picks);
  const packed = ibs.matrices[matrixKey(all.classes[state], band, measure)];
  const matrix = unpackMatrix(packed, size);
  const name = measure.replace(/_/g, " ").toUpperCase();
  const pickers = picker("STATE", "ibsClass", all.classes.map((c, i) => ({ value: i, text: c.toUpperCase() })), state)
    + picker("BAND", "ibsBand", ibs.bands.map((b) => ({ value: b, text: b.toUpperCase() })), band)
    + picker("MEASURE", "ibsMeasure", ibs.measures.map((m) => ({ value: m, text: m.replace(/_/g, " ").toUpperCase() })), measure);
  const drawn = matrix === null ? '<p class="d-uniform">THIS MATRIX IS NOT IN THE FILE</p>'
    : isUniform(packed) ? `<p class="d-uniform">EVERY PAIR OF CHANNELS HAS THE SAME VALUE, ${matrix[0][0].toFixed(6)} · THERE IS NO PATTERN TO DRAW</p>`
    : heat(matrix, ibs.channels, ibs.channels)
      + figures([{ label: "SMALLEST", text: Math.min(...matrix.flat()).toFixed(6) }, { label: "LARGEST", text: Math.max(...matrix.flat()).toFixed(6) }, { label: "MEAN", text: mean(matrix).toFixed(6) }]);
  const byBand = table(["BAND", ...all.classes.map((c) => c.toUpperCase())], ibs.bands.map((b) => [b.toUpperCase(), ...all.classes.map((c) => {
    const rows = unpackMatrix(ibs.matrices[matrixKey(c, b, measure)], size);
    return rows ? mean(rows).toFixed(6) : "—";
  })]));
  const gradcam = all.sections.gradcam, entropy = all.sections.eegEntropy;
  const lo = Math.min(...entropy.byChannel.flat()), hi = Math.max(...entropy.byChannel.flat());
  return block("THE EEG ENCODER ON ITS OWN",
      "<p>This is the EEG encoder's own run, not the EEG ONLY figure of the fusion run.</p>"
      + figures([{ label: "ACCURACY", text: pct(s.metrics.accuracy), cls: "c" }, { label: "PRECISION", text: pct(s.metrics.precision) }, { label: "RECALL", text: pct(s.metrics.recall) }, { label: "F1", text: pct(s.metrics.f1) }])
      + confusion(s.confusion, all.classes), src)
    + block(`INTER-BRAIN SYNCHRONY · ${name} · ROWS: PLAYER A'S CHANNELS · COLUMNS: PLAYER B'S`, pickers + drawn, src, "two")
    + block(`${name} · MEAN OVER ALL PAIRS OF CHANNELS`, byBand, src)
    + block("GRAD-CAM · WHERE THE ENCODER LOOKS · BY BAND",
      table(["BAND", ...all.classes.map((c) => c.toUpperCase())], gradcam.byBand.map((b) => [b.name.toUpperCase(), ...b.values.map(tiny)]))
      + lines(gradcam.byFrequency.values.map((y, i) => ({ name: all.classes[i].toUpperCase(), color: CLASS_COLORS[i], x: gradcam.byFrequency.hz, y })), "Hz", "GRAD-CAM", undefined, (v) => (Number.isInteger(v) ? String(v) : tiny(v))),
      realSource(gradcam.source))
    + block("ENTROPY OF THE EEG RECORDINGS · BY CONDITION",
      table(["CONDITION", "RECORDINGS", "MEAN ± STD"], entropy.byCondition.map((c) => [c.name.toUpperCase(), count(c.n), spread(c)]))
      + table(["CHANNEL", ...entropy.byCondition.map((c) => c.name.toUpperCase())], entropy.channels.map((channel, i) =>
        [channel.toUpperCase(), ...entropy.byChannel.map((row) => ({ text: fixed(row[i], 4), shade: hi > lo ? (row[i] - lo) / (hi - lo) : 0 }))])),
      realSource(entropy.source))
    + pseudoBlocks(all);
});

export const ENCODER_VIEWS: Partial<Record<CellId, View>> = { gaze: gazePage, eeg: eegPage };
