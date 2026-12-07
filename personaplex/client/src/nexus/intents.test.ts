/* What matchIntent returns for 27 recorded sentences. Only a deliberate change to the commands may
   change an expected value: Story 2 changed two, and Story 3 the eight that UC-3 rejects. */
import { describe, expect, test } from "vitest";
import { CARDS } from "../world/cardCatalog";
import { describeIntent, matchIntent } from "./intents";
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

  // written out here, so that an alias moved to another card fails
  const ALIASES: Record<string, string[]> = {
    SYSTEM: ["system", "系統", "系统"],
    SOCIAL: ["social", "社群", "社交", "社媒"],
    MARKETS: ["markets", "market", "stocks", "portfolio", "市場", "市场", "股票", "投資", "投资"],
    PROJECTS: ["projects", "project", "專案", "专案", "項目", "项目", "工程"],
    WEATHER: ["weather", "forecast", "天氣", "天气", "氣象"],
    COGNITION: ["cognition", "reasoning", "認知", "认知", "推理"],
    HYPERSCANNING: ["hyperscanning", "hyperscan", "hyper scanning", "eeg", "gaze", "brain", "brains", "超掃描", "超扫描",
      "腦波", "脑波", "注視", "注视", "眼動", "眼动", "雙腦", "双脑", "融合"],
    INTEL: ["intel", "intelligence", "news", "情報", "情报", "新聞", "新闻"],
    AUDIO: ["audio", "music", "spotify", "音樂", "音乐", "音訊", "音频", "聲音"],
  };
  const aliases = Object.entries(ALIASES).flatMap(([card, names]) => names.map((name) => [name, card] as const));
  test("there are 66 aliases, none of them twice, and the matcher uses exactly these", () => {
    expect(aliases).toHaveLength(66);
    expect(new Set(aliases.map(([name]) => name)).size).toBe(66);
    expect(Object.fromEntries(CARDS.map(({ title, aliases }) => [title, aliases]))).toEqual(ALIASES);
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

/* Story 3, after its review: every form, both ends of each sentence, the prefix rule and the model's
   confirmations, so that a matcher that searches inside sentences again cannot pass. */
describe("whole-sentence forms", () => {
  test.each<[string, Intent]>([
    ["打開這個", { kind: "open" }], ["打开这个", { kind: "open" }], ["open this", { kind: "open" }], ["select", { kind: "open" }],
    ["confirm", { kind: "open" }], ["enter", { kind: "open" }],
    ["說明", { kind: "show_help" }], ["说明", { kind: "show_help" }], ["help", { kind: "show_help" }], ["what can you do", { kind: "show_help" }],
    ["待機", { kind: "home" }], ["待机", { kind: "home" }], ["回到首頁", { kind: "home" }], ["go home", { kind: "home" }],
    ["standby", { kind: "home" }], ["back to the lobby", { kind: "home" }], ["embodied", { kind: "home" }],
    ["进入工作模式", { kind: "enter_world" }], ["世界模式", { kind: "enter_world" }], ["enter work mode", { kind: "enter_world" }],
    ["world view", { kind: "enter_world" }], ["start working", { kind: "enter_world" }], ["show me the cards", { kind: "enter_world" }],
    ["go to the world", { kind: "enter_world" }],
    ["訪客", { kind: "guest" }], ["访客模式", { kind: "guest" }], ["跳過驗證", { kind: "guest" }], ["guest", { kind: "guest" }],
    ["skip the verification", { kind: "guest" }],
    ["下一張", { kind: "next" }], ["下一页", { kind: "next" }], ["往右", { kind: "next" }], ["next card", { kind: "next" }],
    ["next one", { kind: "next" }], ["forward", { kind: "next" }],
    ["上一頁", { kind: "prev" }], ["上一个", { kind: "prev" }], ["向左", { kind: "prev" }], ["previous card", { kind: "prev" }],
    ["prev", { kind: "prev" }],
    ["回去", { kind: "back" }], ["关掉", { kind: "back" }], ["exit", { kind: "back" }], ["close it", { kind: "back" }], ["escape", { kind: "back" }],
    ["暂停", { kind: "pause" }], ["pause", { kind: "pause" }],
    ["继续", { kind: "resume" }], ["播放", { kind: "resume" }], ["continue", { kind: "resume" }], ["unpause", { kind: "resume" }],
    ["看看天氣", open("WEATHER")], ["查看天氣卡片", open("WEATHER")], ["open the weather card", open("WEATHER")],
    ["show markets", open("MARKETS")], ["go to hyperscanning", open("HYPERSCANNING")], ["bring up the eeg dashboard", open("HYPERSCANNING")],
    ["打開 markets", open("MARKETS")], ["open 系統", open("SYSTEM")], ["天气", focus("WEATHER")], ["hyper scanning", focus("HYPERSCANNING")],
    // a recogniser may put spaces between Chinese characters
    ["下 一 步", { kind: "next" }], ["暫 停", { kind: "pause" }], ["打 開 專 案", open("PROJECTS")], ["打 開 markets", open("MARKETS")],
    // the sentences that show both sides of the echo filter's line in shell.spec.ts
    ["please show the cards", { kind: "enter_world" }], ["please enter the world", { kind: "enter_world" }],
  ])("「%s」", (sentence, intent) => {
    expect(matchIntent(sentence, "speech")).toEqual(intent);
  });

  // each language, at each end of the sentence, and an open verb with a card name inside a sentence
  test.each([
    "不要暫停", "我不想繼續", "暫停一下", "上一步我們談到哪", "don't pause", "that's right", "next question",
    "help me understand this", "home is where the heart is", "continue reading",
    "我不想打開專案", "可以打開專案嗎", "don't open markets", "open markets now",
  ])("「%s」 is not a command", (sentence) => {
    expect(matchIntent(sentence, "speech")).toBeNull();
  });

  // design decision 3: one leading 請, 幫我 or please, before any whole command
  test.each<[string, Intent]>([
    ["請 next", { kind: "next" }], ["請next", { kind: "next" }], ["幫我 open markets", open("MARKETS")], ["请 pause", { kind: "pause" }],
    ["帮我 go back", { kind: "back" }], ["幫 我 下 一 步", { kind: "next" }], ["please 下一步", { kind: "next" }], ["请暫停", { kind: "pause" }],
  ])("「%s」 keeps its prefix's command", (sentence, intent) => {
    expect(matchIntent(sentence, "speech")).toEqual(intent);
  });

  test.each([
    "請幫我暫停", "please please next", "请幫我請暫停", "打開專案 please", "打開專案請",
    // English names are matched as they are written
    "s y s t e m", "E E G", "pleasesystem", "hyper scan",
  ])("「%s」 is not a command", (sentence) => {
    expect(matchIntent(sentence, "speech")).toBeNull();
  });

  test.each<[string, Intent | null]>([
    ["Sure, entering world mode.", { kind: "enter_world" }], ["Alright, going back now.", { kind: "back" }],
    ["Opening the weather card.", open("WEATHER")], ["Next card.", { kind: "next" }], ["Previous card.", { kind: "prev" }],
    ["Returning to standby.", { kind: "home" }], ["下一步", null], ["pause", null], ["Opening the fridge.", null],
  ])("the model's 「%s」", (sentence, intent) => {
    expect(matchIntent(sentence, "model")).toEqual(intent);
  });
});

/* Story 8: the matcher reads the card catalogue, and a test may pass its own. */
describe("a catalogue passed in", () => {
  const TESTCARD = { ...CARDS[0], title: "TESTCARD", aliases: ["testcard", "測試卡"] };
  const cards = [...CARDS, TESTCARD];

  test.each<[string, Intent]>([
    ["testcard", focus("TESTCARD")], ["測試卡", focus("TESTCARD")], ["open testcard", open("TESTCARD")],
    ["打開測試卡", open("TESTCARD")], ["天氣", focus("WEATHER")],
  ])("「%s」 with TESTCARD added", (sentence, intent) => {
    expect(matchIntent(sentence, "speech", cards)).toEqual(intent);
  });

  test("the model's confirmation names it too, and without it the real catalogue is used", () => {
    expect(matchIntent("Opening Testcard.", "model", cards)).toEqual(open("TESTCARD"));
    expect(matchIntent("Opening Testcard.", "model")).toBeNull();
    expect(matchIntent("testcard", "speech")).toBeNull();
  });
});

/* Story 8, after the final review: rules about the real cards that only the matcher can check. */
describe("the real cards and the commands", () => {
  // a card is matched before the commands, so an alias that is a command would hide that command
  test.each(CARDS.flatMap(({ title, aliases }) => aliases.map((alias) => [alias, title])))("the alias 「%s」 of %s is not a command", (alias) => {
    expect(matchIntent(alias, "speech", [])).toBeNull();
  });

  // the prompts name each card as cardList() writes it, and tell the model to say "Opening <card name>."
  test.each(CARDS.map(({ title }) => [title.charAt(0) + title.slice(1).toLowerCase(), title]))("the model's 「Opening %s.」 opens %s", (name, title) => {
    expect(matchIntent(`Opening ${name}.`, "model")).toEqual(open(title));
  });
});

/* Phase C: the pages of a dashboard, by the names in the catalogue (CardData.pages). */
describe("the pages of a dashboard", () => {
  const page = (id: string): Intent => ({ kind: "open", page: id });
  const pages = CARDS.flatMap(({ pages = [] }) => pages.flatMap(({ id, aliases }) => aliases.map((alias) => [alias, id] as const)));

  test("HYPERSCANNING names its 14 cells, and no other card has pages", () => {
    expect(CARDS.filter(({ pages }) => pages).map(({ title }) => title)).toEqual(["HYPERSCANNING"]);
    expect(new Set(pages.map(([, id]) => id)).size).toBe(14);
  });

  test.each(pages)("「%s」 alone opens the page %s", (alias, id) => {
    expect(matchIntent(alias, "speech")).toEqual(page(id));
  });

  test.each(pages)("「%s」 after a verb, and after 請 or please, opens the page %s", (alias, id) => {
    const forms = /^[a-z]/.test(alias)
      ? [`open ${alias}`, `show the ${alias}`, `open the ${alias} page`, `please open ${alias}`, `打開 ${alias}`, `打 開 ${alias}`, `打開 ${alias} 頁面`]
      : [`打開${alias}`, `顯示${alias}`, `看一下${alias}`, `請打開${alias}`, `幫 我 打 開 ${alias.split("").join(" ")}`, `打開${alias}頁面`];
    for (const sentence of forms) expect(matchIntent(sentence, "speech"), sentence).toEqual(page(id));
  });

  // a card and the commands are matched first, so a page name that is one of them would never be heard
  test.each(pages)("「%s」 is neither a card nor a command", (alias) => {
    const withoutPages = CARDS.map((card) => ({ ...card, pages: undefined }));
    expect(matchIntent(alias, "speech", withoutPages)).toBeNull();
  });

  test.each<[string, Intent]>([
    ["eeg", focus("HYPERSCANNING")],
    ["gaze", focus("HYPERSCANNING")],
    ["融合", focus("HYPERSCANNING")],
    ["打開 eeg", open("HYPERSCANNING")],
    ["open gaze", open("HYPERSCANNING")],
    ["打開融合", open("HYPERSCANNING")],
    ["下一步", { kind: "next" }],
    ["next step", { kind: "next" }],
    ["上一頁", { kind: "prev" }],
    ["open this", { kind: "open" }],
  ])("「%s」 is still what it was", (sentence, intent) => {
    expect(matchIntent(sentence, "speech")).toEqual(intent);
  });

  test.each(["我想看時間軸", "the timeline is long", "第三步怎麼做", "step 7", "第七步", "panel 5", "open step", "時間軸卡"])("「%s」 is not a command", (sentence) => {
    expect(matchIntent(sentence, "speech")).toBeNull();
  });

  // the model is never told to open a page; its sentences name a card only by its first word
  test.each<[string, Intent | null]>([
    ["Opening the timeline.", null],
    ["Opening step three.", null],
    ["Opening the EEG encoder.", open("HYPERSCANNING")],
  ])("the model's 「%s」", (sentence, intent) => {
    expect(matchIntent(sentence, "model")).toEqual(intent);
  });

  test("the command line names the page", () => {
    expect(describeIntent(page("timeline"))).toBe("OPEN PAGE TIMELINE");
    expect(describeIntent({ kind: "open" })).toBe("OPEN");
  });
});
