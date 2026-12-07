/* Story H0: a number that the HYPERSCANNING page shows, and that is not in the replayed trace, is
   written once in quoted.json with where it comes from. The page itself holds none of them. */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path) => readFileSync(new URL(`../src/dashboard/hyperscan/${path}`, import.meta.url), "utf8");
const quoted = JSON.parse(read("quoted.json"));
const page = read("hyperscan.ts");

test("every quoted number has a value and names its source file", () => {
  expect(Object.keys(quoted).sort()).toEqual(["eegNoise", "gazeEarlyConcat", "ibsFeatures", "ibsTokens"]);
  for (const [name, fact] of Object.entries(quoted)) {
    expect(typeof fact.value, name).toBe("number");
    expect(fact.source, name).toMatch(/\.(csv|py) · /);
    if ("n" in fact) expect(Number.isInteger(fact.n) && fact.n > 0, name).toBe(true);
  }
});

test("a number from another evaluation says how many samples it had", () => {
  expect(quoted.gazeEarlyConcat.n).toBeGreaterThan(0);
  expect(quoted.eegNoise.n).toBeGreaterThan(0);
  expect(page).toContain("N ${count(QUOTED.gazeEarlyConcat.n)}");
  expect(page).toContain("N ${count(QUOTED.eegNoise.n)}");
});

test("the page writes none of those numbers itself", () => {
  // every digit that the template and the ticker show comes from the trace or from quoted.json
  const shown = page.slice(page.indexOf("export const TEMPLATE"), page.indexOf("function cmap"))
    + page.slice(page.indexOf("const TICK = ["), page.indexOf("const tick ="));
  const literals = shown.replace(/\$\{[^}]*\}/g, "").match(/\d+(\.\d+)? ?(%|TOKENS|SAMPLES|PAIRS|TRIALS|CLASSES|SYNCHRONY)/g) ?? [];
  // "00%" and "0.50" are placeholders that the first window replaces
  expect(literals.filter((text) => /[1-9]/.test(text))).toEqual([]);
});

test("claims without a source are gone", () => {
  for (const text of ["40 PAIRS", "ADVANCED ENGINEERING", "4 463 SAMPLES", "94.8", "77.8"]) expect(page).not.toContain(text);
});
