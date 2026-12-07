/* Phase B: the dashboard plays a real trace when it is there and whole, and the synthetic one
   otherwise. The files are the tracked synthetic trace and the invented real-format fixture. */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";
import { channelsOf, gazeImage, loadHyperscan } from "../src/dashboard/hyperscan/data";

const read = (path) => readFileSync(new URL(path, import.meta.url));
const FILES = {
  "hyperscan.json": read("../public/data/hyperscan.json"),
  "hyperscan.bin": read("../public/data/hyperscan.bin"),
  "hyperscan_real.json": read("../e2e/fixtures/hyperscan_real.json"),
  "hyperscan_real.bin": read("../e2e/fixtures/hyperscan_real.bin"),
};

/** Serves FILES, with some of them changed or gone (null). Returns the names asked for. */
function serve(changes = {}) {
  const asked = [];
  vi.stubGlobal("fetch", async (url) => {
    const name = url.replace(/^\/data\//, "");
    asked.push(name);
    const body = name in changes ? changes[name] : FILES[name];
    if (body === null || body === undefined) return new Response("not found", { status: 404 });
    return new Response(typeof body === "string" ? body : new Uint8Array(body));
  });
  return asked;
}
afterEach(() => { vi.unstubAllGlobals(); });

const realJson = () => JSON.parse(FILES["hyperscan_real.json"].toString("utf8"));

describe("which trace is played", () => {
  test("the real one when both of its files are there", async () => {
    const asked = serve();
    const d = await loadHyperscan();
    expect(d.source).toBe("real");
    expect(d.file).toBe("public/data/hyperscan_real.json");
    expect(d.real.pair).toBe(99);
    expect(asked.sort()).toEqual(["hyperscan_real.bin", "hyperscan_real.json"]);
  });

  test.each([
    ["absent", { "hyperscan_real.json": null, "hyperscan_real.bin": null }],
    ["without its images and EEG", { "hyperscan_real.bin": null }],
    ["cut short", { "hyperscan_real.bin": FILES["hyperscan_real.bin"].subarray(0, 1000) }],
    ["longer than it says", { "hyperscan_real.bin": Buffer.concat([FILES["hyperscan_real.bin"], Buffer.alloc(3)]) }],
    ["not JSON", { "hyperscan_real.json": "<!doctype html>" }],
    ["without the trial of every window", { "hyperscan_real.json": JSON.stringify({ ...realJson(), windowTrial: realJson().windowTrial.slice(1) }) }],
    ["without the position of every channel", { "hyperscan_real.json": JSON.stringify({ ...realJson(), eeg: { ...realJson().eeg, positions: realJson().eeg.positions.slice(1) } }) }],
  ])("the synthetic one when the real one is %s", async (_name, changes) => {
    serve(changes);
    const d = await loadHyperscan();
    expect(d.source).toBe("synth");
    expect(d.file).toBe("public/data/hyperscan.json");
    expect(d.real).toBeUndefined();
    expect(d.eeg.ch).toBe(8);
  });

  test("an error when neither is there", async () => {
    serve({ "hyperscan_real.json": null, "hyperscan.json": null });
    await expect(loadHyperscan()).rejects.toThrow("hyperscan.json: HTTP 404");
  });

  test("the synthetic trace must be whole too", async () => {
    serve({ "hyperscan_real.json": null, "hyperscan.bin": FILES["hyperscan.bin"].subarray(1) });
    await expect(loadHyperscan()).rejects.toThrow("hyperscan.bin is not the size that hyperscan.json describes");
  });
});

describe("a real trace", () => {
  test("names its 32 channels; the synthetic one its 8", async () => {
    serve();
    const real = await loadHyperscan();
    expect(channelsOf(real)).toHaveLength(32);
    expect(channelsOf(real).slice(0, 3)).toEqual(["FP1", "FZ", "F3"]);
    serve({ "hyperscan_real.json": null });
    expect(channelsOf(await loadHyperscan())).toEqual(["FP1", "FP2", "F3", "F4", "C3", "C4", "P3", "P4"]);
  });

  test("gives each window the input images of its trial", async () => {
    serve();
    const d = await loadHyperscan();
    // windows 4 to 7 are trial 1: player A is red 120, player B blue 120
    expect([...gazeImage(d, 5, 0).subarray(0, 3)]).toEqual([120, 0, 0]);
    expect([...gazeImage(d, 5, 1).subarray(0, 3)]).toEqual([0, 0, 120]);
    expect([...gazeImage(d, 0, 0).subarray(0, 3)]).toEqual([60, 0, 0]);
    expect(gazeImage(d, 11, 0).length).toBe(16 * 9 * 3);
  });
});
