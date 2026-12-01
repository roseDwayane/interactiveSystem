/* How results change the identity, including behaviour that is thought to be wrong.
   identity.spec.ts checks some of these sequences on the real page. */
import { describe, expect, test } from "vitest";
import { becomeGuest, countEvidence, newVerification, updateScore, type IdentityVerification } from "./identityRules";
import type { Identity, SpeakerEvidence } from "./types";

const UNKNOWN: Identity = { status: "unknown", name: null, score: 0, method: "none" };
const SAM: Identity = { status: "verified", name: "Sam", score: 0.61, method: "voice" };
const of = (identity: Identity, hits = { name: "", n: 0 }): IdentityVerification => ({ ...newVerification(identity), hits });
const result = (conversationId: string, seq: number, speaker: string | null = "Sam", score = 0.6): SpeakerEvidence =>
  ({ conversationId, seq, speaker, score });
/** Count these after START, in order. */
const count = (...results: SpeakerEvidence[]) =>
  results.reduce((current, one) => countEvidence(current, one, true), newVerification(UNKNOWN));

/** Count several new results of one conversation, and return the name after each of them. */
function after(...results: [string | null, number][]) {
  let current = newVerification(UNKNOWN);
  return results.map(([speaker, score], i) => {
    // not result(), whose default would replace a missing score
    current = countEvidence(current, { conversationId: "A", seq: i + 1, speaker, score }, true);
    return current.identity.name;
  });
}

describe("counting", () => {
  test("the second result in a row verifies that person, with its score", () => {
    const once = count(result("A", 1));
    expect(once).toEqual({ identity: UNKNOWN, hits: { name: "Sam", n: 1 }, last: { conversationId: "A", seq: 1 } });
    expect(countEvidence(once, result("A", 2, "Sam", 0.61), true))
      .toEqual({ identity: SAM, hits: { name: "Sam", n: 2 }, last: { conversationId: "A", seq: 2 } });
  });

  test.each<[string, [string | null, number][], (string | null)[]]>([
    ["0.35 is enough", [["Sam", 0.6], ["Sam", 0.349], ["Sam", 0.35]], [null, null, "Sam"]],
    ["a first result that is too low still counts", [["Sam", 0.1], ["Sam", 0.6]], [null, "Sam"]],
    ["another person restarts the count", [["Alex", 0.6], ["Sam", 0.6], ["Alex", 0.6], ["Alex", 0.6]], [null, null, null, "Alex"]],
    ["a result that names nobody clears the count", [["Sam", 0.6], [null, 0.2], ["Sam", 0.61], ["Sam", 0.62]], [null, null, null, "Sam"]],
    ["a missing score is too low", [["Sam", 0.6], ["Sam", undefined as unknown as number]], [null, null]],
    ["an empty name is nobody", [["", 0.6], ["", 0.6]], [null, null]],
  ])("%s", (_name, results, names) => { expect(after(...results)).toEqual(names); });

  test("while nobody is verified, the identity stays the same object", () => {
    const start = newVerification(UNKNOWN);
    for (const started of [true, false]) {
      for (const speaker of ["Sam", null]) {
        expect(countEvidence(start, result("A", 1, speaker), started).identity).toBe(start.identity);
      }
    }
  });

  test.each([SAM, { ...UNKNOWN, status: "guest" } as Identity])("nothing is counted for someone who is $status", (identity) => {
    const start = of(identity, { name: "Alex", n: 1 });
    expect(countEvidence(start, result("A", 1, "Alex", 0.9), true)).toBe(start);
  });

  test("nothing that was passed in changes", () => {
    const start: IdentityVerification = Object.freeze({
      identity: Object.freeze({ ...UNKNOWN }), hits: Object.freeze({ name: "Sam", n: 1 }),
      last: Object.freeze({ conversationId: "A", seq: 1 }),
    });
    expect(countEvidence(start, result("A", 2), true).identity.status).toBe("verified");
    expect(becomeGuest(start, "manual").identity.status).toBe("guest");
  });
});

describe("only new results from after START count", () => {
  test("the same result counts once, however often it is sent, and so does an older one", () => {
    const once = count(result("A", 5));
    for (const seq of [5, 5, 4, 1]) expect(countEvidence(once, result("A", seq, "Sam", 0.9), true)).toBe(once);
    expect(countEvidence(once, result("A", 6), true).identity.name).toBe("Sam");
  });

  // the service numbers only what it sends, so a gap is never normal
  test("a gap in the numbers starts the count again, because the missed result may have named someone else", () => {
    const afterGap = count(result("A", 1), result("A", 3));
    expect([afterGap.identity.status, afterGap.hits]).toEqual(["unknown", { name: "Sam", n: 1 }]);
    expect(countEvidence(afterGap, result("A", 4), true).identity.name).toBe("Sam");
    // also when the result after the gap names nobody
    expect(count(result("A", 1), result("A", 3, null), result("A", 4)).identity.status).toBe("unknown");
  });

  test("a result that names nobody is handled once too, so an older one that arrives late is not counted", () => {
    const current = count(result("A", 1), result("A", 2, null));
    expect(current.last).toEqual({ conversationId: "A", seq: 2 });
    for (const late of [result("A", 2), result("A", 1)]) expect(countEvidence(current, late, true)).toBe(current);
    const skipped = count(result("A", 1), result("A", 3, null));
    expect(countEvidence(skipped, result("A", 2), true)).toBe(skipped);
  });

  test("results from before START do not count, not even when they are sent again after it", () => {
    let current = newVerification(UNKNOWN);
    for (const seq of [1, 2, 3]) current = countEvidence(current, result("A", seq), false);
    expect(current).toEqual({ ...newVerification(UNKNOWN), last: { conversationId: "A", seq: 3 } });
    expect(countEvidence(current, result("A", 3), true)).toBe(current);
    const once = countEvidence(current, result("A", 4), true);
    expect([once.identity.status, once.hits]).toEqual(["unknown", { name: "Sam", n: 1 }]);
  });

  test("the latest of two conversations from before START does not count when it is sent again", () => {
    let current = newVerification(UNKNOWN);
    for (const one of [result("A", 1), result("B", 1)]) current = countEvidence(current, one, false);
    expect(countEvidence(current, result("B", 1), true)).toBe(current);
  });

  // START is never undone, but the rule does not rely on it
  test("a result that arrives before START clears the count", () => {
    const current = countEvidence(count(result("A", 1)), result("B", 1), false);
    expect(current.hits).toEqual({ name: "", n: 0 });
    expect(countEvidence(current, result("B", 2), true).identity.status).toBe("unknown");
  });

  test("another conversation starts the count again, with its first result", () => {
    const other = count(result("A", 1), result("B", 1));
    expect([other.identity.status, other.hits]).toEqual(["unknown", { name: "Sam", n: 1 }]);
    expect(countEvidence(other, result("B", 1), true)).toBe(other);
    expect(countEvidence(other, result("B", 2), true).identity.name).toBe("Sam");
  });

  test("so does one whose first result names nobody", () => {
    expect(count(result("A", 1), result("B", 1, null), result("B", 2)).identity.status).toBe("unknown");
  });

  test("results of two conversations that take turns never verify anyone (B7)", () => {
    expect(count(...[1, 2, 3].flatMap((seq) => [result("A", seq), result("B", seq)])).identity.status).toBe("unknown");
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
