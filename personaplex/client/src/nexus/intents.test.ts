/* What matchIntent returns for 27 recorded sentences. Only a deliberate change to the commands may
   change an expected value: Story 2 changed two, and Story 3 the eight that UC-3 rejects. */
import { describe, expect, test } from "vitest";
import { CARD_ALIASES, matchIntent } from "./intents";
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
  ["我今天工作很忙", null],   // Story 3: was { kind: "enter_world" }
  ["這個世界真大", null],   // Story 3: was { kind: "enter_world" }
  ["that's right", null],   // Story 3: was { kind: "next" }
  ["I left my keys at the office", null],   // Story 3: was { kind: "prev" }
  ["今天天氣怎麼樣", null],   // Story 3: was focus("WEATHER")
  ["my brain hurts", null],   // Story 3: was focus("HYPERSCANNING")
  ["what is on your mind, play it cool", null],   // Story 3: was { kind: "resume" }
  ["hold on a second", null],   // Story 3: was { kind: "pause" }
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

/* Story 3 (UC-3, D2): the whole sentence must be one command. */
describe("UC-3", () => {
  const ACCEPT = SPEECH.filter(([, intent]) => intent !== null);
  const REJECT = SPEECH.filter(([, intent]) => intent === null).map(([sentence]) => sentence);

  test("the lists have 14 and 8 sentences", () => {
    expect([ACCEPT.length, REJECT.length]).toEqual([14, 8]);
  });

  test.each(REJECT)("「%s」 is not a command", (sentence) => {
    expect(matchIntent(sentence, "speech")).toBeNull();
  });

  // D2: only pause or 暫停 pauses
  test.each(["hold", "freeze", "停一下", "停止"])("「%s」 does not pause", (sentence) => {
    expect(matchIntent(sentence, "speech")).toBeNull();
  });

  // Story 2's side effect: the words alone are commands, a sentence that contains them is not
  test.each(["我下一步要做什麼", "上一步我們談到哪"])("「%s」 is not a command", (sentence) => {
    expect(matchIntent(sentence, "speech")).toBeNull();
  });

  const aliases = Object.entries(CARD_ALIASES).flatMap(([card, names]) => names.map((name) => [name, card] as const));
  test("there are 66 aliases, none of them twice", () => {
    expect(aliases).toHaveLength(66);
    expect(new Set(aliases.map(([name]) => name)).size).toBe(66);
  });

  test.each(aliases)("「%s」 alone focuses %s", (name, card) => {
    expect(matchIntent(name, "speech")).toEqual(focus(card));
  });

  // 請, 幫我 and please may come first; they are not in the rejected list
  const prefixed = ACCEPT.flatMap(([sentence, intent]) => (/[a-z]/i.test(sentence)
    ? [[`please ${sentence}`, intent]] : [[`請${sentence}`, intent], [`幫我${sentence}`, intent]]) as [string, Intent][]);
  test.each(prefixed)("「%s」 is the same command without its prefix", (sentence, intent) => {
    expect(matchIntent(sentence, "speech")).toEqual(intent);
  });
});
