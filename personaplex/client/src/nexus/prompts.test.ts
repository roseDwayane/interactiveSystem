/* The three prompts as they are before Story 8, word for word. Story 8 builds them from the card
   catalogue, and with the nine real cards they must stay exactly the same. */
import { expect, test } from "vitest";
import { CARDS } from "../world/cardCatalog";
import { NEXUS_GATE_PROMPT, NEXUS_GUEST_PROMPT, cardList, countInWords, nexusGuestPrompt, nexusOperatorPrompt } from "./prompts";

const GATE =
  "You are NEXUS, the calm voice of a personal operating system. " +
  "Someone just walked up. " +
  "Greet them in one short sentence and ask them to say their name so their voice can be verified. " +
  "Keep every reply under two sentences. " +
  "While they are unverified, politely answer small questions but do not open any work views.";

const GUEST =
  "You are NEXUS, the calm voice of a personal operating system. " +
  "The user is a guest. " +
  "Help briefly with questions. " +
  "The system has a World view with nine work cards: System, Social, Markets, Projects, Weather, Cognition, Hyperscanning, Intel and Audio. " +
  "When the user asks to start working or to see the world view, say exactly: Entering world mode. " +
  "When they ask to open one of the cards, say exactly: Opening <card name>. " +
  "When they ask to go back, say exactly: Going back. " +
  "When they ask for the avatar or standby view, say exactly: Returning home. " +
  "Otherwise answer normally in one or two sentences.";

const OPERATOR_SAM =
  "You are NEXUS, the calm voice of Sam's personal operating system. " +
  "Sam's identity was just verified by voice; welcome Sam back by name in one short sentence, then wait. " +
  "Help briefly with questions. " +
  "The system has a World view with nine work cards: System, Social, Markets, Projects, Weather, Cognition, Hyperscanning, Intel and Audio. " +
  "When Sam asks to start working or to see the world view, say exactly: Entering world mode. " +
  "When Sam asks to open one of the cards, say exactly: Opening <card name>. " +
  "When Sam asks to go back, say exactly: Going back. " +
  "When Sam asks for the avatar or standby view, say exactly: Returning home. " +
  "Otherwise answer normally in one or two sentences.";

test("the gate prompt", () => {
  expect(NEXUS_GATE_PROMPT).toBe(GATE);
});

test("the guest prompt", () => {
  expect(NEXUS_GUEST_PROMPT).toBe(GUEST);
});

test("the operator prompt, with the name in every place", () => {
  expect(nexusOperatorPrompt("Sam")).toBe(OPERATOR_SAM);
  expect(nexusOperatorPrompt("Alex")).toBe(OPERATOR_SAM.split("Sam").join("Alex"));
});

/* Story 8: the names and their number come from the catalogue. */
test("with the real cards, the prompts built from the catalogue are the recorded ones", () => {
  expect(nexusGuestPrompt(CARDS)).toBe(GUEST);
  expect(nexusOperatorPrompt("Sam", CARDS)).toBe(OPERATOR_SAM);
  expect(cardList()).toBe("System, Social, Markets, Projects, Weather, Cognition, Hyperscanning, Intel and Audio");
});

test("with TESTCARD added, both prompts name ten cards and include it", () => {
  const cards = [...CARDS, { ...CARDS[0], title: "TESTCARD", aliases: ["testcard"] }];
  const list = "System, Social, Markets, Projects, Weather, Cognition, Hyperscanning, Intel, Audio and Testcard";
  expect(nexusGuestPrompt(cards)).toBe(GUEST.replace(/nine work cards: [^.]*\./, `ten work cards: ${list}.`));
  expect(nexusOperatorPrompt("Sam", cards)).toBe(OPERATOR_SAM.replace(/nine work cards: [^.]*\./, `ten work cards: ${list}.`));
  expect(NEXUS_GATE_PROMPT).not.toMatch(/cards/);
});

test("numbers are written in words, and one card or none still reads as a list", () => {
  expect([1, 9, 10, 12, 20].map(countInWords)).toEqual(["one", "nine", "ten", "twelve", "twenty"]);
  expect(countInWords(21)).toBe("21");
  expect(cardList([CARDS[0]])).toBe("System");
  expect(cardList(CARDS.slice(0, 2))).toBe("System and Social");
});
