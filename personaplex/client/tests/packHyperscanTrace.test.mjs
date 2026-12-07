/* Phase B: tools/pack_hyperscan.py packs a real trace (dump_fusion_trace.py --source real) into
   hyperscan_real.{json,bin}. Every test packs the invented trace of tools/fake_hyperscan_trace.py:
   no real trace is in this repository. The Python is the one ./nexus.sh check already needs. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const PY = at("../../.venv-mlx/bin/python");
const PACK = at("../../../tools/pack_hyperscan.py");
const FAKE = at("../../../tools/fake_hyperscan_trace.py");
const POSITIONS = JSON.parse(readFileSync(at("../../../tools/eeg_positions_32.json"), "utf8"));
const FIXTURE = at("../e2e/fixtures/");
const folders = [];
const folder = () => { const made = mkdtempSync(join(tmpdir(), "nexus-trace-")); folders.push(made); return made; };
afterAll(() => { for (const made of folders) rmSync(made, { recursive: true, force: true }); });

const python = (...args) => spawnSync(PY, ["-I", ...args], { encoding: "utf8" });
/** An invented trace, changed by a line of Python that gets `t`, the dict of its arrays. */
function trace(change = "") {
  const file = join(folder(), "trace.npz");
  const made = change
    ? python("-c", `import runpy, numpy as np, sys; f = runpy.run_path(sys.argv[1])["fake_trace"]; t = f(); ${change}; np.savez_compressed(sys.argv[2], **t)`, FAKE, file)
    : python(FAKE, file);
  expect(made.status, made.stderr).toBe(0);
  return file;
}
const pack = (file) => { const out = folder(); return { out, run: python(PACK, "--trace", file, "--out", out) }; };

test("the Python that the packer needs is there", () => {
  expect(existsSync(PY), `${PY}: create the venv as HOW_TO_RUN.md says`).toBe(true);
});

describe("a real trace", () => {
  let out, json, bin;
  beforeAll(() => {
    const packed = pack(trace());
    expect(packed.run.status, packed.run.stderr).toBe(0);
    out = packed.out;
    json = JSON.parse(readFileSync(join(out, "hyperscan_real.json"), "utf8"));
    bin = readFileSync(join(out, "hyperscan_real.bin"));
  });

  test("becomes the two files that git ignores, never the tracked ones", () => {
    expect(readdirSync(out).sort()).toEqual(["hyperscan_real.bin", "hyperscan_real.json"]);
  });

  test("says where it comes from", () => {
    expect(json.source).toBe("real");
    expect(json.real).toEqual({
      pair: 99, trials: [7, 21, 33], sampleIds: Array.from({ length: 12 }, (_, i) => 100 + i), nValidation: 1000,
      split: "sample-level", selection: "invented: three trials of an invented pair", checkpoint: "invented/best_model.pt",
      checkedAgainst: "invented/predictions.csv",
    });
    expect(json.windowTrial).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2]);
  });

  test("keeps every channel with its standard position", () => {
    expect(json.eeg).toMatchObject({ ch: 32, len: 256, rate: 64 });
    expect(json.eeg.channels).toEqual(POSITIONS.channels);
    expect(json.eeg.positions).toEqual(POSITIONS.positions);
    expect(json.eeg.channels.slice(0, 4)).toEqual(["Fp1", "Fz", "F3", "F7"]);
  });

  test("holds the input images of each trial, then the EEG, and nothing else", () => {
    expect(json.gaze).toEqual({ kind: "image", w: 16, h: 9, trials: 3 });
    const images = 3 * 2 * 9 * 16 * 3;
    expect(bin.length).toBe(images + 12 * 2 * 32 * 256);
    // trial 1, player A: red 120 everywhere but the green dot at row 4, column 8
    const at = (trial, player, y, x) => [...bin.subarray((((trial * 2 + player) * 9 + y) * 16 + x) * 3, (((trial * 2 + player) * 9 + y) * 16 + x) * 3 + 3)];
    expect(at(1, 0, 0, 0)).toEqual([120, 0, 0]);
    expect(at(1, 1, 0, 0)).toEqual([0, 0, 120]);
    expect(at(2, 0, 4, 8)).toEqual([180, 255, 0]);
  });

  test("draws the EEG at a quarter of its rate, so a 64 Hz wave is gone from the picture", () => {
    const eeg = new Int8Array(bin.buffer, bin.byteOffset + 3 * 2 * 9 * 16 * 3, 12 * 2 * 32 * 256);
    // window 8 (trial 3), player B, channel 0: cos(2π·3t) without the fast wave, at 64 points a second
    const s = Array.from(eeg.subarray(((8 * 2 + 1) * 32 + 0) * 256, ((8 * 2 + 1) * 32 + 0) * 256 + 256), (v) => v * json.eeg.scale);
    const slow = Array.from({ length: 256 }, (_, i) => Math.cos(2 * Math.PI * 3 * ((i * 4 + 1.5) / 256) + 0.8));
    const r = pearson(s, slow);
    expect(r).toBeGreaterThan(0.99);
  });

  test("takes the inter-brain correlation from the full recording", () => {
    // the two players share only the 64 Hz wave, and only from trial 2 on
    const firstChannel = json.ibs.map((row) => row[0]);
    expect(firstChannel.slice(0, 4).every((r) => Math.abs(r) < 0.01)).toBe(true);
    expect(firstChannel.slice(4, 8).every((r) => r > 0.4)).toBe(true);
    expect(firstChannel.slice(8).every((r) => r > firstChannel[4])).toBe(true);
    expect(json.ibs[0].length).toBe(32);
  });

  test("gives the same bytes as the fixture that the browser tests play", () => {
    expect(readFileSync(join(out, "hyperscan_real.json"), "utf8")).toBe(readFileSync(join(FIXTURE, "hyperscan_real.json"), "utf8"));
    expect(bin.equals(readFileSync(join(FIXTURE, "hyperscan_real.bin")))).toBe(true);
  });
});

describe("what stops the packing", () => {
  test.each([
    ["channels in another order", "t['eeg_channels'] = t['eeg_channels'][::-1]", /eeg_channels of the trace are not the channels of eeg_positions_32.json/],
    ["images of another layout", "t['gaze_thumb'] = t['gaze_thumb'][:, 0]", /gaze_thumb: expected uint8 \(trials, 2, h, w, 3\)/],
    ["a window of a trial without images", "t['window_trial'][-1] = 5", /window_trial points outside the images of the trace/],
  ])("%s", (_name, change, message) => {
    const { out, run } = pack(trace(change));
    expect(run.status).not.toBe(0);
    expect(run.stderr + run.stdout).toMatch(message);
    expect(readdirSync(out).filter((name) => name.endsWith(".json"))).toEqual([]);
  });
});

function pearson(a, b) {
  const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
}
