/* Who the user is. Once someone is verified or a guest, only a verified user's score can change.
   Only new results from after START can verify someone. Known bugs that are still here: the
   threshold is fixed (B6), and a result that names nobody does not restart the count (B5). */
import type { Identity, SpeakerEvidence } from "./types";

const VERIFY_SCORE = 0.35;   // same as the relay's --speaker-threshold
const VERIFY_HITS = 2;       // consecutive results naming the same person

/** The identity that everyone can read, and what only these rules use. */
export type IdentityVerification = {
  identity: Identity;
  hits: { name: string; n: number };   // who the latest results named, and how many in a row
  last: Pick<SpeakerEvidence, "conversationId" | "seq"> | null;   // the newest result already handled
};

const NO_HITS = { name: "", n: 0 };

export const newVerification = (identity: Identity): IdentityVerification => ({ identity, hits: NO_HITS, last: null });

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

/** Count a result for an unknown user, once. One from before START is never counted, not even when
    it is sent again later. Another conversation starts the count again with this result, and so
    does a gap in the numbers: a result was missed or incomplete, and it may have named someone
    else. Only the last result needs a high enough score. While nobody is verified, the identity
    stays the same object, even though the rest changes.

    Only the newest result is remembered, which is enough for one conversation at a time (B7). */
export function countEvidence(
  current: IdentityVerification, { conversationId, seq, speaker, score }: SpeakerEvidence, started: boolean,
): IdentityVerification {
  if (current.identity.status !== "unknown") return current;
  const isSameConversation = current.last?.conversationId === conversationId;
  if (isSameConversation && seq <= current.last!.seq) return current;   // handled before, or older
  const handled = { ...current, hits: NO_HITS, last: { conversationId, seq } };
  if (!started) return handled;

  const isNext = isSameConversation && seq === current.last!.seq + 1;
  const before = isNext ? current.hits : NO_HITS;
  if (!speaker) return { ...handled, hits: before };
  const hits = { name: speaker, n: before.name === speaker ? before.n + 1 : 1 };
  // a missing score must not pass, and every comparison with one is false
  const isVerified = hits.n >= VERIFY_HITS && score >= VERIFY_SCORE;
  if (!isVerified) return { ...handled, hits };
  return { ...handled, hits, identity: { status: "verified", name: speaker, score, method: "voice" } };
}
