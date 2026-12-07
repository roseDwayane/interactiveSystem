/* Packed EyeGaze-Multimodal fusion trace (written by tools/pack_hyperscan.py):
   hyperscan.json = per-window scalars + fusion parameters + events, hyperscan.bin = heat maps and EEG. */

export type HsEvent = { w: number; kind: "phase" | "recovered"; to?: number };

export type HyperscanData = {
  n: number; classes: string[]; source: string; mode: string;
  gaze: { w: number; h: number };
  eeg: { ch: number; len: number; scale: number };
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

export async function loadHyperscan(base = "/data/"): Promise<HyperscanData> {
  const get = async (name: string) => {
    const r = await fetch(base + name);
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    return r;
  };
  const [meta, bin] = await Promise.all([get("hyperscan.json").then((r) => r.json()), get("hyperscan.bin").then((r) => r.arrayBuffer())]);
  const gazeLen = meta.n * 2 * meta.gaze.w * meta.gaze.h;
  const eegLen = meta.n * 2 * meta.eeg.ch * meta.eeg.len;
  if (bin.byteLength < gazeLen + eegLen) throw new Error("hyperscan.bin is shorter than hyperscan.json describes");
  return { ...meta, gazeU8: new Uint8Array(bin, 0, gazeLen), eegI8: new Int8Array(bin, gazeLen, eegLen) };
}

export const gazeFrame = (d: HyperscanData, w: number, player: 0 | 1) => {
  const s = d.gaze.w * d.gaze.h, o = (w * 2 + player) * s;
  return d.gazeU8.subarray(o, o + s);
};
export const eegFrame = (d: HyperscanData, w: number, player: 0 | 1, ch: number) => {
  const L = d.eeg.len, o = ((w * 2 + player) * d.eeg.ch + ch) * L;
  return d.eegI8.subarray(o, o + L);
};

/** The eight channels of the replayed trace, in the order of its arrays. */
export const CHANNELS = ["FP1", "FP2", "F3", "F4", "C3", "C4", "P3", "P4"];

/* Single · Competition · Cooperation (distinct from the modality colours pink / cyan / violet) */
export const CLASS_COLORS = ["#5d9dff", "#ffb347", "#59e0a8"];
export const CLASS_SHORT = ["SINGLE", "COMP", "COOP"];
