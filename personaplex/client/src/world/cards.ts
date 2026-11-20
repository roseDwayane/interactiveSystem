/* World cards: data + HTML template (port of World_Cards/cards.js). Order = carousel order. */

const svg = (body: string) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS: Record<string, string> = {
  system:    svg(`<circle cx="24" cy="24" r="6"/><circle cx="24" cy="24" r="14" stroke-dasharray="4 5"/><path d="M24 4v6M24 38v6M4 24h6M38 24h6"/>`),
  social:    svg(`<path d="M24 5l16 9.5v19L24 43 8 33.5v-19z"/><path d="M24 5l-8 28.5M24 5l8 28.5M8 14.5h32M16 33.5h16"/><circle cx="24" cy="24" r="3"/>`),
  markets:   svg(`<path d="M10 14v20M6 20h8v8H6zM24 8v32M20 16h8v14h-8zM38 12v24M34 18h8v10h-8z"/>`),
  projects:  svg(`<rect x="8" y="8" width="32" height="8" rx="2"/><rect x="8" y="20" width="32" height="8" rx="2"/><rect x="8" y="32" width="32" height="8" rx="2"/><path d="M13 12h2M13 24h2M13 36h2"/>`),
  weather:   svg(`<path d="M14 30a8 8 0 0 1 1-16 10 10 0 0 1 19 2 7 7 0 0 1 1 14z"/><path d="M16 36l-2 6M24 36l-2 6M32 36l-2 6"/>`),
  cognition: svg(`<circle cx="24" cy="24" r="3"/><ellipse cx="24" cy="24" rx="18" ry="7"/><ellipse cx="24" cy="24" rx="18" ry="7" transform="rotate(60 24 24)"/><ellipse cx="24" cy="24" rx="18" ry="7" transform="rotate(-60 24 24)"/>`),
  intel:     svg(`<path d="M8 20a22 22 0 0 1 32 0M14 27a13 13 0 0 1 20 0M20 34a5 5 0 0 1 8 0"/><circle cx="24" cy="40" r="1.5" fill="currentColor"/>`),
  audio:     svg(`<path d="M8 24v2M14 18v12M20 12v24M26 16v16M32 20v8M38 23v2M44 24v1"/>`),
  hyperscan: svg(`<circle cx="15" cy="27" r="8"/><circle cx="33" cy="27" r="8"/><path d="M15 19c4-10 14-10 18 0" stroke-dasharray="3 3"/><path d="M11 21c1-5 6-6 8-3M37 21c-1-5-6-6-8-3"/><path d="M8 41h32"/>`),
};

export type CardData = {
  id: string; status: string; phase: string; icon: string; title: string; summary: string;
  telemetry: number[]; stats: [[string, string], [string, string]]; foot: [string, string];
  /* what the Assistant dashboard shows when this card is opened; kind picks the widget (default: closed-loop) */
  dash: { kind?: DashKind; eyebrow: string; sub: string; run: string; system: string };
};
export type DashKind = "loop" | "hyperscan";

export const CARDS: CardData[] = [
  { id: 'M-10', status: 'NOMINAL',       phase: 'PHASE 1', icon: 'system',    title: 'SYSTEM',
    summary: 'Apple GPU. Render path stable, spatial lock engaged.',
    telemetry: [20,24,22,30,28,34,33,40,38,36,44,42,48,46,52,50,58,54,60,57],
    stats: [['FRAME', '16'], ['LOAD', '28%']], foot: ['FOCUSED SYSTEM', 'OPENED SYSTEM'],
    dash: { eyebrow: 'PLATE · SYSTEM', sub: 'RENDER PATH <span>vs</span> SPATIAL LOCK', run: '2026-010', system: 'NEXUS-CORE' } },
  { id: 'M-01', status: 'ONLINE',        phase: 'PHASE 3', icon: 'social',    title: 'SOCIAL',
    summary: '70K reach · 12K interactions · 6.1% engagement · +54% growth in 30d.',
    telemetry: [10,12,14,13,18,20,24,26,30,34,38,40,44,50,54,60,66,70,76,80],
    stats: [['FOLLOWERS', '16K'], ['30D', '+5.5K']], foot: ['FOCUSED SOCIAL', 'OPENED SOCIAL'],
    dash: { eyebrow: 'PLATE · SOCIAL', sub: 'REACH <span>vs</span> ENGAGEMENT', run: '2026-001', system: 'SOCIAL-AGENT' } },
  { id: 'M-02', status: 'MARKET CLOSED', phase: 'PHASE 2', icon: 'markets',   title: 'MARKETS',
    summary: 'Portfolio +65.80% all time. AMD leading at +272.94%.',
    telemetry: [30,32,28,36,40,38,46,44,52,48,56,60,58,66,64,72,70,78,84,82],
    stats: [['VALUE', '$8.1K'], ['DAY', '+1.33%']], foot: ['FOCUSED MARKETS', 'OPENED MARKETS'],
    dash: { eyebrow: 'PLATE · MARKETS', sub: 'PORTFOLIO <span>vs</span> BENCHMARK', run: '2026-002', system: 'MARKET-LLM' } },
  { id: 'M-03', status: 'NOMINAL',       phase: 'PHASE 2', icon: 'projects',  title: 'PROJECTS',
    summary: 'AI Content Agent Dashboard — Instagram intelligence, 6 AI agents, and a Telegram bot.',
    telemetry: [40,42,38,44,50,46,52,48,56,54,60,58,64,62,66,70,68,72,76,74],
    stats: [['ACTIVE', '08'], ['ISSUES', '0']], foot: ['FOCUSED PROJECTS', 'OPENED PROJECTS'],
    dash: { eyebrow: 'PLATE · PROJECTS', sub: 'CLOSED-LOOP DISCOVERY <span>vs</span> SACCHAROMYCES CEREVISIAE', run: '2026-041', system: 'EVE-LLM' } },
  { id: 'M-04', status: 'PARTLY CLOUDY', phase: 'PHASE 2', icon: 'weather',   title: 'WEATHER',
    summary: 'Partly cloudy, feels like 29°, 71% humidity.',
    telemetry: [60,58,56,52,50,46,44,40,42,38,36,40,44,48,52,56,58,62,66,64],
    stats: [['TEMP', '27°'], ['WIND', '15KM/H']], foot: ['FOCUSED WEATHER', 'OPENED WEATHER'],
    dash: { eyebrow: 'PLATE · WEATHER', sub: 'FORECAST <span>vs</span> OBSERVED', run: '2026-004', system: 'WX-MODEL' } },
  { id: 'M-07', status: 'SYNC',          phase: 'PHASE 3', icon: 'cognition', title: 'COGNITION',
    summary: 'Reasoning core — reserved for Phase 3 activation.',
    telemetry: [50,50,52,50,51,50,49,50,52,50,50,51,50,49,50,50,52,50,50,51],
    stats: [['STATUS', 'STANDBY'], ['TIER', '03']], foot: ['FOCUSED COGNITION', 'OPENED COGNITION'],
    dash: { eyebrow: 'PLATE · COGNITION', sub: 'REASONING CORE <span>vs</span> BASELINE', run: '2026-007', system: 'COG-CORE' } },
  { id: 'M-09', status: 'FUSING',        phase: 'PHASE 3', icon: 'hyperscan', title: 'HYPERSCANNING',
    summary: 'Dyadic interaction from gaze + EEG. Fuzzy fusion 90.0% vs gaze 68.8% / EEG 78.8%, 92 windows recovered.',
    telemetry: [50,46,55,62,70,74,68,76,58,50,42,36,30,26,34,28,40,48,38,46],
    stats: [['PAIRS', '40'], ['FUSED', '90.0%']], foot: ['FOCUSED HYPERSCANNING', 'OPENED HYPERSCANNING'],
    dash: { kind: 'hyperscan', eyebrow: 'PLATE · HYPERSCANNING', sub: 'GAZE <span>vs</span> EEG · FUZZY FUSION', run: 'SYNTH-01', system: 'FUZZY-GATE' } },
  { id: 'M-08', status: 'ONLINE',        phase: 'PHASE 2', icon: 'intel',     title: 'INTEL',
    summary: 'F1 in Texas: the American race that fans love to attend.',
    telemetry: [20,22,60,30,24,26,70,34,28,30,80,38,30,32,66,36,30,34,72,40],
    stats: [['STORIES', '24'], ['FEEDS', '4']], foot: ['FOCUSED INTEL', 'OPENED INTEL'],
    dash: { eyebrow: 'PLATE · INTEL', sub: 'FEEDS <span>vs</span> SIGNAL', run: '2026-008', system: 'INTEL-FEED' } },
  { id: 'M-05', status: 'ONLINE',        phase: 'PHASE 1', icon: 'audio',     title: 'AUDIO',
    summary: 'Spotify linked. Lo-fi focus set queued for the evening.',
    telemetry: [30,60,40,70,36,64,44,76,40,68,34,62,46,74,38,66,42,70,36,60],
    stats: [['QUEUE', '12'], ['LEVEL', '-6dB']], foot: ['FOCUSED AUDIO', 'OPENED AUDIO'],
    dash: { eyebrow: 'PLATE · AUDIO', sub: 'QUEUE <span>vs</span> LEVEL', run: '2026-005', system: 'AUDIO-LINK' } },
];

export const cardIndex = (title: string) => CARDS.findIndex((c) => c.title === title.toUpperCase());

export function sparkline(values: number[], w = 240, h = 48): string {
  const min = Math.min(...values), max = Math.max(...values);
  const span = Math.max(1, max - min);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 4 - ((v - min) / span) * (h - 8)]);
  const line = pts.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ");
  const area = `M0,${h} L${line.replace(/ /g, " L")} L${w},${h} Z`;
  const last = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <path class="area" d="${area}"/>
    <polyline class="line" points="${line}"/>
    <circle class="dot" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.2"/>
  </svg>`;
}

export function cardHTML(c: CardData): string {
  return `
    <div class="card-top"><span class="id">${c.id}</span><span class="status"><i></i>${c.status}</span></div>
    <div class="phase">${c.phase}</div>
    <div class="icon">${ICONS[c.icon]}</div>
    <h2>${c.title}</h2>
    <p class="summary">${c.summary}</p>
    <div class="tele"><span class="lbl">TELEMETRY</span>${sparkline(c.telemetry)}</div>
    <div class="stats">
      <div><span class="lbl">${c.stats[0][0]}</span><b>${c.stats[0][1]}</b></div>
      <div><span class="lbl">${c.stats[1][0]}</span><b>${c.stats[1][1]}</b></div>
    </div>
    <div class="foot"><span>${c.foot[0]}</span><span>${c.foot[1]}</span></div>
    <i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>
    <div class="glow"></div>`;
}
