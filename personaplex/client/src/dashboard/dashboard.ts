/* Assistant mode: the Closed-Loop Discovery dashboard (port of Closed_Loop_Discovery/app.js)
   as a controllable widget: pause / resume / next / prev stage, header from the opened card. */
import { createStage, type Stage } from "./scene";

const LOOP = 30;
const TOP_INSET = 56;   // px reserved above the stage for the shell's top bar
const pad3 = (n: number) => String(Math.round(n) % 1000).padStart(3, "0");

const STAGES = [
  { name: "READ", desc: "papers in", t: 0, base: 62 },
  { name: "ASK", desc: "hypotheses", t: 4, base: 234 },
  { name: "DESIGN", desc: "assays planned", t: 7, base: 405 },
  { name: "ASSAY", desc: "wells running", t: 10, base: 577 },
  { name: "JUDGE", desc: "results scored", t: 13, base: 749 },
  { name: "REFINE", desc: "models updated", t: 16, base: 921 },
];
type Card = { title: string; rows: [string, string][]; verdict: string } | null;
const CARD = (title: string, rows: [string, string][], verdict: string): Card => ({ title, rows, verdict });
const TIMELINE: { t: number; scene: number; zoom: string; card: Card; focus: number[] }[] = [
  { t: 0, scene: 0, zoom: "0.91×", card: null, focus: [360, 300, 320, 300] },
  { t: 3.5, scene: 1, zoom: "1.43×", card: null, focus: [420, 330, 300, 260] },
  { t: 7, scene: 2, zoom: "1.86×", focus: [430, 300, 340, 300], card: CARD("HYPOTHESIS 041", [["GENE", "TPI1"], ["PATHWAY", "GLYCOLYSIS"], ["PRIOR", "0.42"], ["SOURCE", "LITERATURE 4 / 4"], ["REPLICATES", "3 / 3"]], "PROPOSED BY THE LOOP") },
  { t: 9.6, scene: 3, zoom: "2.19×", focus: [400, 280, 380, 340], card: CARD("MOST PRIORS HOLD", [["PRIORS", "1 826 / 1 842"], ["LOOPS", "2"], ["GENES", "7"], ["FLUX", "IMMOBILIZED"], ["CONFIDENCE", "0.91"]], "KEEP · RE-ASSAY 16") },
  { t: 11.6, scene: 4, zoom: "2.59×", card: null, focus: [340, 320, 420, 300] },
  { t: 13.6, scene: 5, zoom: "2.93×", focus: [380, 330, 360, 280], card: CARD("ONE GENE DELETION", [["DELETION", "SINGLE GENE"], ["HUMAN INPUT", "NONE"], ["HYPOTHESES", "6 / 6"], ["REPLICATES", "7 / 7"]], "LAB REVIEW: VERIFIED") },
  { t: 16.6, scene: 6, zoom: "3.23×", focus: [300, 290, 360, 320], card: CARD("ASSAY PLATE 07", [["WELLS", "384"], ["STRAINS", "96"], ["MEDIUM", "YPD 30 °C"], ["READ EVERY", "12 MIN"]], "PLATE RUNNING") },
  { t: 19.6, scene: 7, zoom: "2.75×", focus: [460, 260, 300, 320], card: CARD("PRIOR REJECTED", [["PRIOR", "LITERATURE"], ["ASSAY", "3 / 3"], ["GROWTH DELTA", "−0.02 OD"], ["REPLICATES", "6 / 6"]], "NO EFFECT, DISCARDED") },
  { t: 22.6, scene: 8, zoom: "2.46×", focus: [420, 300, 340, 300], card: CARD("REPLICATE SET", [["STRAIN", "ZWF1Δ"], ["PATHWAY", "PENTOSE PHOSPHATE"], ["SPREAD", "±0.013 OD"], ["REPLICATES", "8 / 8"]], "REPRODUCIBLE") },
  { t: 25.6, scene: 9, zoom: "2.83×", focus: [380, 280, 360, 340], card: CARD("LOOP CLOSED", [["CYCLES", "3"], ["HYPOTHESES KEPT", "7"], ["MODEL DELTA", "+0.18"], ["HUMAN INPUT", "NONE"]], "REFINED AND RE-ASKED") },
  { t: 28.6, scene: 10, zoom: "0.91×", card: null, focus: [360, 300, 320, 300] },
];

export const TEMPLATE = `
<div class="dstage">
  <header class="panel hdr">
    <div class="hdr-title">
      <div class="eyebrow" data-h="eyebrow">PLATE I</div>
      <h1 data-h="title">CLOSED-LOOP DISCOVERY</h1>
      <div class="sub" data-h="sub">EVE <span>vs</span> SACCHAROMYCES CEREVISIAE</div>
    </div>
    <nav class="tabs" data-el="tabs"></nav>
    <div class="hdr-clock">
      <div class="tplus"><span class="k">T+</span><span data-el="timer">00.00</span></div>
      <div class="pass">LOOP PASS <span data-el="pass">00%</span></div>
    </div>
    <div class="hdr-meta">
      <span>RUN <b data-h="run">2026-041</b></span>
      <span>SYSTEM <b data-h="system">EVE-LLM</b></span>
      <span>CYCLES <b>950</b></span>
      <span>CLUSTERS <b>1 408</b></span>
      <span>PASS <b data-el="passno">09</b></span>
      <svg class="dspark" data-el="spark" viewBox="0 0 120 18" preserveAspectRatio="none"><polyline/></svg>
    </div>
  </header>
  <section class="cards" data-el="cards"></section>
  <section class="panel view">
    <canvas class="dgl" data-el="gl"></canvas>
    <div class="view-ui">
      <div class="v-title"><div class="t" data-h="viewTitle">THE YEAST GENOME · LIVE</div><div class="s">ZOOM <span data-el="zoom">1.86×</span> · CHROMOSOME IV</div></div>
      <div class="v-rot"><div class="t"><i class="dot"></i><span data-el="rot">ROTATING</span></div><div class="s">READINGS DISPLAY-ONLY</div></div>
      <div class="v-left">
        <div class="lbl">LOOP PASS</div>
        <ul class="tracks" data-el="tracks"></ul>
        <div class="lbl fq">FOCUS QUEUE</div>
        <ol class="queue" data-el="queue"></ol>
        <div class="tiny">gemmae 0.6</div>
      </div>
      <div class="v-right">
        <svg class="dial" viewBox="0 0 60 60"><circle cx="30" cy="30" r="26"/><circle cx="30" cy="30" r="2" class="c"/><line data-el="needle" x1="30" y1="30" x2="30" y2="8"/></svg>
        <div class="tiny r">1026 · XI</div><div class="tiny r sp">ΔG −9.4</div><div class="tiny r">plexus</div><div class="tiny r sp">H(X) 1.73</div><div class="tiny r">CHR IV</div>
      </div>
      <div class="focus" data-el="focus"><i></i><i></i><i></i><i></i><span class="tag" data-el="focusTag">SP-041</span><span class="um">4.1 µm</span></div>
      <div class="focus small"><i></i><i></i><i></i><i></i><span class="tag">RS-14</span></div>
      <div class="callout" data-el="callout">
        <div class="c-title" data-el="cTitle"></div>
        <div class="c-rows" data-el="cRows"></div>
        <div class="c-verdict"><span>VERDICT</span><b data-el="cVerdict"></b></div>
      </div>
      <div class="lens" data-el="lens"><div class="t">LENS <span data-el="lensZoom">2.35×</span></div><div class="bar"><i></i>145 nm</div><div class="cross"></div></div>
    </div>
  </section>
  <section class="panels">
    <div class="panel p">
      <div class="p-h"><span class="n">I</span><span class="t">GROWTH CURVES</span></div>
      <div class="p-s">OD 600 nm across the plate</div>
      <svg class="dgrowth" data-el="growth" viewBox="0 0 340 170"></svg>
      <div class="p-f"><span class="k">WELLS READ</span><b data-el="wells">000 / 384</b><span class="k r">12 MIN INTERVAL</span></div>
    </div>
    <div class="panel p">
      <div class="p-h"><span class="n">II</span><span class="t">METABOLIC MAP</span></div>
      <div class="p-s">reactions the loop can reach</div>
      <div class="map-row">
        <svg class="dnet" data-el="net" viewBox="0 0 160 120"></svg>
        <div class="kv"><div><span>NODES</span><b class="pk">23</b></div><div><span>REACTIONS</span><b class="pk">37</b></div><div><span>HUB DEGREE</span><b class="pk">5</b></div><div><span>ISOLATED</span><b>0</b></div></div>
      </div>
      <div class="flag">GENES FLAGGED <span data-el="flagged">06 / 07</span></div>
      <div class="rank-h">RANKED BY EFFECT SIZE</div>
      <ol class="rank" data-el="rank"></ol>
    </div>
    <div class="panel p">
      <div class="p-h"><span class="n">III</span><span class="t">ASSAY WATCH</span><span class="rec"><i></i>REC</span></div>
      <div class="p-s">the culture under the objective</div>
      <div class="assay-row">
        <div class="scope"><canvas class="dscope" data-el="scope" width="170" height="170"></canvas><div class="bar"><i></i>10 µm</div></div>
        <div class="kv">
          <div><span>STRAIN</span><b>TPI1Δ</b></div><div><span>BUDDING</span><b data-el="bud">42 %</b></div><div><span>MEDIUM</span><b>YPD 30 °C</b></div>
          <div><span>REPLICATES</span><b>6 / 6</b></div><div><span>STATUS</span><b class="pk">VERIFIED</b></div>
          <div class="divh">DIVISION EVENTS</div><div class="bars" data-el="bars"></div>
          <div class="divf"><span>LAST 14 MIN</span><span data-el="divrate">40 / MIN</span></div>
        </div>
      </div>
      <div class="p-f"><span class="k">CLOSED-LOOP LAB · NO HUMAN IN THE LOOP</span></div>
    </div>
  </section>
  <footer>
    <div class="ticker"><div class="track" data-el="ticker"></div></div>
    <div class="slogan">NO HUMAN WROTE THE HYPOTHESIS, AND NO HUMAN RAN THE ASSAY</div>
    <div class="credits"><span>CHALMERS · J. R. SOC. INTERFACE 2026</span><span>THE LOOP PROPOSES · THE LOOP CONFIRMS</span></div>
  </footer>
</div>`;

export type DashHeader = { eyebrow?: string; title?: string; sub?: string; run?: string; system?: string; viewTitle?: string };
export type Dashboard = {
  setActive(on: boolean): void;
  pause(): void; resume(): void; togglePause(): boolean; readonly paused: boolean;
  next(): void; prev(): void;
  setHeader(h: DashHeader): void;
  dispose(): void;
};

export function createDashboard(root: HTMLElement): Dashboard {
  root.innerHTML = TEMPLATE;
  const $ = <T extends Element = HTMLElement>(name: string) => root.querySelector(`[data-el="${name}"]`) as T;
  const stage = root.querySelector(".dstage") as HTMLElement;
  const view = root.querySelector(".view") as HTMLElement;

  $("tabs").innerHTML = STAGES.map((s, i) => `<div class="tab"><span class="name">${s.name}</span><span class="num">0${i + 1}</span></div>`).join("");
  $("cards").innerHTML = STAGES.map((s) => `<div class="card"><div class="k">${s.name}</div><div class="d">${s.desc}</div><div class="v">${pad3(s.base)}</div><i></i></div>`).join("");
  const TRACKS = ["gemmae minores", "catena nucleotidum", "membrana lipidum", "nodus ribosomalis", "vacuolum cellulae", "helix duplex", "ρ ∝ e−E/kT", "0.025 Å", "paries cellulae", "filum proteinum", "mitochondrion", "H(X) 1.73"];
  $("tracks").innerHTML = TRACKS.map((n, i) => `<li style="--w:${16 + ((i * 37) % 30)}px"><i></i><span>${n}</span></li>`).join("");
  $("queue").innerHTML = Array.from({ length: 8 }, (_, i) => `<li>0${i + 1}</li>`).join("");
  const RANK: [string, string, number][] = [["TPI1", "GLYCOLYSIS", 1], ["ZWF1", "PENTOSE-P", .78], ["SNF1", "GLUC. REPR.", .62], ["ALD6", "NADPH", .48], ["TPS1", "TREHALOSE", .4], ["GND1", "PENTOSE-P", .31], ["YPR1", "GLYCEROL", .2]];
  $("rank").innerHTML = RANK.map((r, i) => `<li class="${i === 6 ? "off" : ""}"><span>0${i + 1}</span><span class="g">${r[0]}</span><span class="pw">${r[1]}</span><i style="--w:${r[2] * 44}px"></i></li>`).join("");
  $("bars").innerHTML = Array.from({ length: 16 }, () => '<i style="--h:40%"></i>').join("");
  const TICK = ["RANKING BY EFFECT SIZE", "LOW-CONFIDENCE QUEUE → RE-ASSAY", "EVERY ASSAY RAN IN THE LOOP", "SYSTEM EVE-LLM · CHALMERS", "LOOP CYCLE RUNNING", "YOR060C LOCKED", "PRIOR MATCHED IN LITERATURE", "STRAIN LIBRARY 04 LOADED"];
  const tick = TICK.map((s, i) => `<span class="${i % 3 === 2 ? "pk" : ""}">${s}</span>`).join("");
  $("ticker").innerHTML = tick + tick;

  // growth curves
  const growth = $<SVGSVGElement>("growth");
  const CURVES: [string, number, number][] = [["#ff3f86", 0.5, 9], ["#ff7ab0", 0.56, 7.5], ["#5d9dff", 0.6, 6.5], ["#56d9ff", 0.68, 5.5], ["#6a5e8f", 0.75, 4.5], ["#4d4372", 0.86, 4]];
  const W = 340, H = 170, PL = 24, PB = 16;
  const gx = (u: number) => PL + u * (W - PL - 6), gy = (v: number) => H - PB - v * (H - PB - 12);
  let svg = `<line class="ax" x1="${PL}" y1="${gy(0)}" x2="${W}" y2="${gy(0)}"/><line class="ax" x1="${PL}" y1="${gy(0)}" x2="${PL}" y2="${gy(1)}"/>`;
  [0, .5, 1].forEach((v) => { svg += `<line class="ax" x1="${PL}" y1="${gy(v)}" x2="${W}" y2="${gy(v)}" opacity=".5"/><text x="2" y="${gy(v) + 2}">${v.toFixed(1)}</text>`; });
  CURVES.forEach(([c, x0, k], i) => {
    const d = Array.from({ length: 60 }, (_, j) => { const u = j / 59; const v = 1 / (1 + Math.exp(-k * 1.6 * (u - x0))) * (1 - i * 0.07); return `${j ? "L" : "M"}${gx(u).toFixed(1)},${gy(v).toFixed(1)}`; }).join("");
    svg += `<path class="cv" stroke="${c}" d="${d}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/><circle r="2.2" fill="${c}"/>`;
  });
  svg += `<line class="cur" x1="0" y1="${gy(0)}" x2="0" y2="${gy(1)}"/>`;
  growth.innerHTML = svg;
  const paths = [...growth.querySelectorAll<SVGPathElement>(".cv")], dots = [...growth.querySelectorAll("circle")], cursor = growth.querySelector(".cur")!;

  // metabolic network
  const net = $<SVGSVGElement>("net");
  let s = 11;
  const r = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  const nodes = Array.from({ length: 23 }, () => ({ x: 10 + r() * 140, y: 10 + r() * 100 }));
  const edges: [number, number][] = [];
  nodes.forEach((n, i) => {
    const near = nodes.map((m, j) => [Math.hypot(n.x - m.x, n.y - m.y), j] as [number, number]).filter(([, j]) => j !== i).sort((a, b) => a[0] - b[0]);
    near.slice(0, 2).forEach(([, j]) => { if (!edges.some((e) => e[0] === j && e[1] === i)) edges.push([i, j]); });
  });
  const HOT = [3, 7, 12], BLUE = [1, 5, 9, 15, 18, 21];
  net.innerHTML = edges.map(([a, b]) => `<line class="${HOT.includes(a) && HOT.includes(b) ? "p" : ""}"/>`).join("")
    + nodes.map((_, i) => `<circle r="${HOT.includes(i) ? 2.4 : 1.6}" class="${HOT.includes(i) ? "p" : BLUE.includes(i) ? "b" : ""}"/>`).join("");
  const nLines = [...net.querySelectorAll("line")], nDots = [...net.querySelectorAll("circle")];

  // assay microscope
  const scope = $<HTMLCanvasElement>("scope"), ctx = scope.getContext("2d")!;
  const cells = Array.from({ length: 22 }, (_, i) => ({ x: 12 + r() * 146, y: 12 + r() * 146, rad: 6 + r() * 8, c: ["#ff3f86", "#5d9dff", "#b86dff", "#56d9ff"][i % 4], ph: r() * 6.28, bud: r() > .5 }));
  function drawScope(t: number) {
    ctx.fillStyle = "#0b0620"; ctx.fillRect(0, 0, 170, 170); ctx.lineWidth = 1.2;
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
  const bars = [...$("bars").children] as HTMLElement[];

  // stage scaling + WebGL
  const gl = $<HTMLCanvasElement>("gl"), lensEl = $("lens");
  let three: Stage | null = null;
  try { three = createStage(gl); } catch (err) { console.error("dashboard WebGL failed", err); }
  let scale = 1;
  function fit() {
    scale = Math.min(innerWidth / 1206, (innerHeight - TOP_INSET) / 1500);  // leave room for the NEXUS bar
    stage.style.setProperty("--s", String(scale));
    const dpr = Math.min(devicePixelRatio || 1, 2);
    three?.resize(view.clientWidth * scale * dpr, view.clientHeight * scale * dpr);
  }
  function lensRect() {
    const k = gl.width / view.clientWidth;
    const x = lensEl.offsetLeft + 1, y = view.clientHeight - lensEl.offsetTop - lensEl.offsetHeight + 1;
    return [x * k, y * k, (lensEl.offsetWidth - 2) * k, (lensEl.offsetHeight - 2) * k];
  }

  // per-frame update
  const tabs = [...root.querySelectorAll(".tab")], cards = [...root.querySelectorAll(".cards .card")] as HTMLElement[];
  const cardVals = cards.map((c) => c.querySelector(".v")!);
  const callout = $("callout"), focus = $("focus"), queue = [...$("queue").children], tracks = [...$("tracks").children];
  const sparkPts = Array.from({ length: 40 }, () => 9);
  const el = {
    timer: $("timer"), pass: $("pass"), passno: $("passno"), zoom: $("zoom"), focusTag: $("focusTag"), cTitle: $("cTitle"), cRows: $("cRows"), cVerdict: $("cVerdict"),
    spark: $<SVGSVGElement>("spark").querySelector("polyline")!, bud: $("bud"), divrate: $("divrate"), flagged: $("flagged"), needle: $<SVGElement>("needle"), lensZoom: $("lensZoom"), wells: $("wells"), rot: $("rot"),
  };
  let curStep = -1, curStage = -1, lastTick = 0, lastBar = 0, drift = STAGES.map((s) => s.base);
  let t0 = performance.now();
  let paused = false, pausedAt = 0, active = false, raf = 0, calloutTimer: number | null = null;

  function frame(now: number) {
    if (!active) return;
    raf = requestAnimationFrame(frame);
    if (paused) now = pausedAt;
    const T = (now - t0) / 1000, t = T % LOOP;

    let si = 0; STAGES.forEach((s, i) => { if (t >= s.t) si = i; });
    if (si !== curStage) {
      curStage = si;
      tabs.forEach((e, i) => { e.classList.toggle("on", i === si); e.classList.toggle("done", i < si); });
      cards.forEach((e, i) => e.classList.toggle("on", i === si));
    }
    let st = 0; TIMELINE.forEach((e, i) => { if (t >= e.t) st = i; });
    if (st !== curStep) {
      curStep = st; const e = TIMELINE[st];
      three?.setScene(e.scene, T);
      el.zoom.textContent = e.zoom;
      el.focusTag.textContent = `SP-0${41 + st}`;
      const [x, y, w, h] = e.focus; Object.assign(focus.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
      callout.classList.remove("show");
      if (calloutTimer) clearTimeout(calloutTimer);
      if (e.card) {
        const card = e.card;
        calloutTimer = window.setTimeout(() => {
          el.cTitle.textContent = card.title;
          el.cRows.innerHTML = card.rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
          el.cVerdict.textContent = card.verdict;
          callout.classList.add("show");
        }, 350);
      }
      queue.forEach((q, i) => q.classList.toggle("on", i === st % 8));
      tracks.forEach((e2, i) => e2.classList.toggle("hi", (i + st) % 4 === 0));
    }

    el.timer.textContent = t.toFixed(2).padStart(5, "0");
    const pass = ((t + 1) % 15) / 15;
    el.pass.textContent = Math.round(pass * 100) + "%";
    el.passno.textContent = String(9 + Math.floor(T / 15)).padStart(2, "0");
    cards.forEach((c, i) => (c.querySelector("i") as HTMLElement).style.setProperty("--p", (i < si ? 100 : i === si ? pass * 100 : 12) + "%"));
    if (!paused && now - lastTick > 110) {
      lastTick = now;
      drift = drift.map((v, i) => (v + 7 + Math.floor(Math.random() * 23) * (i + 1)) % 1000);
      cardVals.forEach((e, i) => (e.textContent = pad3(drift[i])));
      sparkPts.shift(); sparkPts.push(4 + Math.random() * 10);
      el.spark.setAttribute("points", sparkPts.map((y, i) => `${i * 3},${y}`).join(" "));
      el.bud.textContent = (40 + Math.floor(Math.random() * 5)) + " %";
    }
    if (!paused && now - lastBar > 1100) {
      lastBar = now;
      bars.forEach((b) => b.style.setProperty("--h", (20 + Math.random() * 80) + "%"));
      el.divrate.textContent = (36 + Math.floor(Math.random() * 10)) + " / MIN";
      el.flagged.textContent = `0${5 + Math.floor(Math.random() * 3)} / 07`;
    }
    el.needle.style.transform = `rotate(${t * 24}deg)`;
    el.lensZoom.textContent = (2.2 + Math.sin(t * .5) * .15).toFixed(2) + "×";

    const p = (t % 12) / 12;
    paths.forEach((pe, i) => { const q = Math.min(1, p * (1 + i * 0.05)); pe.style.strokeDashoffset = String(1 - q); const pt = pe.getPointAtLength(q * pe.getTotalLength()); dots[i].setAttribute("cx", String(pt.x)); dots[i].setAttribute("cy", String(pt.y)); });
    cursor.setAttribute("x1", String(gx(p))); cursor.setAttribute("x2", String(gx(p)));
    el.wells.textContent = `${Math.round(p * 384)} / 384`;

    nodes.forEach((n, i) => { const d = nDots[i]; d.setAttribute("cx", String(n.x + Math.sin(t * .8 + i) * 1.2)); d.setAttribute("cy", String(n.y + Math.cos(t * .7 + i * 1.3) * 1.2)); });
    edges.forEach(([a, b], i) => { const l = nLines[i]; l.setAttribute("x1", nDots[a].getAttribute("cx")!); l.setAttribute("y1", nDots[a].getAttribute("cy")!); l.setAttribute("x2", nDots[b].getAttribute("cx")!); l.setAttribute("y2", nDots[b].getAttribute("cy")!); });

    drawScope(T);
    three?.render(T, lensRect());
  }

  const jumpTo = (step: number) => {
    const n = TIMELINE.length;
    const target = TIMELINE[((step % n) + n) % n].t + 0.02;
    const now = paused ? pausedAt : performance.now();
    t0 = now - target * 1000;
  };
  const currentStep = () => { const t = ((paused ? pausedAt : performance.now()) - t0) / 1000 % LOOP; let st = 0; TIMELINE.forEach((e, i) => { if (t >= e.t) st = i; }); return st; };

  const onResize = () => fit();
  window.addEventListener("resize", onResize);
  fit();

  const api: Dashboard = {
    get paused() { return paused; },
    setActive(on) {
      if (on === active) return;
      active = on;
      root.classList.toggle("active", on);
      if (on) { fit(); t0 = performance.now(); curStep = -1; curStage = -1; paused = false; el.rot.textContent = "ROTATING"; raf = requestAnimationFrame(frame); }
      else cancelAnimationFrame(raf);
    },
    pause() { if (!paused) { paused = true; pausedAt = performance.now(); el.rot.textContent = "PAUSED"; } },
    resume() { if (paused) { t0 += performance.now() - pausedAt; paused = false; el.rot.textContent = "ROTATING"; } },
    togglePause() { if (paused) api.resume(); else api.pause(); return paused; },
    next() { jumpTo(currentStep() + 1); },
    prev() { jumpTo(currentStep() - 1); },
    setHeader(h) {
      for (const [k, v] of Object.entries(h)) {
        const target = root.querySelector(`[data-h="${k}"]`);
        if (target && v !== undefined) target.innerHTML = v;
      }
    },
    dispose() { api.setActive(false); window.removeEventListener("resize", onResize); three?.dispose(); root.innerHTML = ""; },
  };
  return api;
}
