// Dashboard driver: 30 s looping timeline → tabs, cards, callouts, charts, 3D scene.
import { createStage } from './scene.js';

const $ = (s) => document.querySelector(s);
const pad3 = (n) => String(Math.round(n) % 1000).padStart(3, '0');
const LOOP = 30;

/* ───────── timeline ───────── */
const STAGES = [
  { name: 'READ', desc: 'papers in', t: 0, base: 62 },
  { name: 'ASK', desc: 'hypotheses', t: 4, base: 234 },
  { name: 'DESIGN', desc: 'assays planned', t: 7, base: 405 },
  { name: 'ASSAY', desc: 'wells running', t: 10, base: 577 },
  { name: 'JUDGE', desc: 'results scored', t: 13, base: 749 },
  { name: 'REFINE', desc: 'models updated', t: 16, base: 921 },
];
const CARD = (title, rows, verdict) => ({ title, rows, verdict });
const TIMELINE = [
  { t: 0, scene: 0, zoom: '0.91×', card: null, focus: [360, 300, 320, 300] },
  { t: 3.5, scene: 1, zoom: '1.43×', card: null, focus: [420, 330, 300, 260] },
  { t: 7, scene: 2, zoom: '1.86×', focus: [430, 300, 340, 300], card: CARD('HYPOTHESIS 041', [['GENE', 'TPI1'], ['PATHWAY', 'GLYCOLYSIS'], ['PRIOR', '0.42'], ['SOURCE', 'LITERATURE 4 / 4'], ['REPLICATES', '3 / 3']], 'PROPOSED BY THE LOOP') },
  { t: 9.6, scene: 3, zoom: '2.19×', focus: [400, 280, 380, 340], card: CARD('MOST PRIORS HOLD', [['PRIORS', '1 826 / 1 842'], ['LOOPS', '2'], ['GENES', '7'], ['FLUX', 'IMMOBILIZED'], ['CONFIDENCE', '0.91']], 'KEEP · RE-ASSAY 16') },
  { t: 11.6, scene: 4, zoom: '2.59×', card: null, focus: [340, 320, 420, 300] },
  { t: 13.6, scene: 5, zoom: '2.93×', focus: [380, 330, 360, 280], card: CARD('ONE GENE DELETION', [['DELETION', 'SINGLE GENE'], ['HUMAN INPUT', 'NONE'], ['HYPOTHESES', '6 / 6'], ['REPLICATES', '7 / 7']], 'LAB REVIEW: VERIFIED') },
  { t: 16.6, scene: 6, zoom: '3.23×', focus: [300, 290, 360, 320], card: CARD('ASSAY PLATE 07', [['WELLS', '384'], ['STRAINS', '96'], ['MEDIUM', 'YPD 30 °C'], ['READ EVERY', '12 MIN']], 'PLATE RUNNING') },
  { t: 19.6, scene: 7, zoom: '2.75×', focus: [460, 260, 300, 320], card: CARD('PRIOR REJECTED', [['PRIOR', 'LITERATURE'], ['ASSAY', '3 / 3'], ['GROWTH DELTA', '−0.02 OD'], ['REPLICATES', '6 / 6']], 'NO EFFECT, DISCARDED') },
  { t: 22.6, scene: 8, zoom: '2.46×', focus: [420, 300, 340, 300], card: CARD('REPLICATE SET', [['STRAIN', 'ZWF1Δ'], ['PATHWAY', 'PENTOSE PHOSPHATE'], ['SPREAD', '±0.013 OD'], ['REPLICATES', '8 / 8']], 'REPRODUCIBLE') },
  { t: 25.6, scene: 9, zoom: '2.83×', focus: [380, 280, 360, 340], card: CARD('LOOP CLOSED', [['CYCLES', '3'], ['HYPOTHESES KEPT', '7'], ['MODEL DELTA', '+0.18'], ['HUMAN INPUT', 'NONE']], 'REFINED AND RE-ASKED') },
  { t: 28.6, scene: 10, zoom: '0.91×', card: null, focus: [360, 300, 320, 300] },
];

/* ───────── static DOM ───────── */
$('#tabs').innerHTML = STAGES.map((s, i) => `<div class="tab"><span class="name">${s.name}</span><span class="num">0${i + 1}</span></div>`).join('');
$('#cards').innerHTML = STAGES.map((s) => `<div class="card"><div class="k">${s.name}</div><div class="d">${s.desc}</div><div class="v">${pad3(s.base)}</div><i></i></div>`).join('');
const TRACKS = ['gemmae minores', 'catena nucleotidum', 'membrana lipidum', 'nodus ribosomalis', 'vacuolum cellulae', 'helix duplex', 'ρ ∝ e−E/kT', '0.025 Å', 'paries cellulae', 'filum proteinum', 'mitochondrion', 'H(X) 1.73'];
$('#tracks').innerHTML = TRACKS.map((n, i) => `<li style="--w:${16 + ((i * 37) % 30)}px"><i></i><span>${n}</span></li>`).join('');
$('#queue').innerHTML = Array.from({ length: 8 }, (_, i) => `<li>0${i + 1}</li>`).join('');
const RANK = [['TPI1', 'GLYCOLYSIS', 1], ['ZWF1', 'PENTOSE-P', .78], ['SNF1', 'GLUC. REPR.', .62], ['ALD6', 'NADPH', .48], ['TPS1', 'TREHALOSE', .4], ['GND1', 'PENTOSE-P', .31], ['YPR1', 'GLYCEROL', .2]];
$('#rank').innerHTML = RANK.map((r, i) => `<li class="${i === 6 ? 'off' : ''}"><span>0${i + 1}</span><span class="g">${r[0]}</span><span class="pw">${r[1]}</span><i style="--w:${r[2] * 44}px"></i></li>`).join('');
$('#bars').innerHTML = Array.from({ length: 16 }, () => '<i style="--h:40%"></i>').join('');
const TICK = ['RANKING BY EFFECT SIZE', 'LOW-CONFIDENCE QUEUE → RE-ASSAY', 'EVERY ASSAY RAN IN THE LOOP', 'SYSTEM EVE-LLM · CHALMERS', 'LOOP CYCLE RUNNING', 'YOR060C LOCKED', 'PRIOR MATCHED IN LITERATURE', 'STRAIN LIBRARY 04 LOADED'];
const tick = TICK.map((s, i) => `<span class="${i % 3 === 2 ? 'pk' : ''}">${s}</span>`).join('');
$('#ticker').innerHTML = tick + tick;

/* ───────── growth curves ───────── */
const growth = $('#growth');
const CURVES = [['#ff3f86', 0.5, 9], ['#ff7ab0', 0.56, 7.5], ['#5d9dff', 0.6, 6.5], ['#56d9ff', 0.68, 5.5], ['#6a5e8f', 0.75, 4.5], ['#4d4372', 0.86, 4]];
const W = 340, H = 170, PL = 24, PB = 16;
const gx = (u) => PL + u * (W - PL - 6), gy = (v) => H - PB - v * (H - PB - 12);
let svg = `<line class="ax" x1="${PL}" y1="${gy(0)}" x2="${W}" y2="${gy(0)}"/><line class="ax" x1="${PL}" y1="${gy(0)}" x2="${PL}" y2="${gy(1)}"/>`;
[0, .5, 1].forEach((v) => { svg += `<line class="ax" x1="${PL}" y1="${gy(v)}" x2="${W}" y2="${gy(v)}" opacity=".5"/><text x="2" y="${gy(v) + 2}">${v.toFixed(1)}</text>`; });
CURVES.forEach(([c, x0, k], i) => {
  const d = Array.from({ length: 60 }, (_, j) => { const u = j / 59; const v = 1 / (1 + Math.exp(-k * 1.6 * (u - x0))) * (1 - i * 0.07); return `${j ? 'L' : 'M'}${gx(u).toFixed(1)},${gy(v).toFixed(1)}`; }).join('');
  svg += `<path class="cv" stroke="${c}" d="${d}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/><circle r="2.2" fill="${c}"/>`;
});
svg += `<line class="cur" x1="0" y1="${gy(0)}" x2="0" y2="${gy(1)}"/>`;
growth.innerHTML = svg;
const paths = [...growth.querySelectorAll('.cv')], dots = [...growth.querySelectorAll('circle')], cursor = growth.querySelector('.cur');

/* ───────── metabolic network ───────── */
const net = $('#net');
let s = 11;
const r = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
const nodes = Array.from({ length: 23 }, () => ({ x: 10 + r() * 140, y: 10 + r() * 100 }));
const edges = [];
nodes.forEach((n, i) => {
  const near = nodes.map((m, j) => [Math.hypot(n.x - m.x, n.y - m.y), j]).filter(([d, j]) => j !== i).sort((a, b) => a[0] - b[0]);
  near.slice(0, 2).forEach(([, j]) => { if (!edges.some((e) => (e[0] === j && e[1] === i))) edges.push([i, j]); });
});
const HOT = [3, 7, 12], BLUE = [1, 5, 9, 15, 18, 21];
net.innerHTML = edges.map(([a, b]) => `<line class="${HOT.includes(a) && HOT.includes(b) ? 'p' : ''}"/>`).join('')
  + nodes.map((n, i) => `<circle r="${HOT.includes(i) ? 2.4 : 1.6}" class="${HOT.includes(i) ? 'p' : BLUE.includes(i) ? 'b' : ''}"/>`).join('');
const nLines = [...net.querySelectorAll('line')], nDots = [...net.querySelectorAll('circle')];

/* ───────── assay microscope ───────── */
const scope = $('#scope'), ctx = scope.getContext('2d');
const cells = Array.from({ length: 22 }, (_, i) => ({ x: 12 + r() * 146, y: 12 + r() * 146, rad: 6 + r() * 8, c: ['#ff3f86', '#5d9dff', '#b86dff', '#56d9ff'][i % 4], ph: r() * 6.28, bud: r() > .5 }));
function drawScope(t) {
  ctx.fillStyle = '#0b0620'; ctx.fillRect(0, 0, 170, 170);
  ctx.lineWidth = 1.2;
  cells.forEach((c) => {
    const x = c.x + Math.sin(t * .4 + c.ph) * 2, y = c.y + Math.cos(t * .3 + c.ph) * 2;
    ctx.strokeStyle = c.c; ctx.globalAlpha = .9;
    ctx.beginPath(); ctx.ellipse(x, y, c.rad, c.rad * .82, c.ph, 0, 6.29); ctx.stroke();
    ctx.globalAlpha = .18; ctx.fillStyle = c.c; ctx.fill();
    if (c.bud) { ctx.globalAlpha = .8; ctx.beginPath(); ctx.arc(x + c.rad * .9, y - c.rad * .5, c.rad * .45, 0, 6.29); ctx.stroke(); }
    ctx.globalAlpha = .6; ctx.beginPath(); ctx.arc(x - c.rad * .25, y + c.rad * .1, c.rad * .3, 0, 6.29); ctx.stroke();
  });
  ctx.globalAlpha = 1;
}
const bars = [...$('#bars').children];

/* ───────── stage scaling + WebGL ───────── */
const stage = $('#stage'), view = $('.view'), gl = $('#gl'), lensEl = $('.lens');
const three = createStage(gl);
let scale = 1;
function fit() {
  scale = Math.min(innerWidth / 1206, innerHeight / 1500);
  stage.style.setProperty('--s', scale);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  three.resize(view.clientWidth * scale * dpr, view.clientHeight * scale * dpr);
}
addEventListener('resize', fit); fit();
function lensRect() {                 // lens box in canvas pixels, origin bottom-left
  const k = gl.width / view.clientWidth;
  const x = lensEl.offsetLeft + 1, y = view.clientHeight - lensEl.offsetTop - lensEl.offsetHeight + 1;
  return [x * k, y * k, (lensEl.offsetWidth - 2) * k, (lensEl.offsetHeight - 2) * k];
}

/* ───────── per-frame update ───────── */
const tabs = [...document.querySelectorAll('.tab')], cards = [...document.querySelectorAll('.card')];
const cardVals = cards.map((c) => c.querySelector('.v'));
const callout = $('#callout'), focus = $('#focus'), queue = [...$('#queue').children], tracks = [...$('#tracks').children];
const sparkPts = Array.from({ length: 40 }, () => 9);
let curStep = -1, curStage = -1, lastTick = 0, lastBar = 0, drift = STAGES.map((s) => s.base);
const t0 = performance.now() - (parseFloat(new URLSearchParams(location.search).get("t")) || 0) * 1000;

function frame(now) {
  const T = (now - t0) / 1000, t = T % LOOP;

  // stage / tabs / cards
  let si = 0; STAGES.forEach((s, i) => { if (t >= s.t) si = i; });
  if (si !== curStage) {
    curStage = si;
    tabs.forEach((el, i) => { el.classList.toggle('on', i === si); el.classList.toggle('done', i < si); });
    cards.forEach((el, i) => el.classList.toggle('on', i === si));
  }
  // timeline step
  let st = 0; TIMELINE.forEach((e, i) => { if (t >= e.t) st = i; });
  if (st !== curStep) {
    curStep = st; const e = TIMELINE[st];
    three.setScene(e.scene, T);
    $('#zoom').textContent = e.zoom;
    $('#focusTag').textContent = `SP-0${41 + st}`;
    const [x, y, w, h] = e.focus; Object.assign(focus.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    callout.classList.remove('show');
    if (e.card) {
      setTimeout(() => {
        $('#cTitle').textContent = e.card.title;
        $('#cRows').innerHTML = e.card.rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
        $('#cVerdict').textContent = e.card.verdict;
        callout.classList.add('show');
      }, 350);
    }
    queue.forEach((q, i) => q.classList.toggle('on', i === st % 8));
    tracks.forEach((el, i) => el.classList.toggle('hi', (i + st) % 4 === 0));
  }

  // clock, pass, sparkline, counters
  $('#timer').textContent = t.toFixed(2).padStart(5, '0');
  const pass = ((t + 1) % 15) / 15;
  $('#pass').textContent = Math.round(pass * 100) + '%';
  $('#passno').textContent = String(9 + Math.floor(T / 15)).padStart(2, '0');
  cards.forEach((c, i) => c.querySelector('i').style.setProperty('--p', (i < si ? 100 : i === si ? pass * 100 : 12) + '%'));
  if (now - lastTick > 110) {
    lastTick = now;
    drift = drift.map((v, i) => (v + 7 + Math.floor(Math.random() * 23) * (i + 1)) % 1000);
    cardVals.forEach((el, i) => el.textContent = pad3(drift[i]));
    sparkPts.shift(); sparkPts.push(4 + Math.random() * 10);
    $('#spark polyline').setAttribute('points', sparkPts.map((y, i) => `${i * 3},${y}`).join(' '));
    $('#bud').textContent = (40 + Math.floor(Math.random() * 5)) + ' %';
  }
  if (now - lastBar > 1100) {
    lastBar = now;
    bars.forEach((b) => b.style.setProperty('--h', (20 + Math.random() * 80) + '%'));
    $('#divrate').textContent = (36 + Math.floor(Math.random() * 10)) + ' / MIN';
    $('#flagged').textContent = `0${5 + Math.floor(Math.random() * 3)} / 07`;
  }
  $('#needle').style.transform = `rotate(${t * 24}deg)`;
  $('#lensZoom').textContent = (2.2 + Math.sin(t * .5) * .15).toFixed(2) + '×';

  // growth reveal (12 s sweep)
  const p = (t % 12) / 12;
  paths.forEach((el, i) => { const q = Math.min(1, p * (1 + i * 0.05)); el.style.strokeDashoffset = 1 - q; const pt = el.getPointAtLength(q * el.getTotalLength()); dots[i].setAttribute('cx', pt.x); dots[i].setAttribute('cy', pt.y); });
  cursor.setAttribute('x1', gx(p)); cursor.setAttribute('x2', gx(p));
  $('#wells').textContent = `${Math.round(p * 384)} / 384`;

  // network jitter
  nodes.forEach((n, i) => { const d = nDots[i]; d.setAttribute('cx', n.x + Math.sin(t * .8 + i) * 1.2); d.setAttribute('cy', n.y + Math.cos(t * .7 + i * 1.3) * 1.2); });
  edges.forEach(([a, b], i) => { const l = nLines[i]; l.setAttribute('x1', nDots[a].getAttribute('cx')); l.setAttribute('y1', nDots[a].getAttribute('cy')); l.setAttribute('x2', nDots[b].getAttribute('cx')); l.setAttribute('y2', nDots[b].getAttribute('cy')); });

  drawScope(T);
  three.render(T, lensRect());
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
