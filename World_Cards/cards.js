// 卡片資料與 HTML 模板。
// 每張卡片欄位：id（左上編號）、status（右上狀態）、phase、icon（inline SVG）、title（大標題）、
// summary（一句摘要）、telemetry（折線圖數列，任意長度）、stats（兩個數字）、foot（底部兩個 chip）。
// 順序就是輪播順序。

const svg = (body) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  system:    svg(`<circle cx="24" cy="24" r="6"/><circle cx="24" cy="24" r="14" stroke-dasharray="4 5"/><path d="M24 4v6M24 38v6M4 24h6M38 24h6"/>`),
  social:    svg(`<path d="M24 5l16 9.5v19L24 43 8 33.5v-19z"/><path d="M24 5l-8 28.5M24 5l8 28.5M8 14.5h32M16 33.5h16"/><circle cx="24" cy="24" r="3"/>`),
  markets:   svg(`<path d="M10 14v20M6 20h8v8H6zM24 8v32M20 16h8v14h-8zM38 12v24M34 18h8v10h-8z"/>`),
  projects:  svg(`<rect x="8" y="8" width="32" height="8" rx="2"/><rect x="8" y="20" width="32" height="8" rx="2"/><rect x="8" y="32" width="32" height="8" rx="2"/><path d="M13 12h2M13 24h2M13 36h2"/>`),
  weather:   svg(`<path d="M14 30a8 8 0 0 1 1-16 10 10 0 0 1 19 2 7 7 0 0 1 1 14z"/><path d="M16 36l-2 6M24 36l-2 6M32 36l-2 6"/>`),
  cognition: svg(`<circle cx="24" cy="24" r="3"/><ellipse cx="24" cy="24" rx="18" ry="7"/><ellipse cx="24" cy="24" rx="18" ry="7" transform="rotate(60 24 24)"/><ellipse cx="24" cy="24" rx="18" ry="7" transform="rotate(-60 24 24)"/>`),
  intel:     svg(`<path d="M8 20a22 22 0 0 1 32 0M14 27a13 13 0 0 1 20 0M20 34a5 5 0 0 1 8 0"/><circle cx="24" cy="40" r="1.5" fill="currentColor"/>`),
  audio:     svg(`<path d="M8 24v2M14 18v12M20 12v24M26 16v16M32 20v8M38 23v2M44 24v1"/>`),
};

export const CARDS = [
  { id: 'M-10', status: 'NOMINAL',       phase: 'PHASE 1', icon: 'system',    title: 'SYSTEM',
    summary: 'Apple GPU. Render path stable, spatial lock engaged.',
    telemetry: [20,24,22,30,28,34,33,40,38,36,44,42,48,46,52,50,58,54,60,57],
    stats: [['FRAME', '16'], ['LOAD', '28%']], foot: ['FOCUSED SYSTEM', 'OPENED SYSTEM'] },
  { id: 'M-01', status: 'ONLINE',        phase: 'PHASE 3', icon: 'social',    title: 'SOCIAL',
    summary: '70K reach · 12K interactions · 6.1% engagement · +54% growth in 30d.',
    telemetry: [10,12,14,13,18,20,24,26,30,34,38,40,44,50,54,60,66,70,76,80],
    stats: [['FOLLOWERS', '16K'], ['30D', '+5.5K']], foot: ['FOCUSED SOCIAL', 'OPENED SOCIAL'] },
  { id: 'M-02', status: 'MARKET CLOSED', phase: 'PHASE 2', icon: 'markets',   title: 'MARKETS',
    summary: 'Portfolio +65.80% all time. AMD leading at +272.94%.',
    telemetry: [30,32,28,36,40,38,46,44,52,48,56,60,58,66,64,72,70,78,84,82],
    stats: [['VALUE', '$8.1K'], ['DAY', '+1.33%']], foot: ['FOCUSED MARKETS', 'OPENED MARKETS'] },
  { id: 'M-03', status: 'NOMINAL',       phase: 'PHASE 2', icon: 'projects',  title: 'PROJECTS',
    summary: 'AI Content Agent Dashboard — Instagram intelligence, 6 AI agents, and a Telegram bot.',
    telemetry: [40,42,38,44,50,46,52,48,56,54,60,58,64,62,66,70,68,72,76,74],
    stats: [['ACTIVE', '08'], ['ISSUES', '0']], foot: ['FOCUSED PROJECTS', 'OPENED PROJECTS'] },
  { id: 'M-04', status: 'PARTLY CLOUDY', phase: 'PHASE 2', icon: 'weather',   title: 'WEATHER',
    summary: 'Partly cloudy, feels like 29°, 71% humidity.',
    telemetry: [60,58,56,52,50,46,44,40,42,38,36,40,44,48,52,56,58,62,66,64],
    stats: [['TEMP', '27°'], ['WIND', '15KM/H']], foot: ['FOCUSED WEATHER', 'OPENED WEATHER'] },
  { id: 'M-07', status: 'SYNC',          phase: 'PHASE 3', icon: 'cognition', title: 'COGNITION',
    summary: 'Reasoning core — reserved for Phase 3 activation.',
    telemetry: [50,50,52,50,51,50,49,50,52,50,50,51,50,49,50,50,52,50,50,51],
    stats: [['STATUS', 'STANDBY'], ['TIER', '03']], foot: ['FOCUSED COGNITION', 'OPENED COGNITION'] },
  { id: 'M-08', status: 'ONLINE',        phase: 'PHASE 2', icon: 'intel',     title: 'INTEL',
    summary: 'F1 in Texas: the American race that fans love to attend.',
    telemetry: [20,22,60,30,24,26,70,34,28,30,80,38,30,32,66,36,30,34,72,40],
    stats: [['STORIES', '24'], ['FEEDS', '4']], foot: ['FOCUSED INTEL', 'OPENED INTEL'] },
  { id: 'M-05', status: 'ONLINE',        phase: 'PHASE 1', icon: 'audio',     title: 'AUDIO',
    summary: 'Spotify linked. Lo-fi focus set queued for the evening.',
    telemetry: [30,60,40,70,36,64,44,76,40,68,34,62,46,74,38,66,42,70,36,60],
    stats: [['QUEUE', '12'], ['LEVEL', '-6dB']], foot: ['FOCUSED AUDIO', 'OPENED AUDIO'] },
];

// 折線圖：把數列畫成 SVG，含填滿區域與線。
export function sparkline(values, w = 240, h = 48) {
  const min = Math.min(...values), max = Math.max(...values);
  const span = Math.max(1, max - min);
  const pts = values.map((v, i) => [
    (i / (values.length - 1)) * w,
    h - 4 - ((v - min) / span) * (h - 8),
  ]);
  const line = pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
  const area = `M0,${h} L${line.replace(/ /g, ' L')} L${w},${h} Z`;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <path class="area" d="${area}"/>
    <polyline class="line" points="${line}"/>
    <circle class="dot" cx="${pts.at(-1)[0].toFixed(1)}" cy="${pts.at(-1)[1].toFixed(1)}" r="2.2"/>
  </svg>`;
}

export function cardHTML(c) {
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
