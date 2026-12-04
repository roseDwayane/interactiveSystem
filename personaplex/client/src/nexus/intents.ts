/* Turn a sentence (from the user's speech or the model's transcript) into an Intent.
   Chinese and English are both accepted; the matcher is deliberately permissive for the
   user's speech and strict for the model, which only triggers on its scripted confirmations. */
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

const R = {
  home:   /(回到|返回|回去)?(待機|待机|首頁|首页|主畫面|主画面|人形|化身)|\b(go )?home\b|\bstandby\b|back to (the )?(start|avatar|lobby)|\bembodied\b/,
  back:   /(回去|返回|退出|上一頁|上一页|關掉|关掉|離開|离开)|\b(go )?back\b|\bexit\b|\bclose (this|it)\b|\bescape\b/,
  world:  /(進入|进入|開始|开始|打開|打开|切換|切换|回到)?(工作|世界)(模式|模组)?|\bwork mode\b|\bworld( mode| view)?\b|\bstart working\b|\blet(?:'s|s| s)? work\b|\bshow (me )?(the )?cards\b|\bcards\b/,
  openVb: /(打開|打开|開啟|开启|進入|进入|看看|看一下|查看|顯示|显示|切到|切換到|切换到)|\b(open|show|enter|launch|go to|bring up|pull up|load)\b/,
  next:   /(下一(個|个|張|张|頁|页|張卡|步)|往右|右邊|右边|向右)|\bnext\b|\bforward\b|\bright\b/,
  prev:   /(上一(個|个|張|张|頁|页|步)|往左|左邊|左边|向左)|\bprevious\b|\bprev\b|\bleft\b/,
  open:   /(打開這個|打开这个|開啟這個|开启这个|選這個|选这个|就這個|就这个|進去|进去|確認|确认|確定|确定)|\bopen (this|it|that)\b|\bselect\b|\bconfirm\b|\bgo in\b|\benter\b/,
  pause:  /(暫停|暂停|停一下|停止)|\bpause\b|\bhold\b|\bfreeze\b/,
  resume: /(繼續|继续|播放|恢復|恢复)|\bresume\b|\bcontinue\b|\bplay\b|\bunpause\b/,
  guest:  /(訪客|访客|跳過驗證|跳过验证|免驗證)|\bguest( mode)?\b|\bskip (the )?verification\b/,
  help:   /(幫助|帮助|說明|说明|指令|怎麼用|怎么用)|\bhelp\b|\bcommands\b|\bwhat can (i|you) do\b/,
};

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

  const q = squash(n);
  const test = (re: RegExp) => re.test(n) || re.test(q);
  const card = findCard(n);
  if (card) return test(R.openVb) ? { kind: "open_card", card } : { kind: "focus_card", card };
  if (test(R.home)) return { kind: "home" };
  if (test(R.world)) return { kind: "enter_world" };
  if (test(R.guest)) return { kind: "guest" };
  if (test(R.next)) return { kind: "next" };
  if (test(R.prev)) return { kind: "prev" };
  if (test(R.back)) return { kind: "back" };
  if (test(R.open)) return { kind: "open" };
  if (test(R.pause)) return { kind: "pause" };
  if (test(R.resume)) return { kind: "resume" };
  if (test(R.help)) return { kind: "show_help" };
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
