/* What matchIntent returns today for 27 sentences, including known mistakes. Only a deliberate
   change to the commands may change an expected value. */
import { describe, expect, test } from "vitest";
import { matchIntent } from "./intents";
import type { Intent } from "./types";

const open = (card: string): Intent => ({ kind: "open_card", card });
const focus = (card: string): Intent => ({ kind: "focus_card", card });

const SPEECH: [string, Intent | null][] = [
  ["下一步", { kind: "next" }],   // Story 2: was null
  ["上一步", { kind: "prev" }],   // Story 2: was null
  ["下一個", { kind: "next" }],
  ["進入工作模式", { kind: "enter_world" }],
  ["開始工作", { kind: "enter_world" }],
  ["let's work", { kind: "enter_world" }],
  ["打開專案", open("PROJECTS")],
  ["open markets", open("MARKETS")],
  ["打開超掃描", open("HYPERSCANNING")],
  ["暫停", { kind: "pause" }],
  ["繼續", { kind: "resume" }],
  ["返回", { kind: "back" }],
  ["回到待機", { kind: "home" }],
  ["訪客模式", { kind: "guest" }],
  ["我今天工作很忙", { kind: "enter_world" }],
  ["這個世界真大", { kind: "enter_world" }],
  ["that's right", { kind: "next" }],
  ["I left my keys at the office", { kind: "prev" }],
  ["今天天氣怎麼樣", focus("WEATHER")],
  ["my brain hurts", focus("HYPERSCANNING")],
  ["what is on your mind, play it cool", { kind: "resume" }],
  ["hold on a second", { kind: "pause" }],
];

const MODEL: [string, Intent | null][] = [
  ["Entering world mode.", { kind: "enter_world" }],
  ["Opening Projects.", open("PROJECTS")],
  ["Opening Hyperscanning.", open("HYPERSCANNING")],
  ["Going back.", { kind: "back" }],
  ["Returning home.", { kind: "home" }],
];

test("there are 27 recorded sentences", () => {
  expect(SPEECH.length + MODEL.length).toBe(27);
});

describe("what the user says", () => {
  test.each(SPEECH)("%s", (sentence, intent) => {
    expect(matchIntent(sentence, "speech")).toEqual(intent);
  });
});

describe("what the model confirms", () => {
  test.each(MODEL)("%s", (sentence, intent) => {
    expect(matchIntent(sentence, "model")).toEqual(intent);
  });
});

/* Story 2: every voice command that the help names. The five below are named by the HUD and
   HOW_TO_RUN.md but are not among the 27; the 27 already cover the rest. tests/helpCommands.test.mjs
   reads the HUD's own text. */
describe("commands that the help names", () => {
  test.each<[string, Intent]>([
    ["待機", { kind: "home" }],
    ["next", { kind: "next" }],
    ["go back", { kind: "back" }],
    ["home", { kind: "home" }],
    ["open projects", open("PROJECTS")],
  ])("%s", (sentence, intent) => {
    expect(matchIntent(sentence, "speech")).toEqual(intent);
  });
});
