/* Story H2: the packed results are not part of the repository, so the page checks the file before
   it uses it. The file here is the invented one that tests/packHyperscanDetails.test.mjs packs. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { PSEUDO_SECTIONS, SECTIONS, hasDetails, isUniform, matrixKey, readDetails, unpackMatrix } from "../src/dashboard/hyperscan/details";

const text = readFileSync(new URL("../e2e/fixtures/hyperscan_details.json", import.meta.url), "utf8");
const fixture = JSON.parse(text);
const changed = (change) => {
  const copy = JSON.parse(text);
  change(copy);
  return JSON.stringify(copy);
};

describe("reading the file", () => {
  test("the packed file is read as it is, with every section the pages use", () => {
    const details = readDetails(text);
    expect(hasDetails(details)).toBe(true);
    expect(details).toEqual(fixture);
    expect(Object.keys(details.sections)).toEqual([...SECTIONS, ...PSEUDO_SECTIONS]);
    expect([SECTIONS.length, PSEUDO_SECTIONS.length]).toEqual([14, 5]);
  });

  test("a file packed before phase C, without the pseudo-dyad results, is read all the same", () => {
    const older = changed((d) => { for (const name of PSEUDO_SECTIONS) delete d.sections[name]; });
    const details = readDetails(older);
    expect(hasDetails(details)).toBe(true);
    expect(Object.keys(details.sections)).toEqual(SECTIONS);
  });

  test.each([
    ["the start page of a server that answers every path", "<!doctype html><html></html>"],
    ["the same after blank lines", "\n\n  <html>"],
  ])("%s means the file is missing", (_name, body) => {
    expect(readDetails(body)).toBe("missing");
  });

  test.each([
    ["nothing", ""],
    ["a file that is cut short", text.slice(0, text.length / 2)],
    ["something that is not an object", "[]"],
    ["null", "null"],
    ["a number", "1"],
    ["another version", changed((d) => { d.version = 2; })],
    ["no sections", changed((d) => { d.sections = undefined; })],
    ["two classes", changed((d) => { d.classes = ["Single", "Competition"]; })],
    ["a section that is gone", changed((d) => { delete d.sections.gradcam; })],
    ["a section without a source", changed((d) => { delete d.sections.gaze.source; })],
    ["a source without files", changed((d) => { d.sections.eeg.source.files = []; })],
    ["a source without a run", changed((d) => { delete d.sections.rules.source.run; })],
    ["a source whose count is not a whole number", changed((d) => { d.sections.rules.source.n = "30"; })],
    ["a source that is not real", changed((d) => { d.sections.rules.source.kind = "synth"; })],
    ["a split that is not text", changed((d) => { d.sections.rules.source.split = 5; })],
    ["a number of pairs that is not whole", changed((d) => { d.sections.gaze.source.pairs = "2"; })],
    ["a file name that is not text", changed((d) => { d.sections.gaze.source.files = [1]; })],
    ["a class that is not text", changed((d) => { d.classes = ["Single", 2, "Cooperation"]; })],
    ["some of the pseudo-dyad results, but not all", changed((d) => { delete d.sections.measures; })],
    ["a pseudo-dyad section without a source", changed((d) => { delete d.sections.identity.source; })],
    ["a count found in another way", changed((d) => { d.sections.pseudoPair.source.nFrom = "guess"; })],
  ])("%s is unreadable", (_name, body) => {
    expect(readDetails(body)).toBe("unreadable");
  });

  test("the four states that are not results", () => {
    expect(["idle", "loading", "missing", "unreadable"].map(hasDetails)).toEqual([false, false, false, false]);
  });
});

describe("a synchrony matrix", () => {
  const { matrices } = fixture.sections.eeg.ibs;

  test("two bytes for each value", () => {
    expect(unpackMatrix(matrices[matrixKey("Single", "alpha", "PLV")], 3)).toEqual([
      [0.106, 0.106125, 0.10625], [0.106375, 0.1065, 0.106625], [0.10675, 0.106875, 0.107],
    ]);
  });

  test("four bytes when the values are further apart", () => {
    const packed = matrices[matrixKey("Cooperation", "gamma", "Phase_Diff")];
    expect("bytes" in packed && packed.bytes).toBe(4);
    expect(unpackMatrix(packed, 3)).toEqual([[0.1325, 0.1425, 0.1525], [0.1625, 0.1725, 0.1825], [0.1925, 0.2025, 0.2125]]);
    expect(isUniform(packed)).toBe(false);
  });

  test("one number when every pair of channels has the same value", () => {
    const packed = matrices[matrixKey("Competition", "theta", "Coherence")];
    expect(isUniform(packed)).toBe(true);
    expect(unpackMatrix(packed, 3)).toEqual([[0.1155, 0.1155, 0.1155], [0.1155, 0.1155, 0.1155], [0.1155, 0.1155, 0.1155]]);
  });

  test("a matrix that is absent, of another size or not base64 is not drawn", () => {
    expect(unpackMatrix(undefined, 3)).toBeNull();
    expect(isUniform(undefined)).toBe(false);
    expect(unpackMatrix(matrices[matrixKey("Single", "alpha", "PLV")], 4)).toBeNull();
    expect(unpackMatrix({ min: 0, max: 1, bytes: 2, data: "not base64 !" }, 3)).toBeNull();
    expect(matrices[matrixKey("Single", "alpha", "none")]).toBeUndefined();
  });
});
