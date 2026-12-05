/* Turn a sentence (from the user's speech or the model's transcript) into an Intent.
   Chinese and English are both accepted. The user's whole sentence must be one command, so that
   everyday talk that only mentions a command word does nothing (Story 3, UC-3). The model only
   triggers on its scripted confirmations. */
import type { Intent, IntentSource } from "./types";

export const CARD_ALIASES: Record<string, string[]> = {
  SYSTEM:    ["system", "系統", "系统"],
  SOCIAL:    ["social", "社群", "社交", "社媒"],
  MARKETS:   ["markets", "market", "stocks", "portfolio", "市場", "市场", "股票", "投資", "投资"],
  PROJECTS:  ["projects", "project", "專案", "专案", "項目", "项目", "工程"],
  WEATHER:   ["weather", "forecast", "天氣", "天气", "氣象"],
  COGNITION: ["cognition", "reasoning", "認知", "认知", "推理"],
  HYPERSCANNING: ["hyperscanning", "hyperscan", "hyper scanning", "eeg", "gaze", "brain", "brains", "超掃描", "超扫描", "腦波", "脑波", "注視", "注视", "眼動", "眼动", "雙腦", "双脑", "融合"],
  INTEL:     ["intel", "intelligence", "news", "情報", "情报", "新聞", "新闻"],
  AUDIO:     ["audio", "music", "spotify", "音樂", "音乐", "音訊", "音频", "聲音"],
};

export const CARD_ORDER = Object.keys(CARD_ALIASES);

const normalize = (s: string) =>
  s.toLowerCase()
    .replace(/[“”"'`,.!?;:，。！？；：、()（）\[\]【】]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/* Collapsed form for Chinese matching (speech recognisers insert spaces between characters). */
const squash = (s: string) => s.replace(/\s+/g, "");

export function findCard(text: string): string | null {
  const n = normalize(text), q = squash(n);
  let best: { card: string; len: number } | null = null;
  for (const [card, aliases] of Object.entries(CARD_ALIASES)) {
    for (const a of aliases) {
      const hit = /^[a-z]/.test(a) ? new RegExp(`\\b${a}\\b`).test(n) : q.includes(a);
      if (hit && (!best || a.length > best.len)) best = { card, len: a.length };
    }
  }
  return best?.card ?? null;
}

/* Each form must be the whole sentence, after punctuation and one leading 請, 幫我 or "please" are
   removed. Chinese forms are matched without spaces, because speech recognisers put spaces between
   characters; English forms, and English card names, are matched with them. */
const whole = (zh: string, en: string) => ({ zh: new RegExp(`^(?:${zh})$`), en: new RegExp(`^(?:${en})$`) });
type Form = ReturnType<typeof whole>;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isLatin = (alias: string) => /^[a-z]/.test(alias);
/** A card's aliases that are written in Latin letters, or in Chinese, as one alternation. */
const aliasesOf = (card: string, latin: boolean) =>
  CARD_ALIASES[card].filter((alias) => isLatin(alias) === latin).map(escape).join("|") || "(?!)";

const R = {
  home:   whole("(回到|返回|回去)?(待機|待机|首頁|首页|主畫面|主画面|人形|化身)",
                "(go )?home|standby|back to (the )?(start|avatar|lobby)|embodied"),
  world:  whole("(進入|进入|開始|开始|打開|打开|切換|切换|切換到|切换到|回到)?(工作|世界)(模式|模组)?",
                "((enter|go to|open|switch to|start) (the )?)?(work mode|world( mode| view)?)|start working|let(?:'s|s| s)? work|show (me )?(the )?cards|cards"),
  guest:  whole("(訪客|访客)(模式)?|跳過驗證|跳过验证|免驗證", "guest( mode)?|skip (the )?verification"),
  next:   whole("下一(個|个|張|张|頁|页|張卡|步)|往右|右邊|右边|向右", "next( one| card| step| page)?|forward|right"),
  prev:   whole("上一(個|个|張|张|頁|页|步)|往左|左邊|左边|向左", "(previous|prev)( one| card| step| page)?|left"),
  back:   whole("回去|返回|退出|上一頁|上一页|關掉|关掉|離開|离开", "(go )?back|exit|close (this|it)|escape"),
  open:   whole("打開這個|打开这个|開啟這個|开启这个|選這個|选这个|就這個|就这个|進去|进去|確認|确认|確定|确定",
                "open (this|it|that)|select|confirm|go in|enter"),
  // D2: only pause or 暫停 pauses; hold, freeze, 停一下 and 停止 no longer do
  pause:  whole("暫停|暂停", "pause"),
  resume: whole("繼續|继续|播放|恢復|恢复", "resume|continue|play|unpause"),
  help:   whole("幫助|帮助|說明|说明|指令|怎麼用|怎么用", "help|commands|what can (i|you) do"),
};

const OPEN_ZH = "打開|打开|開啟|开启|進入|进入|看看|看一下|查看|顯示|显示|切到|切換到|切换到";
const OPEN_EN = "open|show|enter|launch|go to|bring up|pull up|load";
const CARD_FORMS = CARD_ORDER.map((card) => ({
  card,
  focus: whole(aliasesOf(card, false), aliasesOf(card, true)),
  open: whole(`(${OPEN_ZH})(${aliasesOf(card, false)})(卡|卡片)?`,
              `(${OPEN_EN}) (the )?(${CARD_ALIASES[card].map(escape).join("|")})( card| view| dashboard)?`),
  // a Chinese verb before an English name, such as 打開 markets
  openMixed: new RegExp(`^(?:${OPEN_ZH.split("").join(" ?").replace(/ \?\| \?/g, "|")}) ?(?:${aliasesOf(card, true)}) ?(?:卡 ?片?)?$`),
}));

/** The sentence without one leading 請, 幫我 or "please" (a recogniser may put spaces inside 幫我):
    spaced, and squashed for Chinese. */
function withoutPrefix(n: string) {
  const spaced = n.replace(/^(?:please(?: |(?=[^a-z ]))|(?:請|请|幫 ?我|帮 ?我) ?)/, "");
  return { spaced, squashed: squash(spaced) };
}

/* What the model is told to say (see prompts.ts). Strict so chit-chat never switches modes. */
const MODEL = {
  world: /\bentering world mode\b/,
  open:  /\bopening (the )?([a-z]+)( card| view| dashboard)?\b/,
  back:  /\bgoing back\b/,
  home:  /\breturning (home|to standby)\b/,
  next:  /\bnext card\b/,
  prev:  /\bprevious card\b/,
};

export function matchIntent(raw: string, source: IntentSource): Intent | null {
  const n = normalize(raw);
  if (!n) return null;

  if (source === "model") {
    if (MODEL.world.test(n)) return { kind: "enter_world" };
    const m = n.match(MODEL.open);
    if (m) { const card = findCard(m[2]); if (card) return { kind: "open_card", card }; }
    if (MODEL.home.test(n)) return { kind: "home" };
    if (MODEL.back.test(n)) return { kind: "back" };
    if (MODEL.next.test(n)) return { kind: "next" };
    if (MODEL.prev.test(n)) return { kind: "prev" };
    return null;
  }

  const { spaced, squashed } = withoutPrefix(n);
  const is = ({ zh, en }: Form) => zh.test(squashed) || en.test(spaced);
  for (const { card, focus, open, openMixed } of CARD_FORMS) {
    if (is(open) || openMixed.test(spaced)) return { kind: "open_card", card };
    if (is(focus)) return { kind: "focus_card", card };
  }
  if (is(R.home)) return { kind: "home" };
  if (is(R.world)) return { kind: "enter_world" };
  if (is(R.guest)) return { kind: "guest" };
  if (is(R.next)) return { kind: "next" };
  if (is(R.prev)) return { kind: "prev" };
  if (is(R.back)) return { kind: "back" };
  if (is(R.open)) return { kind: "open" };
  if (is(R.pause)) return { kind: "pause" };
  if (is(R.resume)) return { kind: "resume" };
  if (is(R.help)) return { kind: "show_help" };
  return null;
}

export function describeIntent(i: Intent): string {
  switch (i.kind) {
    case "enter_world": return "ENTER WORLD";
    case "open_card": return `OPEN ${i.card}`;
    case "focus_card": return `FOCUS ${i.card}`;
    case "next": return "NEXT";
    case "prev": return "PREV";
    case "open": return "OPEN";
    case "back": return "BACK";
    case "home": return "HOME";
    case "pause": return "PAUSE";
    case "resume": return "RESUME";
    case "guest": return "GUEST MODE";
    case "show_help": return "HELP";
  }
}
