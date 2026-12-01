/* A guest keeps every prompt except the default one. */
import { expect, test } from "vitest";
import { promptForGuest } from "./promptPolicy";
import { NEXUS_GATE_PROMPT, NEXUS_GUEST_PROMPT, nexusOperatorPrompt } from "./prompts";

test("the default gate prompt becomes the guest prompt", () => {
  expect(promptForGuest(NEXUS_GATE_PROMPT)).toBe(NEXUS_GUEST_PROMPT);
});

test.each([
  ["one the user wrote", "Say good night."],
  ["the gate prompt with something added", `${NEXUS_GATE_PROMPT} Speak French.`],
  ["the gate prompt with a space at the end", `${NEXUS_GATE_PROMPT} `],
  ["the gate prompt with something in front", `Speak French. ${NEXUS_GATE_PROMPT}`],
  ["the gate prompt with a space in front", ` ${NEXUS_GATE_PROMPT}`],
  ["the gate prompt in capitals", NEXUS_GATE_PROMPT.toUpperCase()],
  ["only the beginning of the gate prompt", NEXUS_GATE_PROMPT.slice(0, 40)],
  ["an empty one", ""],
  ["the guest prompt itself", NEXUS_GUEST_PROMPT],
  ["a verified user's", nexusOperatorPrompt("Sam")],
  ["none, because there is no voice session", null],
])("any other prompt stays: %s", (_name, prompt) => {
  expect(promptForGuest(prompt)).toBeNull();
});
