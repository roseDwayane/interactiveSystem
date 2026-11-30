/* World cards: icons + HTML template (port of World_Cards/cards.js). The data is in cardCatalog.ts. */
import type { CardData } from "./cardCatalog";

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
