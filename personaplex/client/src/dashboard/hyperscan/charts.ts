/* Small charts and tables for the detail pages, as text: the same input always gives the same
   markup, and nothing here touches the page. Every label and value is escaped. Colours and class
   names are not: they must come from the code, never from a file. */

export const esc = (text: unknown) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)} %`;
export const fixed = (x: number, digits = 2) => x.toFixed(digits);
export const signed = (x: number, digits = 2) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(digits)}`;
/** 4465 → "4 465" */
export const count = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, " ");
/** Small numbers keep their meaning: 0.0000405 → "4.05e-5" */
export const tiny = (x: number) => (x !== 0 && Math.abs(x) < 0.001 ? x.toExponential(2) : x.toFixed(4));
const n1 = (x: number) => x.toFixed(1);

export type Cell = string | { text: string; shade?: number; cls?: string };

/** A table. Numbers are passed as text, already formatted; `shade` (0…1) tints a cell. */
export function table(head: string[], rows: Cell[][], cls = ""): string {
  const td = (cell: Cell, i: number) => {
    const c = typeof cell === "string" ? { text: cell } : cell;
    const style = c.shade === undefined ? "" : ` style="--shade:${Math.min(1, Math.max(0, c.shade)).toFixed(3)}"`;
    const classes = [i ? "num" : "", c.cls ?? "", c.shade === undefined ? "" : "shaded"].filter(Boolean).join(" ");
    return `<td${classes ? ` class="${classes}"` : ""}${style}>${esc(c.text)}</td>`;
  };
  return `<table class="d-table ${cls}"><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ""}>${esc(h)}</th>`).join("")}</tr></thead>`
    + `<tbody>${rows.map((row) => `<tr>${row.map(td).join("")}</tr>`).join("")}</tbody></table>`;
}

export type Bar = { label: string; value: number; text: string; color?: string };

/** Horizontal bars against `max` (the largest value when it is left out). */
export function bars(items: Bar[], max?: number): string {
  const top = max ?? Math.max(...items.map((item) => item.value), 0);
  return `<div class="d-bars">${items.map((item) => {
    const p = top > 0 ? Math.min(100, Math.max(0, (item.value / top) * 100)) : 0;
    return `<span>${esc(item.label)}</span><i style="--p:${p.toFixed(1)}%${item.color ? `;--c:${item.color}` : ""}"></i><b>${esc(item.text)}</b>`;
  }).join("")}</div>`;
}

/** Big numbers with a label under each. */
export function figures(items: { label: string; text: string; cls?: string }[]): string {
  return `<div class="d-figs">${items.map((item) => `<div><b${item.cls ? ` class="${item.cls}"` : ""}>${esc(item.text)}</b><span>${esc(item.label)}</span></div>`).join("")}</div>`;
}

export function confusion(matrix: number[][], classes: string[]): string {
  const top = Math.max(...matrix.flat(), 1);
  return table(["TRUE ↓ · PREDICTED →", ...classes.map((c) => c.toUpperCase())],
    matrix.map((row, i) => [classes[i].toUpperCase(), ...row.map((value, j) => ({ text: count(value), shade: value / top, cls: i === j ? "diag" : "" }))]), "confusion");
}

/* ---------- SVG ---------- */

const W = 520, H = 220, L = 44, R = 10, T = 10, B = 26;
type Scale = (v: number) => number;
const scale = (lo: number, hi: number, from: number, to: number): Scale => (v) => from + ((v - lo) / (hi - lo || 1)) * (to - from);
const frame = (xLabel: string, yLabel: string, ticks: { x: [number, string][]; y: [number, string][] }, body: string, attrs = "") =>
  `<svg class="d-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet"${attrs}>`
  + `<line class="ax" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/><line class="ax" x1="${L}" y1="${T}" x2="${L}" y2="${H - B}"/>`
  // a label at either end of the axis is kept inside the chart
  + ticks.x.map(([x, text]) => `<text x="${n1(x)}" y="${H - B + 12}" text-anchor="${x <= L + 1 ? "start" : x >= W - R - 1 ? "end" : "middle"}">${esc(text)}</text>`).join("")
  + ticks.y.map(([y, text]) => `<text x="${L - 5}" y="${n1(y + 3)}" text-anchor="end">${esc(text)}</text>`).join("")
  + `<text class="lbl" x="${W - R}" y="${H - 3}" text-anchor="end">${esc(xLabel)}</text><text class="lbl" x="${L + 4}" y="${T + 8}">${esc(yLabel)}</text>`
  + body + "</svg>";

export type Series = { name: string; color: string; x: number[]; y: number[]; dashed?: boolean };

/** Lines over a shared x axis. `range` fixes the axes; otherwise they fit the data. */
export function lines(series: Series[], xLabel: string, yLabel: string, range?: { x?: [number, number]; y?: [number, number] }, format: (v: number) => string = (v) => fixed(v)): string {
  const xs = series.flatMap((s) => s.x), ys = series.flatMap((s) => s.y);
  const [x0, x1] = range?.x ?? [Math.min(...xs), Math.max(...xs)], [y0, y1] = range?.y ?? [Math.min(...ys), Math.max(...ys)];
  const sx = scale(x0, x1, L, W - R), sy = scale(y0, y1, H - B, T);
  const body = series.map((s) => `<polyline class="ln${s.dashed ? " dash" : ""}" style="stroke:${s.color}" points="${s.x.map((x, i) => `${n1(sx(x))},${n1(sy(s.y[i]))}`).join(" ")}"/>`).join("");
  return frame(xLabel, yLabel, { x: [[sx(x0), format(x0)], [sx(x1), format(x1)]], y: [[sy(y0), format(y0)], [sy(y1), format(y1)]] }, body) + legend(series);
}

export const legend = (items: { name: string; color: string }[]) =>
  `<div class="d-legend">${items.map((item) => `<span><i style="background:${item.color}"></i>${esc(item.name)}</span>`).join("")}</div>`;

/** Bars side by side for each bin; `labels` name the bins. */
export function grouped(labels: string[], series: { name: string; color: string; values: number[] }[], yLabel: string): string {
  const top = Math.max(...series.flatMap((s) => s.values), 1);
  const sy = scale(0, top, H - B, T), slot = (W - L - R) / labels.length, bw = (slot * 0.8) / series.length;
  const body = series.map((s, k) => s.values.map((v, i) => {
    const x = L + slot * i + slot * 0.1 + bw * k;
    return `<rect x="${n1(x)}" y="${n1(sy(v))}" width="${n1(bw)}" height="${n1(H - B - sy(v))}" style="fill:${s.color}"><title>${esc(`${s.name} · ${labels[i]} · ${count(v)}`)}</title></rect>`;
  }).join("")).join("");
  const ticks = labels.map((label, i): [number, string] => [L + slot * (i + 0.5), label]);
  return frame("", yLabel, { x: ticks, y: [[sy(0), "0"], [sy(top), count(top)]] }, body) + legend(series);
}

/** Dots; `group[i]` picks the colour. Points are drawn in the order given. */
export function scatter(x: number[], y: number[], group: number[], colors: string[], xLabel: string, yLabel: string, range?: { x?: [number, number]; y?: [number, number] }): string {
  const [x0, x1] = range?.x ?? [Math.min(...x), Math.max(...x)], [y0, y1] = range?.y ?? [Math.min(...y), Math.max(...y)];
  const sx = scale(x0, x1, L, W - R), sy = scale(y0, y1, H - B, T);
  const dots = x.map((v, i) => `<circle cx="${n1(sx(v))}" cy="${n1(sy(y[i]))}" r="1.6" style="fill:${colors[group[i]]}"/>`).join("");
  return frame(xLabel, yLabel, { x: [[sx(x0), fixed(x0)], [sx(x1), fixed(x1)]], y: [[sy(y0), fixed(y0)], [sy(y1), fixed(y1)]] }, `<g class="dots">${dots}</g>`);
}

/** A square matrix as coloured cells, from its smallest value (dark) to its largest. */
export function heat(matrix: number[][], rowNames: string[], colNames: string[]): string {
  const flat = matrix.flat(), lo = Math.min(...flat), hi = Math.max(...flat);
  const size = 300, left = 34, top = 30, cw = (size - left) / colNames.length, ch = (size - top) / rowNames.length;
  const cells = matrix.map((row, r) => row.map((v, c) => {
    const k = hi > lo ? (v - lo) / (hi - lo) : 0.5;
    return `<rect x="${n1(left + cw * c)}" y="${n1(top + ch * r)}" width="${n1(cw + 0.3)}" height="${n1(ch + 0.3)}" style="fill:hsl(${(265 - k * 290 + 360) % 360} 85% ${(12 + k * 52).toFixed(0)}%)">`
      + `<title>${esc(`A ${rowNames[r]} · B ${colNames[c]} · ${v.toFixed(6)}`)}</title></rect>`;
  }).join("")).join("");
  const every = Math.ceil(rowNames.length / 16);
  const labels = rowNames.map((name, r) => (r % every ? "" : `<text x="${left - 3}" y="${n1(top + ch * (r + 0.5) + 2.5)}" text-anchor="end">${esc(name)}</text>`)).join("")
    + colNames.map((name, c) => (c % every ? "" : `<text x="${n1(left + cw * (c + 0.5))}" y="${top - 4}" text-anchor="middle">${esc(name)}</text>`)).join("");
  return `<svg class="d-heat" viewBox="0 0 ${size} ${size}" data-min="${lo.toFixed(6)}" data-max="${hi.toFixed(6)}">${labels}${cells}</svg>`;
}
