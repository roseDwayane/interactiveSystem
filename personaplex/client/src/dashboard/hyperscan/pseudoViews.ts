/* Phase C: the pseudo-dyad checks, at the end of the EEG encoder's page (panel II). They ask whether
   the EEG model uses the interaction of the two players, or who the players are. Most of them come
   from the encoder's own run and samples; the pair-level model and the raw synchrony do not, and
   their blocks say so. Every seed is shown, and no number here is set beside one of another run. */
import { count, esc, figures, fixed, pct, signed, table, type Cell } from "./charts";
import { PACK_COMMAND, block, realSource } from "./detailViews";
import type { Details, PseudoSections } from "./details";
import QUOTED from "./quoted.json";

const points = (x: number) => `${signed(x * 100, 1)} pp`;
const spread = (s: { mean: number; std: number }) => `${pct(s.mean)} ± ${(s.std * 100).toFixed(1)}`;
const pValue = (p: number) => (p < 0.001 ? p.toExponential(1) : p.toFixed(3));
const plain = (name: string) => name.replace(/_/g, " ").toUpperCase();
const SIGNIFICANT = 0.05;
const TOKENS = QUOTED.ibsTokens.value, PER_MEASURE = QUOTED.ibsTokens.value / QUOTED.ibsFeatures.value;

const INTRO = "<p>Each validation sample is given to the model twice: as it was recorded, and with player B replaced by "
  + "player B of another pair in the same state, who never played with player A (a pseudo partner). If the model used "
  + "the interaction of the two players, a pseudo partner would cost it accuracy. Each seed draws other pseudo partners.</p>";

function sampleLevel(s: PseudoSections["pseudoSample"]): string {
  const alone = s.seeds.filter((seed) => seed.p < SIGNIFICANT).length;
  const drops = s.seeds.map((seed) => seed.drop);
  const rows: Cell[][] = s.seeds.map((seed) => [
    String(seed.seed), pct(seed.accuracy), points(seed.drop), count(seed.onlyRealRight), count(seed.onlyPseudoRight),
    { text: pValue(seed.p), cls: seed.p < SIGNIFICANT ? "best" : "" }, `${points(seed.ci[0])} … ${points(seed.ci[1])}`, pValue(seed.bootP),
  ]);
  return block("REAL PARTNER AGAINST A PSEUDO PARTNER · THE MODEL OF THIS PAGE",
    INTRO
    + figures([
      { label: "REAL PARTNER", text: pct(s.real.accuracy), cls: "c" },
      { label: `PSEUDO PARTNER · MEAN ± STD OF ${s.seeds.length} SEEDS`, text: spread(s.pseudo.accuracy) },
      { label: "DROP · SMALLEST TO LARGEST", text: `${points(Math.min(...drops))} … ${points(Math.max(...drops))}` },
      { label: "CHANCE", text: pct(s.chance) },
    ])
    + table(["SEED", "PSEUDO PARTNER", "DROP", "ONLY REAL RIGHT", "ONLY PSEUDO RIGHT", "McNEMAR p", "95 % INTERVAL OF THE DROP", "BOOTSTRAP p"], rows)
    + `<p>${alone} of ${s.seeds.length} seeds ${alone === 1 ? "is" : "are"} significant on ${alone === 1 ? "its" : "their"} own (McNEMAR p below ${SIGNIFICANT}). `
    + `The IBS head, which sees only the ${TOKENS} synchrony tokens: ${pct(s.real.ibsAccuracy)} with the real partner, `
    + `${spread(s.pseudo.ibsAccuracy)} with a pseudo partner.</p>`,
    realSource(s.source), "two");
}

function pairLevel(s: PseudoSections["pseudoPair"]): string {
  return block("THE SAME CHECK WITH WHOLE PAIRS HELD OUT · ANOTHER MODEL",
    "<p>This model was trained with a pair-level split: no pair is in both training and validation, so every validation pair is new to it. "
    + "It is not the model of this page. Its files do not say how many windows it was validated on; the count below is the smallest that makes every accuracy in them a whole number of windows.</p>"
    + figures([
      { label: "REAL PARTNER", text: pct(s.real.accuracy), cls: "c" },
      { label: `PSEUDO PARTNER · MEAN ± STD OF ${s.seeds.length} SEEDS`, text: spread(s.pseudo.accuracy) },
      { label: "DROP", text: points(s.real.accuracy - s.pseudo.accuracy.mean) },
      { label: "CHANCE", text: pct(s.chance) },
    ])
    + table(["SEED", "PSEUDO PARTNER", "IBS HEAD · PSEUDO PARTNER"], s.seeds.map((seed) => [String(seed.seed), pct(seed.accuracy), pct(seed.ibsAccuracy)]))
    + `<p>The IBS head: ${pct(s.real.ibsAccuracy)} with the real partner, ${spread(s.pseudo.ibsAccuracy)} with a pseudo partner.</p>`,
    realSource(s.source));
}

function identity(s: PseudoSections["identity"]): string {
  const d = s.distance;
  return block("WHICH PAIR IS IT? · WHAT THE MODEL'S FEATURES HOLD",
    `<p>Linear probes on the frozen features of the model of this page, for every validation sample: one tells the state, one tells which of the ${count(s.pairs)} pairs it is.</p>`
    + figures([
      { label: `STATE TOLD · CHANCE ${pct(s.state.chance)}`, text: pct(s.state.decoded), cls: "c" },
      { label: `PAIR TOLD · CHANCE ${pct(s.pair.chance)}`, text: pct(s.pair.decoded) },
    ])
    + table(["MEAN DISTANCE BETWEEN FEATURES", "DISTANCE"], [
      ["SAME PAIR · OTHER STATE", fixed(d.samePairOtherState, 3)],
      ["SAME STATE · OTHER PAIR", fixed(d.sameStateOtherPair, 3)],
      ["RATIO", fixed(d.samePairOtherState / d.sameStateOtherPair, 2)],
    ]),
    realSource(s.source));
}

function measures(s: PseudoSections["measures"]): string {
  const { head, identity: pair } = s;
  return block("EACH SYNCHRONY MEASURE LEFT OUT · IBS HEAD AND PAIR IDENTITY",
    `<p>The ${PER_MEASURE} tokens of one measure (one per band) are left out of the IBS head's ${TOKENS}, and the rest are pooled as the model pools them. `
    + "The pair is told here from the pooled synchrony tokens alone, so this is not the probe above.</p>"
    + figures([
      { label: `IBS HEAD · ALL ${TOKENS} TOKENS`, text: pct(head.accuracy), cls: "c" },
      { label: `PAIR TOLD FROM THE TOKENS · CHANCE ${pct(pair.chance)}`, text: pct(pair.decoded) },
    ])
    + table(["MEASURE LEFT OUT", "IBS HEAD", "CHANGE", "PAIR TOLD", "CHANGE"], head.measures.map((m, i) => [
      plain(m.name), pct(m.without, 2), points(-m.drop), pct(pair.measures[i].without, 2), points(-pair.measures[i].drop),
    ])),
    realSource(s.source));
}

const REDUCTIONS: Record<string, string> = {
  offdiag: "MEAN OVER PAIRS OF DIFFERENT CHANNELS",
  diag: "SAME CHANNEL IN BOTH PLAYERS",
  maxoff: "STRONGEST PAIR OF CHANNELS",
};

function rawSynchrony(s: PseudoSections["ibsPseudo"]): string {
  const significant = s.rows.filter((r) => r.significant).length;
  const largest = s.rows.reduce((a, b) => (Math.abs(b.d) > Math.abs(a.d) ? b : a));
  const sd = (x: { mean: number; std: number }) => `${x.mean.toFixed(4)} ± ${x.std.toFixed(4)}`;
  return block("RAW SYNCHRONY · REAL PAIRS AGAINST PSEUDO PAIRS · BEFORE ANY MODEL",
    `<p>The first window of each of ${count(s.nReal)} validation trials, with the real partner and with a pseudo partner. Each matrix is reduced to the mean `
    + `over every pair of two different channels. One-sided bootstrap test (real above pseudo), corrected for the ${s.rows.length} tests (Benjamini–Hochberg).</p>`
    + figures([
      { label: "SIGNIFICANT AFTER CORRECTION", text: `${significant} OF ${s.rows.length}` },
      { label: `LARGEST EFFECT · ${largest.band.toUpperCase()} ${plain(largest.measure)}`, text: `d ${signed(largest.d, 3)}` },
    ])
    + table(["BAND", "MEASURE", "REAL", "PSEUDO", "COHEN d", "p", "p · FDR"], s.rows.map((r) => [
      r.band.toUpperCase(), plain(r.measure), sd(r.real), sd(r.pseudo), signed(r.d, 3), pValue(r.p), { text: pValue(r.pFdr), cls: r.significant ? "best" : "" },
    ]))
    + "<p>The same test on a subsample of trials whose size the file does not give, with each matrix reduced in three ways (the first as above):</p>"
    + table(["MATRIX REDUCED TO", "SIGNIFICANT", "REAL ABOVE PSEUDO", "LARGEST COHEN d"], s.reductions.map((r) => [
      REDUCTIONS[r.name] ?? plain(r.name), `${r.significant} OF ${r.of}`, `${r.realAbove} OF ${r.of}`, signed(r.largestD, 3),
    ])),
    realSource(s.source), "two");
}

/** The blocks, or one that says the file was packed before they existed. */
export function pseudoBlocks(all: Details): string {
  const s = all.sections;
  if (!s.pseudoSample || !s.pseudoPair || !s.identity || !s.measures || !s.ibsPseudo) {
    return `<section class="d-block d-wait two" data-state="older"><p>${esc(`PSEUDO-DYAD CHECKS ARE NOT IN THIS FILE · run ${PACK_COMMAND} again`)}</p></section>`;
  }
  return `<h3 class="d-part">IS IT THE INTERACTION, OR WHO THE PLAYERS ARE? · PSEUDO-DYAD CHECKS</h3>`
    + sampleLevel(s.pseudoSample) + identity(s.identity) + pairLevel(s.pseudoPair) + measures(s.measures) + rawSynchrony(s.ibsPseudo);
}
