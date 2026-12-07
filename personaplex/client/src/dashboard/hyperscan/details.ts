/* The packed results behind the detail pages (written by tools/pack_hyperscan_details.mjs). The
   file is not part of the repository, so it may be missing, old or cut short. readDetails checks
   its outside: the version, the classes, and that every section the pages use says where it comes
   from. It does not check what is inside a section; a page that then cannot use the results makes
   them unreadable (detailLayer.ts). */

/** Where a section's numbers come from. Every detail page shows this. */
/** `atMost`: the analysis looked at no more than `n` samples, and the files do not say how many. */
export type Source = { kind: "real"; run: string; split: string | null; n: number; pairs?: number; atMost?: boolean; files: string[] };

export type Histogram = { edges: number[]; counts: number[] };
export type PackedMatrix = { constant: number } | { min: number; max: number; bytes: 2 | 4; data: string };
type Named<T> = T & { name: string };
type Spread = { mean: number; std: number };

export type Details = {
  version: 1;
  classes: string[];
  sections: {
    fusion: {
      source: Source;
      modalities: Named<{ accuracy: number; precision: number; recall: number; f1: number }>[];
      confusion: number[][];
      gain: { metric: string; fused: number; bestSingle: number; gain: number; percent: number }[];
      oracle: { accuracy: number; correct: number; imgOnly: number; eegOnly: number; both: number; neither: number };
      adaptiveVsFixed: { adaptive: number; fixed: number; deltaPoints: number; onlyAdaptiveRight: number; onlyFixedRight: number; p: number; ciPoints: [number, number] };
    };
    classes: { source: Source; report: Named<{ precision: number; recall: number; f1: number; support: number }>[] };
    calibrate: { source: Source; temperatures: { img: number; eeg: number } };
    entropy: {
      source: Source; max: number;
      byClass: Named<{ n: number; img: Spread; eeg: Spread }>[];
      histogram: { img: Histogram; eeg: Histogram };
    };
    fuzzify: {
      source: Source;
      params: Record<"img" | "eeg", Record<"reliable" | "unreliable", { center: number; sigma: number }>>;
      curves: Record<"img" | "eeg", { entropy: number[]; reliable: number[]; unreliable: number[] }>;
    };
    rules: { source: Source; rules: Named<{ active: number; percent: number; mean: number; max: number }>[]; meanByClass: number[][]; dominant: number[] };
    defuzzify: {
      source: Source;
      consequents: Named<{ beta: number; alpha: number }>[];
      alpha: { mean: number; std: number; min: number; max: number; histogram: Histogram; byClass: Named<Spread & { min: number; max: number }>[] };
      deltaH: string;
      correlation: { pearson: number; spearman: number };
      scatter: { deltaH: number[]; alpha: number[]; correct: string };
    };
    verdict: {
      source: Source;
      corrections: { type: string; count: number }[];
      failures: {
        total: number; byType: { type: string; count: number }[];
        first: { sample: number; truth: string; predicted: string; alpha: number; entropyImg: number; entropyEeg: number; confidence: number; type: string }[];
      };
    };
    perturbation: {
      source: Source; n: number;
      conditions: Named<{ alphaBefore: number; alphaAfter: number; deltaAlpha: number; accuracyBefore: number; accuracyAfter: number }>[];
    };
    gaze: {
      source: Source; n: number; pairCount: number;
      models: Named<{ accuracy: number; precision: number; recall: number; f1: number }>[];
      confusion: number[][];
      pairs: { pair: number; correct: number; total: number; accuracy: number }[];
      roc: Named<{ auc: number; fpr: number[]; tpr: number[] }>[];
      tsne: { x: number[]; y: number[]; label: string; correct: string };
    };
    gazeEntropy: { source: Source; n: number; byCondition: Named<{ n: number } & Spread>[] };
    eeg: {
      source: Source; n: number;
      metrics: { accuracy: number; precision: number; recall: number; f1: number };
      confusion: number[][];
      ibs: { channels: string[]; bands: string[]; measures: string[]; matrices: Record<string, PackedMatrix> };
    };
    gradcam: { source: Source; limit: number; byBand: Named<{ values: number[] }>[]; byFrequency: { hz: number[]; values: number[][] } };
    eegEntropy: { source: Source; n: number; byCondition: Named<{ n: number } & Spread>[]; channels: string[]; byChannel: number[][] };
  };
};

export type SectionName = keyof Details["sections"];
export const SECTIONS: SectionName[] = [
  "fusion", "classes", "calibrate", "entropy", "fuzzify", "rules", "defuzzify", "verdict", "perturbation",
  "gaze", "gazeEntropy", "eeg", "gradcam", "eegEntropy",
];

/** What the page has instead of the results: not asked for yet, on its way, absent, or not usable. */
export type DetailsState = Details | "idle" | "loading" | "missing" | "unreadable";
export const hasDetails = (state: DetailsState): state is Details => typeof state === "object";

const isSource = (s: unknown): boolean => {
  const source = s as Partial<Source> | null;
  return typeof source === "object" && source !== null && source.kind === "real" && typeof source.run === "string"
    && (source.split === null || typeof source.split === "string") && Number.isInteger(source.n)
    && (source.pairs === undefined || Number.isInteger(source.pairs))
    && Array.isArray(source.files) && source.files.length > 0 && source.files.every((file) => typeof file === "string");
};

/** The results in the text of the file, "missing" for a page that is not the file (a server that
    answers every path with its start page), or "unreadable" for anything else. */
export function readDetails(text: string): Details | "missing" | "unreadable" {
  if (text.trimStart().startsWith("<")) return "missing";
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return "unreadable"; }
  const details = parsed as Partial<Details> | null;
  if (typeof details !== "object" || details === null || details.version !== 1) return "unreadable";
  if (!Array.isArray(details.classes) || details.classes.length !== 3 || !details.classes.every((name) => typeof name === "string") || typeof details.sections !== "object" || details.sections === null) return "unreadable";
  const sections = details.sections as Record<string, { source?: unknown } | undefined>;
  return SECTIONS.every((name) => isSource(sections[name]?.source)) ? (details as Details) : "unreadable";
}

export const matrixKey = (className: string, band: string, measure: string) => `${className}|${band}|${measure}`;

/** The rows of a packed matrix, exact to six decimals, or null if it is not `size` × `size`. */
export function unpackMatrix(packed: PackedMatrix | undefined, size: number): number[][] | null {
  if (!packed) return null;
  if ("constant" in packed) return Array.from({ length: size }, () => new Array<number>(size).fill(packed.constant));
  let raw: string;
  try { raw = atob(packed.data); } catch { return null; }
  if (raw.length !== size * size * packed.bytes) return null;
  const value = (i: number) => {
    let step = 0;
    for (let b = packed.bytes - 1; b >= 0; b--) step = step * 256 + raw.charCodeAt(i * packed.bytes + b);
    return Number((packed.min + step / 1e6).toFixed(6));
  };
  return Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => value(r * size + c)));
}

/** Whether every pair of channels has the same value, so that there is no pattern to draw. */
export const isUniform = (packed: PackedMatrix | undefined): boolean => packed !== undefined && "constant" in packed;
