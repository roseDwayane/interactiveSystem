/* The card catalogue: every World card, defined once, with the names a user may say for it. Order =
   carousel order. World, the voice commands and the model's prompts all read this list, and
   cards.ts draws the cards. */

export type CardData = {
  id: string; status: string; phase: string; icon: string; title: string;
  /** What a user may say for this card, in lower case. Each one belongs to one card only. */
  aliases: string[];
  summary: string;
  telemetry: number[]; stats: [[string, string], [string, string]]; foot: [string, string];
  /* what the Assistant dashboard shows when this card is opened; kind picks the widget (default: closed-loop) */
  dash: { kind?: DashKind; eyebrow: string; sub: string; run: string; system: string };
  /** The pages that the card's dashboard opens on top of itself, with what a user may say for each.
      Saying one in Assistant opens it; the dashboard knows the page by its id. A page's aliases are
      heard like a card's, so none may sound like any other alias in the catalogue. */
  pages?: CardPage[];
};
export type CardPage = { id: string; aliases: string[] };
/** A dashboard kind. Only the registered kinds exist (dashboard/registry.ts); checkCatalog checks it. */
export type DashKind = string;

/* The HYPERSCANNING cells (dashboard/hyperscan/cells.ts), in the same order. "eeg", "gaze" and 融合
   alone are the card, so the pages that show them have longer names. */
const step = (n: number, en: string, zh: string, ...names: string[]): string[] =>
  [`step ${n}`, `step ${en}`, `第${n}步`, `第${zh}步`, `步驟${n}`, `步骤${n}`, `步驟${zh}`, `步骤${zh}`, ...names];
const panel = (n: number, en: string, zh: string, ...names: string[]): string[] =>
  [`panel ${n}`, `panel ${en}`, `面板${n}`, `面板${zh}`, ...names];
const HYPERSCAN_PAGES: CardPage[] = [
  { id: "phases", aliases: ["phases", "interaction phases", "階段", "阶段", "互動階段", "互动阶段"] },
  { id: "accuracy", aliases: ["accuracy", "accuracies", "準確率", "准确率"] },
  { id: "calibrate", aliases: step(1, "one", "一", "calibrate", "calibration", "校準", "校准") },
  { id: "entropy", aliases: step(2, "two", "二", "entropy", "熵") },
  { id: "fuzzify", aliases: step(3, "three", "三", "fuzzify", "模糊化") },
  { id: "rules", aliases: step(4, "four", "四", "rules", "fuzzy rules", "規則", "规则") },
  { id: "defuzzify", aliases: step(5, "five", "五", "defuzzify", "解模糊") },
  { id: "verdict", aliases: step(6, "six", "六", "verdict", "判決", "判决") },
  { id: "gaze", aliases: panel(1, "one", "一", "gaze encoder", "注視編碼器", "注视编码器") },
  { id: "eeg", aliases: panel(2, "two", "二", "eeg encoder", "腦波編碼器", "脑波编码器") },
  { id: "view", aliases: ["this window", "session view", "這個視窗", "这个视窗", "這個窗口", "这个窗口", "中央畫面", "中央画面"] },
  { id: "fusion", aliases: panel(3, "three", "三", "fuzzy fusion", "模糊融合") },
  { id: "events", aliases: panel(4, "four", "四", "events", "event log", "事件", "事件紀錄", "事件记录") },
  { id: "timeline", aliases: ["timeline", "alpha timeline", "fusion weight", "時間軸", "时间轴", "融合權重", "融合权重"] },
];

export const CARDS: CardData[] = [
  { id: 'M-10', status: 'NOMINAL',       phase: 'PHASE 1', icon: 'system',    title: 'SYSTEM',
    aliases: ['system', '系統', '系统'],
    summary: 'Apple GPU. Render path stable, spatial lock engaged.',
    telemetry: [20,24,22,30,28,34,33,40,38,36,44,42,48,46,52,50,58,54,60,57],
    stats: [['FRAME', '16'], ['LOAD', '28%']], foot: ['FOCUSED SYSTEM', 'OPENED SYSTEM'],
    dash: { kind: 'system', eyebrow: 'PLATE · SYSTEM', sub: 'MODE · CAMERA · SPEECH · VOICE LINK', run: 'LOCAL', system: 'NEXUS-CORE' } },
  { id: 'M-01', status: 'ONLINE',        phase: 'PHASE 3', icon: 'social',    title: 'SOCIAL',
    aliases: ['social', '社群', '社交', '社媒'],
    summary: '70K reach · 12K interactions · 6.1% engagement · +54% growth in 30d.',
    telemetry: [10,12,14,13,18,20,24,26,30,34,38,40,44,50,54,60,66,70,76,80],
    stats: [['FOLLOWERS', '16K'], ['30D', '+5.5K']], foot: ['FOCUSED SOCIAL', 'OPENED SOCIAL'],
    dash: { eyebrow: 'PLATE · SOCIAL', sub: 'REACH <span>vs</span> ENGAGEMENT', run: '2026-001', system: 'SOCIAL-AGENT' } },
  { id: 'M-02', status: 'MARKET CLOSED', phase: 'PHASE 2', icon: 'markets',   title: 'MARKETS',
    aliases: ['markets', 'market', 'stocks', 'portfolio', '市場', '市场', '股票', '投資', '投资'],
    summary: 'Portfolio +65.80% all time. AMD leading at +272.94%.',
    telemetry: [30,32,28,36,40,38,46,44,52,48,56,60,58,66,64,72,70,78,84,82],
    stats: [['VALUE', '$8.1K'], ['DAY', '+1.33%']], foot: ['FOCUSED MARKETS', 'OPENED MARKETS'],
    dash: { eyebrow: 'PLATE · MARKETS', sub: 'PORTFOLIO <span>vs</span> BENCHMARK', run: '2026-002', system: 'MARKET-LLM' } },
  { id: 'M-03', status: 'NOMINAL',       phase: 'PHASE 2', icon: 'projects',  title: 'PROJECTS',
    aliases: ['projects', 'project', '專案', '专案', '項目', '项目', '工程'],
    summary: 'AI Content Agent Dashboard — Instagram intelligence, 6 AI agents, and a Telegram bot.',
    telemetry: [40,42,38,44,50,46,52,48,56,54,60,58,64,62,66,70,68,72,76,74],
    stats: [['ACTIVE', '08'], ['ISSUES', '0']], foot: ['FOCUSED PROJECTS', 'OPENED PROJECTS'],
    dash: { eyebrow: 'PLATE · PROJECTS', sub: 'CLOSED-LOOP DISCOVERY <span>vs</span> SACCHAROMYCES CEREVISIAE', run: '2026-041', system: 'EVE-LLM' } },
  { id: 'M-04', status: 'PARTLY CLOUDY', phase: 'PHASE 2', icon: 'weather',   title: 'WEATHER',
    aliases: ['weather', 'forecast', '天氣', '天气', '氣象'],
    summary: 'Partly cloudy, feels like 29°, 71% humidity.',
    telemetry: [60,58,56,52,50,46,44,40,42,38,36,40,44,48,52,56,58,62,66,64],
    stats: [['TEMP', '27°'], ['WIND', '15KM/H']], foot: ['FOCUSED WEATHER', 'OPENED WEATHER'],
    dash: { eyebrow: 'PLATE · WEATHER', sub: 'FORECAST <span>vs</span> OBSERVED', run: '2026-004', system: 'WX-MODEL' } },
  { id: 'M-07', status: 'SYNC',          phase: 'PHASE 3', icon: 'cognition', title: 'COGNITION',
    aliases: ['cognition', 'reasoning', '認知', '认知', '推理'],
    summary: 'Reasoning core — reserved for Phase 3 activation.',
    telemetry: [50,50,52,50,51,50,49,50,52,50,50,51,50,49,50,50,52,50,50,51],
    stats: [['STATUS', 'STANDBY'], ['TIER', '03']], foot: ['FOCUSED COGNITION', 'OPENED COGNITION'],
    dash: { eyebrow: 'PLATE · COGNITION', sub: 'REASONING CORE <span>vs</span> BASELINE', run: '2026-007', system: 'COG-CORE' } },
  { id: 'M-09', status: 'FUSING',        phase: 'PHASE 3', icon: 'hyperscan', title: 'HYPERSCANNING',
    aliases: ['hyperscanning', 'hyperscan', 'hyper scanning', 'eeg', 'gaze', 'brain', 'brains', '超掃描', '超扫描', '腦波', '脑波', '注視', '注视', '眼動', '眼动', '雙腦', '双脑', '融合'],
    summary: 'Dyadic interaction from gaze + EEG. Fuzzy fusion 90.0% vs gaze 68.8% / EEG 78.8%, 92 windows recovered.',
    telemetry: [50,46,55,62,70,74,68,76,58,50,42,36,30,26,34,28,40,48,38,46],
    stats: [['PAIRS', '40'], ['FUSED', '90.0%']], foot: ['FOCUSED HYPERSCANNING', 'OPENED HYPERSCANNING'],
    dash: { kind: 'hyperscan', eyebrow: 'PLATE · HYPERSCANNING', sub: 'GAZE <span>vs</span> EEG · FUZZY FUSION', run: 'SYNTH-01', system: 'FUZZY-GATE' },
    pages: HYPERSCAN_PAGES },
  { id: 'M-08', status: 'ONLINE',        phase: 'PHASE 2', icon: 'intel',     title: 'INTEL',
    aliases: ['intel', 'intelligence', 'news', '情報', '情报', '新聞', '新闻'],
    summary: 'F1 in Texas: the American race that fans love to attend.',
    telemetry: [20,22,60,30,24,26,70,34,28,30,80,38,30,32,66,36,30,34,72,40],
    stats: [['STORIES', '24'], ['FEEDS', '4']], foot: ['FOCUSED INTEL', 'OPENED INTEL'],
    dash: { eyebrow: 'PLATE · INTEL', sub: 'FEEDS <span>vs</span> SIGNAL', run: '2026-008', system: 'INTEL-FEED' } },
  { id: 'M-05', status: 'ONLINE',        phase: 'PHASE 1', icon: 'audio',     title: 'AUDIO',
    aliases: ['audio', 'music', 'spotify', '音樂', '音乐', '音訊', '音频', '聲音'],
    summary: 'Spotify linked. Lo-fi focus set queued for the evening.',
    telemetry: [30,60,40,70,36,64,44,76,40,68,34,62,46,74,38,66,42,70,36,60],
    stats: [['QUEUE', '12'], ['LEVEL', '-6dB']], foot: ['FOCUSED AUDIO', 'OPENED AUDIO'],
    dash: { eyebrow: 'PLATE · AUDIO', sub: 'QUEUE <span>vs</span> LEVEL', run: '2026-005', system: 'AUDIO-LINK' } },
];

export const cardIndex = (title: string) => CARDS.findIndex((c) => c.title === title.toUpperCase());

export type CatalogProblem = { card: string; field: "title" | "aliases" | "dash.kind" | "pages"; problem: string };

/* What the voice matcher can hear: lower case Latin letters, digits, Chinese characters and single
   spaces. Anything else is removed or changed before matching, so an alias with it is never heard. */
const HEARABLE = /^[a-z0-9\u3400-\u9fff]+( [a-z0-9\u3400-\u9fff]+)*$/;

/** Everything wrong with a catalogue, by card and field. `dashKinds` are the registered kinds. */
export function checkCatalog(cards: readonly CardData[], dashKinds: readonly string[]): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  const titles = new Map<string, number>();
  // an alias by what the matcher compares: spaces do not count
  // whose it is: a card's own aliases, or one page's; one owner may spell an alias with and without spaces
  const heardAs = new Map<string, { owner: string; name: string; alias: string }>();
  const listed = new Set<string>();
  for (const [index, { title, aliases, dash, pages }] of cards.entries()) {
    const card = title || "(no title)";
    const report = (field: CatalogProblem["field"], problem: string) => { problems.push({ card, field, problem }); };
    const hear = (field: "aliases" | "pages", alias: string, owner: string, name: string) => {
      if (!HEARABLE.test(alias)) { report(field, `"${alias}" cannot be heard: use lower case letters, digits, Chinese and single spaces`); return; }
      if (listed.has(`${owner} ${alias}`)) { report(field, `"${alias}" is listed twice`); return; }
      listed.add(`${owner} ${alias}`);
      const heard = alias.replace(/ /g, "");
      const first = heardAs.get(heard);
      if (!first) heardAs.set(heard, { owner, name, alias });
      else if (first.owner !== owner) report(field, `"${alias}" sounds the same as "${first.alias}" of ${first.name}`);
    };
    if (!title) report("title", "is empty");
    else if (!/^[A-Z]+$/.test(title)) report("title", "must be one word in capital letters");
    const key = title.toUpperCase();
    titles.set(key, (titles.get(key) ?? 0) + 1);
    if (titles.get(key) === 2) report("title", "belongs to more than one card");

    if (!aliases?.length) report("aliases", "has none");
    else if (title && !aliases.includes(title.toLowerCase())) {
      report("aliases", `must include "${title.toLowerCase()}", or the model's "Opening ${title}." finds no card`);
    }
    for (const alias of aliases ?? []) hear("aliases", alias, `${index}`, card);
    const ids = new Set<string>();
    for (const { id, aliases: names } of pages ?? []) {
      if (!/^[a-z]+$/.test(id)) report("pages", `the id "${id}" must be one word in lower case letters`);
      else if (ids.has(id)) report("pages", `the id "${id}" is used twice`);
      ids.add(id);
      if (!names.length) report("pages", `"${id}" has no aliases`);
      for (const alias of names) hear("pages", alias, `${index}/${id}`, `${card} page ${id}`);
    }
    const kind = dash.kind ?? "loop";
    if (!dashKinds.includes(kind)) report("dash.kind", `"${kind}" is not a registered dashboard`);
  }
  return problems;
}
