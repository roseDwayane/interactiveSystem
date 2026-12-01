/* Who the user is. Once someone is verified or a guest, only a verified user's score can change.
   These rules keep how the page worked before they were extracted, including its known bugs: the
   threshold is fixed (B6), and a result that names nobody does not restart the count (B5). */
import type { Identity } from "./types";

const VERIFY_SCORE = 0.35;   // same as the relay's --speaker-threshold
const VERIFY_HITS = 2;       // consecutive results naming the same person

/** The identity that everyone can read, and what only these rules use. */
export type IdentityVerification = {
  identity: Identity;
  hits: { name: string; n: number };   // who the latest results named, and how many in a row
};

/** A guest keeps the score. Someone who is already known stays the same, as the same object. */
export function becomeGuest(current: IdentityVerification, method: "manual" | "none"): IdentityVerification {
  if (current.identity.status !== "unknown") return current;
  return { ...current, identity: { ...current.identity, status: "guest", name: null, method } };
}

/** A result for the verified user changes the score, even to a low one. */
export function updateScore(current: IdentityVerification, speaker: string | null, score: number): IdentityVerification {
  const { identity } = current;
  if (identity.status !== "verified" || speaker !== identity.name) return current;
  return { ...current, identity: { ...identity, score } };
}

/** Count a result for an unknown user. Only the last one needs a high enough score. While nobody
    is verified, the identity stays the same object, even though the count changes. */
export function countResult(current: IdentityVerification, speaker: string | null, score: number): IdentityVerification {
  if (current.identity.status !== "unknown" || !speaker) return current;
  const hits = { name: speaker, n: current.hits.name === speaker ? current.hits.n + 1 : 1 };
  // a missing score must not pass, and every comparison with one is false
  const isVerified = hits.n >= VERIFY_HITS && score >= VERIFY_SCORE;
  if (!isVerified) return { ...current, hits };
  return { ...current, hits, identity: { status: "verified", name: speaker, score, method: "voice" } };
}
