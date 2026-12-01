/* How results change the identity, including behaviour that is thought to be wrong. The same
   sequences are recorded on the real page in identity.spec.ts. */
import { describe, expect, test } from "vitest";
import { becomeGuest, countResult, updateScore, type IdentityVerification } from "./identityRules";
import type { Identity } from "./types";

const UNKNOWN: Identity = { status: "unknown", name: null, score: 0, method: "none" };
const SAM: Identity = { status: "verified", name: "Sam", score: 0.61, method: "voice" };
const of = (identity: Identity, hits = { name: "", n: 0 }): IdentityVerification => ({ identity, hits });

/** Count several results, and return the identity after each of them. */
function after(...results: [string | null, number][]) {
  let current = of(UNKNOWN);
  return results.map(([speaker, score]) => {
    current = countResult(current, speaker, score);
    return current.identity.name;
  });
}

describe("counting", () => {
  test("the second result in a row verifies that person, with its score", () => {
    const once = countResult(of(UNKNOWN), "Sam", 0.6);
    expect(once).toEqual({ identity: UNKNOWN, hits: { name: "Sam", n: 1 } });
    expect(countResult(once, "Sam", 0.61)).toEqual({ identity: SAM, hits: { name: "Sam", n: 2 } });
  });

  test.each<[string, [string | null, number][], (string | null)[]]>([
    ["0.35 is enough", [["Sam", 0.6], ["Sam", 0.349], ["Sam", 0.35]], [null, null, "Sam"]],
    ["a first result that is too low still counts", [["Sam", 0.1], ["Sam", 0.6]], [null, "Sam"]],
    ["another person restarts the count", [["Alex", 0.6], ["Sam", 0.6], ["Alex", 0.6], ["Alex", 0.6]], [null, null, null, "Alex"]],
    ["a result that names nobody does not restart it (B5)", [["Sam", 0.6], [null, 0.2], ["Sam", 0.6]], [null, null, "Sam"]],
    ["a missing score is too low", [["Sam", 0.6], ["Sam", undefined as unknown as number]], [null, null]],
    ["an empty name is nobody", [["", 0.6], ["", 0.6]], [null, null]],
  ])("%s", (_name, results, names) => { expect(after(...results)).toEqual(names); });

  test("while nobody is verified, the identity stays the same object", () => {
    const start = of(UNKNOWN);
    expect(countResult(start, "Sam", 0.6).identity).toBe(start.identity);
    expect(countResult(of(UNKNOWN, { name: "Sam", n: 5 }), "Sam", 0.1)).toEqual({ identity: UNKNOWN, hits: { name: "Sam", n: 6 } });
    expect(countResult(start, null, 0.6)).toBe(start);
  });

  test.each([SAM, { ...UNKNOWN, status: "guest" } as Identity])("nothing is counted for someone who is $status", (identity) => {
    const start = of(identity, { name: "Alex", n: 1 });
    expect(countResult(start, "Alex", 0.9)).toBe(start);
  });

  test("nothing that was passed in changes", () => {
    const start = Object.freeze(of(Object.freeze({ ...UNKNOWN }), Object.freeze({ name: "Sam", n: 1 })));
    expect(countResult(start, "Sam", 0.6).identity.status).toBe("verified");
    expect(becomeGuest(start, "manual").identity.status).toBe("guest");
  });
});

describe("the score", () => {
  test("follows the verified person's results, even to a low one", () => {
    expect(updateScore(of(SAM), "Sam", 0.2)).toEqual(of({ ...SAM, score: 0.2 }));
  });

  test("a result with the same score still gives a new identity, as before", () => {
    const start = of(SAM), next = updateScore(start, "Sam", 0.61);
    expect(next).toEqual(start);
    expect(next.identity).not.toBe(start.identity);
  });

  test.each<[string, Identity, string | null]>([
    ["someone else's result", SAM, "Alex"],
    ["a result that names nobody", SAM, null],
    ["a result for an unknown user", UNKNOWN, "Sam"],
    ["a result that names nobody, for an unknown user", UNKNOWN, null],
    ["a result for a guest", { ...UNKNOWN, status: "guest" }, null],
  ])("%s does not change it", (_name, identity, speaker) => {
    const start = of(identity);
    expect(updateScore(start, speaker, 0.9)).toBe(start);
  });
});

describe("becoming a guest", () => {
  test.each(["manual", "none"] as const)("keeps the score and the count (%s)", (method) => {
    const start = of({ ...UNKNOWN, score: 0.3 }, { name: "Sam", n: 1 });
    expect(becomeGuest(start, method)).toEqual(of({ status: "guest", name: null, score: 0.3, method }, { name: "Sam", n: 1 }));
  });

  test("someone who is already known stays the same", () => {
    for (const start of [of(SAM), of({ ...UNKNOWN, status: "guest" })]) expect(becomeGuest(start, "manual")).toBe(start);
  });
});
