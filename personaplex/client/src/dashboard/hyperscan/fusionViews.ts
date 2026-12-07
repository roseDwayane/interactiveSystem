/* The detail pages of the fusion gate: the two cells of the header, the six steps and panel III.
   Their numbers are the real results of the fusion run; where a page also shows the replayed
   trace, that part is a block of its own with its own source. */
import type { CellId } from "./cells";
import { bars, confusion, count, figures, fixed, grouped, lines, pct, scatter, signed, table } from "./charts";
import { RULE_NAMES, block, realSource, replaySource, withResults, type View } from "./detailViews";
import type { Details } from "./details";

const GAZE = "var(--pink)", EEG = "var(--cyan)", FUSED = "var(--violet)", RIGHT = "var(--green)", WRONG = "var(--amber)";
const MODALITY: Record<string, { label: string; color: string }> = {
  Fused: { label: "FUSED · ADAPTIVE α", color: FUSED },
  Img_Only: { label: "GAZE ONLY", color: GAZE },
  EEG_Only: { label: "EEG ONLY", color: EEG },
  "Fixed_Alpha_0.5": { label: "FIXED α 0.5", color: "var(--dim)" },
};
const RULE_SHORT = RULE_NAMES;
const CORRECTION: Record<string, string> = {
  all_correct: "BOTH RIGHT → FUSED RIGHT",
  fusion_used_img: "ONLY GAZE RIGHT → FUSED RIGHT",
  fusion_used_eeg: "ONLY EEG RIGHT → FUSED RIGHT",
  fusion_rescued_both_wrong: "BOTH WRONG → FUSED RIGHT",
  fusion_broke_img_correct: "ONLY GAZE RIGHT → FUSED WRONG",
  fusion_broke_eeg_correct: "ONLY EEG RIGHT → FUSED WRONG",
  all_wrong: "BOTH WRONG → FUSED WRONG",
};
const plain = (type: string) => type.replace(/_/g, " ").toUpperCase();
const points = (x: number) => `${signed(x, 2)} pp`;
const pValue = (p: number) => (p < 0.001 ? `p = ${p.toExponential(1)}` : `p = ${p.toFixed(3)}`);
const spread = (s: { mean: number; std: number }, digits = 3) => `${s.mean.toFixed(digits)} ± ${s.std.toFixed(digits)}`;

const accuracyPage: View = (ctx) => withResults(ctx, "fusion", (s, all) => {
  const src = realSource(s.source), o = s.oracle, a = s.adaptiveVsFixed, n = s.source.n;
  const name = (key: string) => MODALITY[key]?.label ?? plain(key);
  return block("ACCURACY ON THE SAME SAMPLES",
      bars(s.modalities.map((m) => ({ label: name(m.name), value: m.accuracy, text: pct(m.accuracy), color: MODALITY[m.name]?.color })), 1)
      + table(["", "ACCURACY", "PRECISION", "RECALL", "F1"], s.modalities.map((m) => [name(m.name), pct(m.accuracy), pct(m.precision), pct(m.recall), pct(m.f1)]))
      + "<p>These come from a sample-level split: other windows of the same pairs are in training. "
      + "II · EEG ENCODER shows the pseudo-dyad checks, and what an EEG model does with whole pairs held out.</p>", src, "two")
    + block("CONFUSION · FUSED", confusion(s.confusion, all.classes), src)
    + block("WHAT FUSION ADDS OVER THE BEST SINGLE MODALITY",
      table(["METRIC", "FUSED", "BEST SINGLE", "GAIN"], s.gain.map((g) => [g.metric.toUpperCase(), pct(g.fused), pct(g.bestSingle), points(g.gain * 100)])), src)
    + block("IF THE RIGHT MODALITY WERE ALWAYS PICKED",
      figures([{ label: "ORACLE ACCURACY", text: pct(o.accuracy) }, { label: "FUSED", text: pct(s.modalities[0].accuracy), cls: "f" }])
      + bars([
        { label: "BOTH RIGHT", value: o.both, text: count(o.both), color: RIGHT }, { label: "ONLY GAZE RIGHT", value: o.imgOnly, text: count(o.imgOnly), color: GAZE },
        { label: "ONLY EEG RIGHT", value: o.eegOnly, text: count(o.eegOnly), color: EEG }, { label: "NEITHER RIGHT", value: o.neither, text: count(o.neither), color: WRONG },
      ], n), src)
    + block("ADAPTIVE α AGAINST A FIXED α OF 0.5",
      figures([
        { label: "ADAPTIVE", text: pct(a.adaptive), cls: "f" }, { label: "FIXED", text: pct(a.fixed) }, { label: "DIFFERENCE", text: points(a.deltaPoints) },
        { label: "McNEMAR", text: pValue(a.p) },
      ])
      + `<p>Only the adaptive weight was right on ${count(a.onlyAdaptiveRight)} samples, only the fixed weight on ${count(a.onlyFixedRight)}. `
      + `95 % interval of the difference: ${signed(a.ciPoints[0], 2)} to ${signed(a.ciPoints[1], 2)} pp.</p>`, src);
});

const phasesPage: View = (ctx) => {
  const d = ctx.trace;
  const replay = block("PHASES OF THE REPLAY", table(["PHASE", "WINDOWS", "LENGTH"],
    d.runs.map(([c, s, e]) => [d.classes[c].toUpperCase(), `${s + 1} – ${e}`, count(e - s)])), replaySource(d));
  return withResults(ctx, "classes", (s) => block("HOW WELL THE FUSED MODEL NAMES EACH STATE",
    table(["STATE", "PRECISION", "RECALL", "F1", "SAMPLES"], s.report.map((r) => [r.name.toUpperCase(), pct(r.precision), pct(r.recall), pct(r.f1), count(r.support)]))
    + bars(s.report.map((r) => ({ label: r.name.toUpperCase(), value: r.support, text: `${count(r.support)} SAMPLES` }))), realSource(s.source), "two")) + replay;
};

const calibratePage: View = (ctx) => {
  const d = ctx.trace;
  const replay = block("τ IN THE REPLAY", figures([{ label: "τ GAZE", text: fixed(d.params.temp_img, 4), cls: "g" }, { label: "τ EEG", text: fixed(d.params.temp_eeg, 4), cls: "c" }]), replaySource(d));
  return withResults(ctx, "calibrate", (s) => block("LEARNED TEMPERATURES",
    figures([{ label: "τ GAZE", text: fixed(s.temperatures.img, 4), cls: "g" }, { label: "τ EEG", text: fixed(s.temperatures.eeg, 4), cls: "c" }])
    + "<p>p = softmax(z / τ). A temperature above 1 softens a prediction; below 1 it sharpens it.</p>", realSource(s.source), "two")) + replay;
};

const binLabels = (edges: number[]) => edges.slice(0, -1).map((edge, i) => `${fixed(edge)}–${fixed(edges[i + 1])}`);

const entropyPage: View = (ctx) => withResults(ctx, "entropy", (s) => {
  const src = realSource(s.source);
  return block("HOW SURE EACH ENCODER IS · SAMPLES PER RANGE OF H",
      grouped(binLabels(s.histogram.img.edges), [
        { name: "GAZE", color: GAZE, values: s.histogram.img.counts }, { name: "EEG", color: EEG, values: s.histogram.eeg.counts },
      ], "SAMPLES") + figures([{ label: "H MAX · ln 3", text: fixed(s.max, 4) }]), src, "two")
    + block("MEAN ± STD OF H · BY STATE", table(["STATE", "SAMPLES", "H GAZE", "H EEG"],
      s.byClass.map((c) => [c.name.toUpperCase(), count(c.n), spread(c.img), spread(c.eeg)])), src);
});

const curves = (s: Details["sections"]["fuzzify"]) => lines([
  { name: "GAZE · RELIABLE", color: GAZE, x: s.curves.img.entropy, y: s.curves.img.reliable },
  { name: "GAZE · UNRELIABLE", color: GAZE, x: s.curves.img.entropy, y: s.curves.img.unreliable, dashed: true },
  { name: "EEG · RELIABLE", color: EEG, x: s.curves.eeg.entropy, y: s.curves.eeg.reliable },
  { name: "EEG · UNRELIABLE", color: EEG, x: s.curves.eeg.entropy, y: s.curves.eeg.unreliable, dashed: true },
], "H", "μ", { y: [0, 1] });

const fuzzifyPage: View = (ctx) => {
  const d = ctx.trace, p = d.params;
  const replay = block("THE CURVES OF THE REPLAY", table(["", "RELIABLE σ", "UNRELIABLE CENTRE", "UNRELIABLE σ"], [
    ["GAZE", fixed(p.s_rel_img, 4), fixed(p.c_unr_img, 4), fixed(p.s_unr_img, 4)], ["EEG", fixed(p.s_rel_eeg, 4), fixed(p.c_unr_eeg, 4), fixed(p.s_unr_eeg, 4)],
  ]), replaySource(d));
  return withResults(ctx, "fuzzify", (s) => {
    const src = realSource(s.source);
    const row = (label: string, m: "img" | "eeg") => [label, fixed(s.params[m].reliable.center, 4), fixed(s.params[m].reliable.sigma, 4), fixed(s.params[m].unreliable.center, 4), fixed(s.params[m].unreliable.sigma, 4)];
    return block("LEARNED MEMBERSHIP CURVES", curves(s), src, "two")
      + block("CENTRE AND WIDTH", table(["", "RELIABLE CENTRE", "RELIABLE σ", "UNRELIABLE CENTRE", "UNRELIABLE σ"], [row("GAZE", "img"), row("EEG", "eeg")]), src);
  }) + replay;
};

const ruleBars = (s: Details["sections"]["rules"]) => bars(s.rules.map((r, i) => ({ label: RULE_SHORT[i], value: r.percent, text: `${fixed(r.percent, 1)} % · ${count(r.active)}` })), 100);

const rulesPage: View = (ctx) => withResults(ctx, "rules", (s, all) => {
  const src = realSource(s.source);
  return block("HOW OFTEN EACH RULE IS ACTIVE", ruleBars(s)
      + table(["RULE", "ACTIVE SAMPLES", "MEAN FIRING", "MAX FIRING", "STRONGEST IN"],
        s.rules.map((r, i) => [RULE_SHORT[i], count(r.active), fixed(r.mean, 4), fixed(r.max, 4), count(s.dominant[i])])), src, "two")
    + block("MEAN FIRING · BY STATE", table(["STATE", "R1", "R2", "R3", "R4"],
      s.meanByClass.map((row, c) => [all.classes[c].toUpperCase(), ...row.map((v) => ({ text: fixed(v, 4), shade: v }))])), src);
});

const alphaFigures = (s: Details["sections"]["defuzzify"]) => figures([
  { label: "MEAN α", text: fixed(s.alpha.mean, 3), cls: "f" }, { label: "STD", text: fixed(s.alpha.std, 3) },
  { label: "RANGE", text: `${fixed(s.alpha.min)} – ${fixed(s.alpha.max)}` },
]);
const consequents = (s: Details["sections"]["defuzzify"]) => table(["RULE", "β", "α IF IT FIRED ALONE"], s.consequents.map((c, i) => [RULE_SHORT[i], signed(c.beta, 4), fixed(c.alpha, 4)]));

const defuzzifyPage: View = (ctx) => withResults(ctx, "defuzzify", (s) => {
  const src = realSource(s.source), h = s.alpha.histogram;
  return block("ΔH AGAINST α · ONE DOT PER SAMPLE",
      scatter(s.scatter.deltaH, s.scatter.alpha, [...s.scatter.correct].map(Number), [WRONG, FUSED], "ΔH · EEG − GAZE", "α", { y: [0, 1] })
      + figures([{ label: "PEARSON r", text: signed(s.correlation.pearson, 3) }, { label: "SPEARMAN ρ", text: signed(s.correlation.spearman, 3) }])
      + "<p>A positive ΔH means that EEG is the less certain one, so α moves towards gaze. Amber dots are samples that the fused model got wrong.</p>", src, "two")
    + block("WHAT EACH RULE VOTES FOR", consequents(s), src)
    + block("α OVER ALL SAMPLES", alphaFigures(s)
      + lines([{ name: "SAMPLES PER BIN OF α", color: FUSED, x: h.counts.map((_, i) => (h.edges[i] + h.edges[i + 1]) / 2), y: h.counts }], "α", "SAMPLES", { x: [0, 1] }, (v) => (Number.isInteger(v) ? count(v) : fixed(v))), src, "two")
    + block("α · BY STATE", table(["STATE", "MEAN ± STD", "MIN", "MAX"], s.alpha.byClass.map((c) => [c.name.toUpperCase(), spread(c), fixed(c.min, 3), fixed(c.max, 3)])), src);
});

const verdictPage: View = (ctx) => withResults(ctx, "verdict", (s) => {
  const src = realSource(s.source), n = s.source.n;
  return block("WHAT THE FUSION DID WITH EACH SAMPLE",
      bars(s.corrections.map((c) => ({ label: CORRECTION[c.type] ?? plain(c.type), value: c.count, text: `${count(c.count)} · ${pct(c.count / n)}`, color: c.type.includes("broke") || c.type === "all_wrong" ? WRONG : RIGHT })), n), src, "two")
    + block("THE SAMPLES IT GOT WRONG", figures([{ label: "WRONG", text: count(s.failures.total) }, { label: "OF ALL SAMPLES", text: pct(s.failures.total / n) }])
      + bars(s.failures.byType.map((f) => ({ label: plain(f.type), value: f.count, text: count(f.count), color: WRONG })), s.failures.total), src)
    + block(`THE FIRST ${s.failures.first.length} OF THEM`, table(["SAMPLE", "TRUTH", "FUSED SAID", "α", "H GAZE", "H EEG", "CONFIDENCE", "KIND"],
      s.failures.first.map((f) => [String(f.sample), f.truth.toUpperCase(), f.predicted.toUpperCase(), fixed(f.alpha, 3), fixed(f.entropyImg, 4), fixed(f.entropyEeg, 4), pct(f.confidence), plain(f.type)])), src, "wide");
});

/** "eeg_noise_0.5" → "EEG NOISE σ 0.5"; a name of another form is shown as it is, in capitals. */
const conditionName = (name: string) => name.toUpperCase().replace(/_/g, " ").replace(/^EEG NOISE /, "EEG NOISE σ ").replace(/^IMG BLUR /, "GAZE BLUR ").replace(/^BOTH NOISE /, "BOTH · NOISE σ ");

const fusionPage: View = (ctx) => {
  const gate = withResults(ctx, "fuzzify", (fuzzify, all) => {
    const rules = all.sections.rules, alpha = all.sections.defuzzify;
    return block("MEMBERSHIP", curves(fuzzify), realSource(fuzzify.source))
      + block("RULES · ACTIVE SAMPLES", ruleBars(rules), realSource(rules.source))
      + block("α", alphaFigures(alpha) + consequents(alpha), realSource(alpha.source));
  });
  const disturbed = withResults(ctx, "perturbation", (s) => block("WHEN ONE INPUT IS DISTURBED",
    `<p>Measured on a subset of ${count(s.n)} samples, so these accuracies and mean α are not to be set beside those over all samples.</p>`
    + table(["DISTURBANCE", "ACCURACY BEFORE", "AFTER", "CHANGE", "MEAN α BEFORE", "AFTER", "CHANGE"], s.conditions.map((c) => [
      conditionName(c.name), pct(c.accuracyBefore, 2), pct(c.accuracyAfter, 2), points((c.accuracyAfter - c.accuracyBefore) * 100),
      fixed(c.alphaBefore, 4), fixed(c.alphaAfter, 4), signed(c.deltaAlpha, 4),
    ])), realSource(s.source), "wide"));
  // one message is enough when the results are not here
  return typeof ctx.results === "object" ? gate + disturbed : gate;
};

export const FUSION_VIEWS: Partial<Record<CellId, View>> = {
  accuracy: accuracyPage, phases: phasesPage, calibrate: calibratePage, entropy: entropyPage, fuzzify: fuzzifyPage,
  rules: rulesPage, defuzzify: defuzzifyPage, verdict: verdictPage, fusion: fusionPage,
};
