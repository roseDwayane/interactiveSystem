/* Packed EyeGaze-Multimodal fusion trace (written by tools/pack_hyperscan.py):
   hyperscan.json = per-window scalars + fusion parameters + events, hyperscan.bin = heat maps and EEG.

   Two traces may be there. hyperscan_real.* is a real one (the trained model on validation trials
   of one dyad, 32 channels); git ignores it, so it is only on a machine where it was packed. The
   dashboard plays it when it is there, and the synthetic hyperscan.* otherwise. */

export type HsEvent = { w: number; kind: "phase" | "recovered"; to?: number };

/** Where a real trace comes from. */
export type RealTrace = {
  pair: number; trials: number[]; sampleIds: number[]; nValidation: number;
  split: string; selection: string; checkpoint: string; checkedAgainst: string | null;
};

export type HyperscanData = {
  n: number; classes: string[]; source: string; mode: string;
  /** "heat": a 32×32 map per window and player. "image": the model's input, one RGB image per trial and player. */
  gaze: { w: number; h: number; kind?: "heat" | "image"; trials?: number };
  /** `channels` and `positions` (head coordinates in metres: x right, y nose, z up) come with a real trace. */
  eeg: { ch: number; len: number; scale: number; rate?: number; channels?: string[]; positions?: number[][] };
  windowTrial?: number[];                // the trial of each window, for "image"
  real?: RealTrace;
  file: string;                          // which file was played
  params: {
    temp_img: number; temp_eeg: number; max_entropy: number;
    c_unr_img: number; c_unr_eeg: number; s_rel_img: number; s_rel_eeg: number; s_unr_img: number; s_unr_eeg: number;
    consequents: number[];
  };
  labels: number[];
  pred: { img: number[]; eeg: number[]; fused: number[] };
  prob: { img: number[][]; eeg: number[][]; fused: number[][] };
  alpha: number[];
  H: { img: number[]; eeg: number[] };
  mu: { img_rel: number[]; img_unrel: number[]; eeg_rel: number[]; eeg_unrel: number[] };
  firing: number[][];
  ibs: number[][];                       // per window, per channel: Pearson r between the two brains
  hot: { a: number[][]; b: number[][] }; // heat-map peak per player, normalised 0..1 (x right, y down)
  runs: [number, number, number][];      // [class, start, end) of each ground-truth phase
  events: HsEvent[];
  summary: { acc: { img: number; eeg: number; fused: number }; recovered: number; alpha_std: number; alpha_min: number; alpha_max: number; corr_dh_alpha: number };
  gazeU8: Uint8Array;                    // [n][2][h][w]
  eegI8: Int8Array;                      // [n][2][ch][len]
};

async function loadTrace(base: string, name: string): Promise<HyperscanData> {
  const get = async (file: string) => {
    const r = await fetch(base + file);
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    return r;
  };
  const [meta, bin] = await Promise.all([get(`${name}.json`).then((r) => r.json()), get(`${name}.bin`).then((r) => r.arrayBuffer())]);
  const image = meta.gaze.kind === "image";
  const gazeLen = image ? meta.gaze.trials * 2 * meta.gaze.h * meta.gaze.w * 3 : meta.n * 2 * meta.gaze.w * meta.gaze.h;
  const eegLen = meta.n * 2 * meta.eeg.ch * meta.eeg.len;
  if (bin.byteLength !== gazeLen + eegLen) throw new Error(`${name}.bin is not the size that ${name}.json describes`);
  if (image && (meta.windowTrial?.length !== meta.n || meta.eeg.channels?.length !== meta.eeg.ch || meta.eeg.positions?.length !== meta.eeg.ch)) {
    throw new Error(`${name}.json does not describe every window and channel`);
  }
  return { ...meta, file: `public/data/${name}.json`, gazeU8: new Uint8Array(bin, 0, gazeLen), eegI8: new Int8Array(bin, gazeLen, eegLen) };
}

/** The real trace when it is there and whole, the synthetic one otherwise. */
export async function loadHyperscan(base = "/data/"): Promise<HyperscanData> {
  try {
    return await loadTrace(base, "hyperscan_real");
  } catch {
    return loadTrace(base, "hyperscan");
  }
}

/** The RGB image (h × w × 3) that the model was given for this window's trial. */
export const gazeImage = (d: HyperscanData, w: number, player: 0 | 1) => {
  const s = d.gaze.w * d.gaze.h * 3, o = ((d.windowTrial?.[w] ?? 0) * 2 + player) * s;
  return d.gazeU8.subarray(o, o + s);
};
export const gazeFrame = (d: HyperscanData, w: number, player: 0 | 1) => {
  const s = d.gaze.w * d.gaze.h, o = (w * 2 + player) * s;
  return d.gazeU8.subarray(o, o + s);
};
export const eegFrame = (d: HyperscanData, w: number, player: 0 | 1, ch: number) => {
  const L = d.eeg.len, o = ((w * 2 + player) * d.eeg.ch + ch) * L;
  return d.eegI8.subarray(o, o + L);
};

/** The eight channels of the synthetic trace, in the order of its arrays. */
export const CHANNELS = ["FP1", "FP2", "F3", "F4", "C3", "C4", "P3", "P4"];

/** The channels of a trace, in the order of its arrays. */
export const channelsOf = (d: HyperscanData) => (d.eeg.channels ?? CHANNELS).map((c) => c.toUpperCase());

/* Single · Competition · Cooperation (distinct from the modality colours pink / cyan / violet) */
export const CLASS_COLORS = ["#5d9dff", "#ffb347", "#59e0a8"];
export const CLASS_SHORT = ["SINGLE", "COMP", "COOP"];
