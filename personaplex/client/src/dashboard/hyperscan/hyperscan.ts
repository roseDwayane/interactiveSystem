/* Assistant mode · HYPERSCANNING: replays a 240-window dyadic session (EyeGaze-Multimodal
   fusion trace) through the uncertainty-aware fuzzy fusion, on a landscape 1920×1080 stage.
   Same control surface as the Closed-Loop dashboard: pause / resume / next / prev, where
   next and prev jump between events (fusion rescued a wrong modality, or the phase changed).
   Every cell opens a detail page (detailLayer.ts). While one is open, next and prev go to the
   neighbouring cell's page, and back closes it before it leaves Assistant. */
import { CLASS_COLORS, CLASS_SHORT, channelsOf, eegFrame, gazeFrame, gazeImage, loadHyperscan, type HyperscanData, type HsEvent } from "./data";
import { createHsStage, type HsStage, type Rect } from "./stage";
import type { Dashboard } from "../types";
import { createDetailLayer } from "./detailLayer";
import { isCellId } from "./cells";
import QUOTED from "./quoted.json";

const LOOP = 30;              // seconds per pass over all windows (240 windows → 8 per second)
const TOP_INSET = 56;         // px reserved above the stage for the shell's top bar
const STAGE_W = 1920, STAGE_H = 1080;
const CALLOUT_WINDOWS = 14;   // how long an event card stays up
const SPARK = 40;
const TRACKS = 8;              // the 3D view lists this many channels: all of them, or the strongest
const pad3 = (n: number) => String(Math.round(n)).padStart(3, "0");
const f2 = (x: number) => x.toFixed(2);
const pct = (x: number) => (x * 100).toFixed(1) + " %";
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const count = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, " ");   // 1276 → 1 276

const STEPS = [
  { name: "CALIBRATE", desc: "temperature τ" }, { name: "ENTROPY", desc: "shannon H" }, { name: "FUZZIFY", desc: "membership μ" },
  { name: "RULES", desc: "firing w₁–w₄" }, { name: "DEFUZZIFY", desc: "weight α" }, { name: "VERDICT", desc: "fused class" },
];
const RULES: [string, string][] = [["R1", "GAZE ✓ · EEG ✗"], ["R2", "GAZE ✗ · EEG ✓"], ["R3", "BOTH ✓"], ["R4", "BOTH ✗"]];
/* colour stops for the heat maps: player A pink, player B violet */
const CMAP_A: [number, number, number][] = [[10, 5, 30], [200, 40, 120], [255, 232, 246]];
const CMAP_B: [number, number, number][] = [[10, 5, 30], [110, 60, 230], [238, 228, 255]];

export const TEMPLATE = `
<div class="hs">
  <div class="loading" data-el="loading">LOADING <b>HYPERSCAN TRACE</b></div>
  <header class="panel hdr">
    <div class="hdr-title">
      <div class="eyebrow" data-h="eyebrow">PLATE · HYPERSCANNING</div>
      <h1 data-h="title">HYPERSCANNING</h1>
      <div class="sub" data-h="sub">GAZE <span>vs</span> EEG · FUZZY FUSION</div>
    </div>
    <div class="phase-band"><div class="band" data-el="band"></div><div class="band-labels" data-el="bandLabels"></div><i class="band-head" data-el="bandHead"></i></div>
    <div class="hdr-clock">
      <div class="tplus"><span class="k">WINDOW</span><span data-el="win">000</span><span class="of" data-el="of">/ 000</span></div>
      <div class="pass">PHASE <span data-el="phaseName">—</span> · <span data-el="pass">00%</span></div>
    </div>
    <div class="hdr-meta">
      <span>SESSION <b data-h="run">SYNTH-01</b></span>
      <span>SYSTEM <b data-h="system">FUZZY-GATE</b></span>
      <span>GAZE ACC <b data-el="accImg">—</b></span>
      <span>EEG ACC <b class="cy" data-el="accEeg">—</b></span>
      <span>FUSED <b class="pk" data-el="accFused">—</b></span>
      <span>SOURCE <b data-el="source">—</b></span>
      <svg class="dspark" data-el="spark" viewBox="0 0 120 18" preserveAspectRatio="none"><polyline/></svg>
    </div>
  </header>
  <section class="steps" data-el="steps"></section>
  <section class="main">
    <div class="col">
      <div class="panel p">
        <div class="p-h"><span class="n">I</span><span class="t">GAZE ENCODER</span></div>
        <div class="p-s" data-el="gazeSub">two heat maps · early-fusion ViT</div>
        <div class="gaze-row">
          <div class="hm"><canvas data-el="hmA" width="32" height="32"></canvas><div class="grid"></div><span class="tag" data-el="tagA">PLAYER A</span><i class="hot" data-el="hotA"></i></div>
          <div class="hm"><canvas data-el="hmB" width="32" height="32"></canvas><div class="grid"></div><span class="tag" data-el="tagB">PLAYER B</span><i class="hot" data-el="hotB"></i></div>
        </div>
        <div class="probs" data-el="probsImg"></div>
        <div class="kv2"><span>H<sub>gaze</sub> <b class="g" data-el="hImg">—</b></span><span class="hbar" data-el="hImgBar" style="--c:var(--pink)"></span><span>PRED <b data-el="predImg">—</b></span></div>
        <div class="p-f"><span class="k">EARLY FUSION · CONCAT</span><b>${pct(QUOTED.gazeEarlyConcat.value)}</b><span class="k r">VAL ACC · N ${count(QUOTED.gazeEarlyConcat.n)}</span></div>
      </div>
      <div class="panel p">
        <div class="p-h"><span class="n">II</span><span class="t">EEG ENCODER</span></div>
        <div class="p-s">dual-brain transformer · spectrogram + IBS tokens</div>
        <canvas class="eeg" data-el="eeg" width="760" height="300"></canvas>
        <div class="ibs" data-el="ibs"></div>
        <div class="probs" data-el="probsEeg"></div>
        <div class="kv2"><span>H<sub>eeg</sub> <b class="c" data-el="hEeg">—</b></span><span class="hbar" data-el="hEegBar" style="--c:var(--cyan)"></span><span>PRED <b data-el="predEeg">—</b></span></div>
        <div class="p-f"><span class="k">ROBUST IBS</span><b class="cy">${QUOTED.ibsTokens.value}</b><span class="k">TOKENS · ${QUOTED.ibsFeatures.value} SYNCHRONY FEATURES</span></div>
      </div>
    </div>
    <section class="panel view">
      <canvas class="dgl" data-el="gl"></canvas>
      <div class="view-ui">
        <div class="v-title"><div class="t" data-h="viewTitle">DYADIC SESSION · LIVE</div><div class="s">TWO BRAINS · ONE SCREEN · <span data-el="trust">—</span></div></div>
        <div class="v-rot"><div class="t"><i class="dot"></i><span data-el="rot">ROTATING</span></div><div class="s">SOURCE <span data-el="source2">—</span> · FUSION MATH REAL</div></div>
        <div class="v-left">
          <div class="lbl" data-el="tracksLbl">INTER-BRAIN r</div>
          <ul class="tracks" data-el="tracks"></ul>
          <div class="lbl fq">PHASE</div>
          <ol class="queue" data-el="queue"></ol>
          <div class="tiny" data-el="bustCh">bust · 8 ch · 10-20</div>
        </div>
        <div class="v-right">
          <svg class="dial" viewBox="0 0 60 60"><circle cx="30" cy="30" r="26"/><circle cx="30" cy="30" r="2" class="c"/><line data-el="needle" x1="30" y1="30" x2="30" y2="8"/></svg>
          <div class="dial-l"><span class="c">EEG</span><span class="g">GAZE</span></div>
          <div class="tiny r">α <span data-el="alphaTiny">—</span></div>
          <div class="tiny r">ΔH <span data-el="dhTiny">—</span></div>
          <div class="tiny r" data-el="tauTiny">τ — · —</div>
          <div class="tiny r" data-el="hmaxTiny">H max —</div>
        </div>
        <div class="focus" data-el="focus"><i></i><i></i><i></i><i></i><span class="tag" data-el="focusTag">GAZE · SCREEN</span><span class="um" data-el="focusUm">α 0.50</span></div>
        <div class="callout" data-el="callout"><div class="c-title" data-el="cTitle"></div><div class="c-rows" data-el="cRows"></div><div class="c-verdict"><span>VERDICT</span><b data-el="cVerdict"></b></div></div>
        <div class="lens" data-el="lens"><div class="t">LENS · SHARED SCREEN</div><div class="bar"><i></i>4 × 4 GRID</div><div class="cross"></div></div>
      </div>
    </section>
    <div class="col r">
      <div class="panel p">
        <div class="p-h"><span class="n">III</span><span class="t">FUZZY FUSION</span></div>
        <div class="p-s">gaussian membership → 4 rules → α</div>
        <svg class="mf" data-el="mf" viewBox="0 0 380 118"></svg>
        <div class="rules" data-el="rules"></div>
        <div class="alpha-row">
          <div class="big"><small>α · GAZE WEIGHT</small><span data-el="alphaBig">0.50</span></div>
          <div><div class="abar"><i data-el="abar"></i></div><div class="abar-l"><span class="c">◀ TRUST EEG</span><span class="g">TRUST GAZE ▶</span></div></div>
        </div>
        <div class="probs" data-el="probsFused"></div>
        <div class="p-f"><span class="k">α-WEIGHTED FUSION</span><b class="vi" data-el="recovered">—</b><span class="k r">RECOVERED FROM A WRONG MODALITY</span></div>
      </div>
      <div class="panel p">
        <div class="p-h"><span class="n">IV</span><span class="t">EVENT LOG</span><span class="rec"><i></i>LIVE</span></div>
        <div class="p-s">correct so far in this pass</div>
        <div class="tally"><div class="g">GAZE<b data-el="tImg">0</b></div><div class="c">EEG<b data-el="tEeg">0</b></div><div class="f">FUSED<b data-el="tFused">0</b></div></div>
        <ol class="events" data-el="events"></ol>
        <div class="p-f"><span class="k">EVENTS</span><b class="vi" data-el="evCount">0</b><span class="k r" data-el="evTotal">OF 0</span></div>
      </div>
    </div>
  </section>
  <section class="panel tl">
    <div class="tl-h"><span class="t">α · FUSION WEIGHT <b>OVER TIME</b></span><span>▲ TRUST GAZE</span><span>▼ TRUST EEG</span><span>▾ RECOVERED</span><span class="r" data-el="tlStats"></span></div>
    <svg class="tlsvg" data-el="tl" viewBox="0 0 1850 72" preserveAspectRatio="none"></svg>
  </section>
  <footer>
    <div class="ticker"><div class="track" data-el="ticker"></div></div>
    <div class="slogan">WHEN ONE MODALITY DOUBTS, THE OTHER DECIDES</div>
    <div class="credits"><span>CNELAB · EYEGAZE-MULTIMODAL</span><span>TWO BRAINS · TWO GAZES · ONE DECISION</span></div>
  </footer>
</div>`;

function cmap(v: number, stops: [number, number, number][]): [number, number, number] {
  const t = Math.min(1, Math.max(0, v)) * 2;
  const [a, b, k]: [[number, number, number], [number, number, number], number] = t < 1 ? [stops[0], stops[1], t] : [stops[1], stops[2], t - 1];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function createHyperscanDashboard(root: HTMLElement): Dashboard {
  root.innerHTML = TEMPLATE;
  const $ = <T extends Element = HTMLElement>(name: string) => root.querySelector(`[data-el="${name}"]`) as T;
  const stage = root.querySelector(".hs") as HTMLElement;
  const view = root.querySelector(".view") as HTMLElement;
  const gl = $<HTMLCanvasElement>("gl"), lensEl = $("lens"), loading = $("loading");

  let data: HyperscanData | null = null;
  let three: HsStage | null = null;
  let active = false, paused = false, pausedAt = 0, raf = 0, t0 = performance.now(), scale = 1, disposed = false;
  let curW = -1, curStep = -1, calloutUntil = -1, eventsKey = "";
  const focusCur: Rect = { x: 400, y: 200, w: 300, h: 200 };
  let headerQueue: Record<string, string> = {};
  const showPaused = () => { const r = root.querySelector('[data-el="rot"]'); if (r) r.textContent = paused ? "PAUSED" : "ROTATING"; };
  /* The replay itself: the user's own pause and resume go through `api`, which also tells the
     detail layer that the user has taken over. */
  const stop = () => { if (!paused) { paused = true; pausedAt = performance.now(); showPaused(); } };
  const go = () => { if (paused) { t0 += performance.now() - pausedAt; paused = false; showPaused(); } };

  function fit() {
    scale = Math.min(innerWidth / STAGE_W, (innerHeight - TOP_INSET) / STAGE_H);
    stage.style.setProperty("--s", String(scale));
    const dpr = Math.min(devicePixelRatio || 1, 2);
    three?.resize(view.clientWidth * scale * dpr, view.clientHeight * scale * dpr);
  }
  function lensRect() {
    const k = gl.width / view.clientWidth;
    const x = lensEl.offsetLeft + 1, y = view.clientHeight - lensEl.offsetTop - lensEl.offsetHeight + 1;
    return [x * k, y * k, (lensEl.offsetWidth - 2) * k, (lensEl.offsetHeight - 2) * k];
  }
  const onResize = () => fit();
  window.addEventListener("resize", onResize);
  fit();

  /* ---------- built once the trace is in ---------- */
  let onWindow: (w: number) => void = () => {};
  let frameExtra: (t: number, w: number, frac: number) => void = () => {};

  function build(d: HyperscanData, three_: HsStage) {
    const N = d.n, P = d.params, Hmax = P.max_entropy;
    const CHANNELS = channelsOf(d), real = d.real, image = d.gaze.kind === "image";
    const classOf = (i: number) => d.classes[i].toUpperCase();
    const el = {
      win: $("win"), of: $("of"), phaseName: $("phaseName"), pass: $("pass"), bandHead: $("bandHead"),
      spark: $<SVGSVGElement>("spark").querySelector("polyline")!, trust: $("trust"), rot: $("rot"),
      hImg: $("hImg"), hEeg: $("hEeg"), hImgBar: $("hImgBar"), hEegBar: $("hEegBar"), predImg: $("predImg"), predEeg: $("predEeg"),
      alphaBig: $("alphaBig"), abar: $("abar"), alphaTiny: $("alphaTiny"), dhTiny: $("dhTiny"), needle: $<SVGElement>("needle"),
      tImg: $("tImg"), tEeg: $("tEeg"), tFused: $("tFused"), events: $("events"), evCount: $("evCount"),
      callout: $("callout"), cTitle: $("cTitle"), cRows: $("cRows"), cVerdict: $("cVerdict"),
      focus: $("focus"), focusTag: $("focusTag"), focusUm: $("focusUm"), hotA: $("hotA"), hotB: $("hotB"),
    };

    // header: phase band, meta, ticker
    el.of.textContent = `/ ${N}`;
    $("band").innerHTML = d.runs.map(([c, s, e]) => `<i style="width:${((e - s) / N) * 100}%;background:${CLASS_COLORS[c]}"></i>`).join("");
    $("bandLabels").innerHTML = d.runs.map(([c, s, e]) => `<span style="width:${((e - s) / N) * 100}%">${classOf(c)}</span>`).join("");
    const bandSegs = [...$("band").children];
    $("accImg").textContent = pct(d.summary.acc.img); $("accEeg").textContent = pct(d.summary.acc.eeg); $("accFused").textContent = pct(d.summary.acc.fused);
    // the accuracies in the header are those of the windows that are replayed, which the source says
    $("source").textContent = real ? `REAL · PAIR ${real.pair} · N ${N}` : d.source.toUpperCase();
    $("source2").textContent = d.source.toUpperCase();
    if (real) { const run = root.querySelector('[data-h="run"]'); if (run) run.textContent = `PAIR ${real.pair}`; }
    $("bustCh").textContent = `bust · ${CHANNELS.length} ch · 10-20`;
    $("recovered").textContent = `${d.summary.recovered} / ${N}`;
    $("evTotal").textContent = `OF ${d.events.length}`;
    $("tauTiny").textContent = `τ ${f2(P.temp_img)} · ${f2(P.temp_eeg)}`;
    $("hmaxTiny").textContent = `H max ${f2(Hmax)}`;
    $("tlStats").innerHTML = `std <b>${d.summary.alpha_std.toFixed(3)}</b> · range <b>${f2(d.summary.alpha_min)}–${f2(d.summary.alpha_max)}</b> · r(ΔH, α) <b>${f2(d.summary.corr_dh_alpha)}</b>`;
    const TICK = [
      `FUSED ${pct(d.summary.acc.fused)} · GAZE ${pct(d.summary.acc.img)} · EEG ${pct(d.summary.acc.eeg)}`,
      `${d.summary.recovered} WINDOWS RECOVERED BY FUSION`,
      `EARLY FUSION CONCAT · VAL ACC ${pct(QUOTED.gazeEarlyConcat.value)} · N ${count(QUOTED.gazeEarlyConcat.n)}`,
      `ROBUST IBS · ${QUOTED.ibsTokens.value} TOKENS · ${QUOTED.ibsFeatures.value} SYNCHRONY FEATURES`,
      `EEG NOISE σ ${QUOTED.eegNoise.level} → ACC ${pct(QUOTED.eegNoise.value)} · N ${count(QUOTED.eegNoise.n)}`,
      `${N} WINDOWS · ${d.classes.length} CLASSES`, `corr(ΔH, α) ${f2(d.summary.corr_dh_alpha)}`,
      ...(real ? [`PAIR ${real.pair} · ${real.trials.length} VALIDATION TRIALS · ACCURACIES ON THESE ${N} WINDOWS`] : []),
      `SOURCE · ${d.source.toUpperCase()} TRACE · FUSION MATH REAL`,
    ];
    const tick = TICK.map((s, i) => `<span class="${i % 3 === 1 ? "pk" : ""}">${s}</span>`).join("");
    $("ticker").innerHTML = tick + tick;

    // steps
    $("steps").innerHTML = STEPS.map((s) => `<div class="hstep"><div><div class="k">${s.name}</div><div class="d">${s.desc}</div></div><div class="v">—</div><i class="bar"></i></div>`).join("");
    const steps = [...$("steps").children] as HTMLElement[];
    const stepV = steps.map((s) => s.querySelector(".v") as HTMLElement);
    stepV[0].innerHTML = `<small>τ</small><span class="g">${f2(P.temp_img)}</span> · <span class="c">${f2(P.temp_eeg)}</span>`;

    // probability bars (×3), rules, ibs bars, tracks, queue
    const probsHTML = d.classes.map((_, i) => `<span>${CLASS_SHORT[i]}</span><i style="--c:${CLASS_COLORS[i]}"></i><b>0.00</b>`).join("");
    const probs = (["probsImg", "probsEeg", "probsFused"] as const).map((n) => { const e = $(n); e.innerHTML = probsHTML; return { labels: [...e.querySelectorAll("span")], bars: [...e.querySelectorAll("i")] as HTMLElement[], vals: [...e.querySelectorAll("b")] }; });
    const setProbs = (k: number, p: number[]) => {
      const top = p.indexOf(Math.max(...p));
      p.forEach((v, i) => { probs[k].bars[i].style.setProperty("--p", `${v * 100}%`); probs[k].vals[i].textContent = f2(v); probs[k].labels[i].classList.toggle("on", i === top); });
    };
    $("rules").innerHTML = RULES.map((r, i) => `<span class="n">${r[0]}</span><span>${r[1]}</span><i></i><b>0.00</b><span class="beta">→α ${f2(P.consequents[i])}</span>`).join("");
    const ruleBars = [...$("rules").querySelectorAll("i")] as HTMLElement[], ruleVals = [...$("rules").querySelectorAll("b")];
    $("ibs").innerHTML = CHANNELS.map((c) => `<div><i></i>${c}</div>`).join("");
    $("ibs").style.setProperty("--cols", String(Math.min(CHANNELS.length, 16)));
    stage.classList.toggle("many-ch", CHANNELS.length > 16);
    const ibsCells = [...$("ibs").children] as HTMLElement[];
    const shown = Math.min(TRACKS, CHANNELS.length);
    if (CHANNELS.length > TRACKS) $("tracksLbl").textContent = `INTER-BRAIN r · STRONGEST ${shown} OF ${CHANNELS.length}`;
    $("tracks").innerHTML = Array.from({ length: shown }, (_, i) => `<li><i></i><span>${CHANNELS[i]} —</span></li>`).join("");
    const tracks = [...$("tracks").children] as HTMLElement[];
    $("queue").innerHTML = d.classes.map((c) => `<li>${c.toUpperCase()}</li>`).join("");
    const queue = [...$("queue").children];

    // heat maps, or the model's own input images (one pair per trial, which its windows share)
    const hmA = $<HTMLCanvasElement>("hmA"), hmB = $<HTMLCanvasElement>("hmB");
    if (image) {
      for (const c of [hmA, hmB]) { c.width = d.gaze.w; c.height = d.gaze.h; }
      stage.classList.add("gaze-image");
      $("gazeSub").textContent = "the model's two input images · early-fusion ViT";
      $("tagA").textContent = "PLAYER A · INPUT"; $("tagB").textContent = "PLAYER B · INPUT";
    }
    const hctx = [hmA.getContext("2d")!, hmB.getContext("2d")!];
    const img = hctx.map((c) => c.createImageData(d.gaze.w, d.gaze.h));
    let shownTrial = -1;
    function drawHeat(w: number) {
      if (image) {
        const trial = d.windowTrial![w];
        if (trial === shownTrial) return;
        shownTrial = trial;
        ([0, 1] as const).forEach((p) => {
          const src = gazeImage(d, w, p), px = img[p].data;
          for (let i = 0, j = 0; i < src.length; i += 3, j += 4) { px[j] = src[i]; px[j + 1] = src[i + 1]; px[j + 2] = src[i + 2]; px[j + 3] = 255; }
          hctx[p].putImageData(img[p], 0, 0);
        });
        return;
      }
      ([0, 1] as const).forEach((p) => {
        const src = gazeFrame(d, w, p), px = img[p].data, stops = p ? CMAP_B : CMAP_A;
        for (let i = 0; i < src.length; i++) { const [r, g, b] = cmap(src[i] / 255, stops); px[i * 4] = r; px[i * 4 + 1] = g; px[i * 4 + 2] = b; px[i * 4 + 3] = 255; }
        hctx[p].putImageData(img[p], 0, 0);
      });
      const [ax, ay] = d.hot.a[w], [bx, by] = d.hot.b[w];
      el.hotA.style.left = `${ax * 100}%`; el.hotA.style.top = `${ay * 100}%`;
      el.hotB.style.left = `${bx * 100}%`; el.hotB.style.top = `${by * 100}%`;
    }

    // EEG scope
    const eegC = $<HTMLCanvasElement>("eeg"), ectx = eegC.getContext("2d")!;
    function drawEeg(w: number) {
      const W = eegC.width, H = eegC.height, ch = d.eeg.ch, L = d.eeg.len, lane = H / ch, amp = (lane * 0.46) / 127;
      ectx.fillStyle = "#08041a"; ectx.fillRect(0, 0, W, H);
      ectx.strokeStyle = "rgba(160,118,255,0.12)"; ectx.lineWidth = 1;
      for (let c = 1; c < ch; c++) { ectx.beginPath(); ectx.moveTo(0, lane * c); ectx.lineTo(W, lane * c); ectx.stroke(); }
      ([1, 0] as const).forEach((p) => {
        ectx.strokeStyle = p ? "rgba(93,157,255,0.7)" : "rgba(86,217,255,0.95)"; ectx.lineWidth = (p ? 1.2 : 1.6) * Math.min(1, lane / 30);
        for (let c = 0; c < ch; c++) {
          const s = eegFrame(d, w, p, c), y0 = lane * (c + 0.5);
          ectx.beginPath();
          for (let i = 0; i < L; i++) { const x = (i / (L - 1)) * W, y = y0 - s[i] * amp; if (i) ectx.lineTo(x, y); else ectx.moveTo(x, y); }
          ectx.stroke();
        }
      });
      // a label for every lane while they are tall enough, otherwise for every fourth
      const every = lane >= 24 ? 1 : 4;
      ectx.fillStyle = "rgba(130,119,166,0.9)"; ectx.font = `500 ${every === 1 ? 15 : 13}px IBM Plex Mono, monospace`;
      for (let c = 0; c < ch; c += every) ectx.fillText(CHANNELS[c], 8, lane * (c + 0.5) + (every === 1 ? -6 : 4));
      ectx.fillStyle = "rgba(86,217,255,0.9)"; ectx.fillText("A", W - 44, 20); ectx.fillStyle = "rgba(93,157,255,0.9)"; ectx.fillText("B", W - 22, 20);
    }

    // membership functions (static curves, moving markers)
    const mf = $<SVGSVGElement>("mf");
    const MW = 380, MH = 118, ML = 22, MR = 8, MT = 8, MB = 14;
    const mx = (h: number) => ML + (h / Hmax) * (MW - ML - MR), my = (v: number) => MH - MB - v * (MH - MB - MT);
    const gauss = (h: number, c: number, s: number) => Math.exp(-((h - c) ** 2) / (2 * s * s));
    const curve = (fn: (h: number) => number) => Array.from({ length: 70 }, (_, i) => { const h = (i / 69) * Hmax; return `${i ? "L" : "M"}${mx(h).toFixed(1)},${my(fn(h)).toFixed(1)}`; }).join("");
    mf.innerHTML = `<line class="ax" x1="${ML}" y1="${my(0)}" x2="${MW}" y2="${my(0)}"/><line class="ax" x1="${ML}" y1="${my(0)}" x2="${ML}" y2="${my(1)}"/>`
      + `<text x="2" y="${my(1) + 3}">1.0</text><text x="2" y="${my(0.5) + 3}">0.5</text><text x="${ML}" y="${MH - 2}">0</text><text x="${MW - 40}" y="${MH - 2}">H ${f2(Hmax)}</text>`
      + `<path class="g" d="${curve((h) => gauss(h, 0, P.s_rel_img))}"/><path class="g u" d="${curve((h) => gauss(h, P.c_unr_img, P.s_unr_img))}"/>`
      + `<path class="c" d="${curve((h) => gauss(h, 0, P.s_rel_eeg))}"/><path class="c u" d="${curve((h) => gauss(h, P.c_unr_eeg, P.s_unr_eeg))}"/>`
      + `<line class="mk" data-m="lg" x1="0" y1="${my(0)}" x2="0" y2="${my(1)}"/><line class="mk" data-m="le" x1="0" y1="${my(0)}" x2="0" y2="${my(1)}"/>`
      + `<circle data-m="gr" r="3" fill="#ff3f86"/><circle data-m="gu" r="3" fill="#ff3f86"/><circle data-m="er" r="3" fill="#56d9ff"/><circle data-m="eu" r="3" fill="#56d9ff"/>`;
    const mk = (n: string) => mf.querySelector(`[data-m="${n}"]`) as SVGElement;
    const mkEl = { lg: mk("lg"), le: mk("le"), gr: mk("gr"), gu: mk("gu"), er: mk("er"), eu: mk("eu") };
    const setMarker = (c: SVGElement, h: number, v: number) => { c.setAttribute("cx", mx(h).toFixed(1)); c.setAttribute("cy", my(v).toFixed(1)); };

    // α timeline
    const tl = $<SVGSVGElement>("tl");
    const TW = 1850, TH = 72, ty = (a: number) => 4 + (1 - a) * (TH - 8), tx = (w: number) => (w / N) * TW;
    const mid = ty(0.5);
    const line = d.alpha.map((a, i) => `${tx(i + 0.5).toFixed(1)},${ty(a).toFixed(1)}`).join(" ");
    const area = `M${tx(0.5).toFixed(1)},${mid} L${line.replace(/ /g, " L")} L${tx(N - 0.5).toFixed(1)},${mid} Z`;
    tl.innerHTML = `<defs><clipPath id="hs-above"><rect x="0" y="0" width="${TW}" height="${mid}"/></clipPath><clipPath id="hs-below"><rect x="0" y="${mid}" width="${TW}" height="${TH - mid}"/></clipPath></defs>`
      + d.runs.map(([c, s, e]) => `<rect class="band" x="${tx(s)}" y="0" width="${tx(e) - tx(s)}" height="${TH}" fill="${CLASS_COLORS[c]}"/>`).join("")
      + d.runs.slice(1).map(([, s]) => `<line class="ph" x1="${tx(s)}" y1="0" x2="${tx(s)}" y2="${TH}"/>`).join("")
      + `<line class="mid" x1="0" y1="${mid}" x2="${TW}" y2="${mid}"/>`
      + `<path class="ag" d="${area}" clip-path="url(#hs-above)"/><path class="ac" d="${area}" clip-path="url(#hs-below)"/>`
      + `<polyline class="al" points="${line}"/>`
      + d.events.filter((e) => e.kind === "recovered").map((e) => `<polygon class="ev" points="${tx(e.w + 0.5) - 4},1 ${tx(e.w + 0.5) + 4},1 ${tx(e.w + 0.5)},7"/>`).join("")
      + `<line class="head" data-m="head" x1="0" y1="0" x2="0" y2="${TH}"/>`;
    const tlHead = tl.querySelector('[data-m="head"]') as SVGElement;

    // prefix sums for the running tally
    const cum = (["img", "eeg", "fused"] as const).map((k) => { let c = 0; return d.pred[k].map((p, i) => (c += p === d.labels[i] ? 1 : 0)); });
    const runOf = (w: number) => d.runs.find(([, s, e]) => w >= s && w < e) ?? d.runs[0];
    const eventAt = new Map<number, HsEvent>(); d.events.forEach((e) => eventAt.set(e.w, e));
    const sparkPts: number[] = [];

    function showCallout(ev: HsEvent, w: number) {
      const L = d.labels[w], pi = d.pred.img[w], pe = d.pred.eeg[w], pf = d.pred.fused[w];
      const mark = (p: number) => `${classOf(p)} ${p === L ? "✓" : "✗"}`;
      if (ev.kind === "recovered") {
        el.cTitle.textContent = `WINDOW ${pad3(w + 1)} · RECOVERED`;
        el.cRows.innerHTML = [["GAZE SAID", mark(pi)], ["EEG SAID", mark(pe)], ["α", f2(d.alpha[w])], ["ΔH (EEG − GAZE)", (d.H.eeg[w] - d.H.img[w] >= 0 ? "+" : "") + f2(d.H.eeg[w] - d.H.img[w])], ["TRUTH", classOf(L)]]
          .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
        el.cVerdict.textContent = `FUSED → ${classOf(pf)} ${pf === L ? "✓" : "✗"}`;
      } else {
        const run = runOf(w), prev = d.runs[Math.max(0, d.runs.indexOf(run) - 1)];
        el.cTitle.textContent = `PHASE CHANGE · WINDOW ${pad3(w + 1)}`;
        el.cRows.innerHTML = [["FROM", classOf(prev[0])], ["TO", classOf(run[0])], ["WINDOWS", `${run[1] + 1} – ${run[2]}`], ["α NOW", f2(d.alpha[w])]]
          .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
        el.cVerdict.textContent = "NEW INTERACTION STATE";
      }
      el.callout.classList.add("show");
    }

    onWindow = (w: number) => {
      curW = w;
      const a = d.alpha[w], hi = d.H.img[w], he = d.H.eeg[w], L = d.labels[w];
      const pi = d.pred.img[w], pe = d.pred.eeg[w], pf = d.pred.fused[w];
      const run = runOf(w), ri = d.runs.indexOf(run);
      el.win.textContent = pad3(w + 1);
      el.phaseName.textContent = classOf(run[0]);
      bandSegs.forEach((b, i) => b.classList.toggle("on", i === ri));
      queue.forEach((q, i) => q.classList.toggle("on", i === run[0]));
      el.trust.textContent = a >= 0.5 ? `TRUSTING GAZE ${Math.round(a * 100)} %` : `TRUSTING EEG ${Math.round((1 - a) * 100)} %`;

      // encoders
      drawHeat(w); drawEeg(w);
      setProbs(0, d.prob.img[w]); setProbs(1, d.prob.eeg[w]); setProbs(2, d.prob.fused[w]);
      el.hImg.textContent = f2(hi); el.hEeg.textContent = f2(he);
      el.hImgBar.style.setProperty("--p", `${(hi / Hmax) * 100}%`); el.hEegBar.style.setProperty("--p", `${(he / Hmax) * 100}%`);
      el.predImg.innerHTML = `<span style="color:${CLASS_COLORS[pi]}">${classOf(pi)}</span> ${pi === L ? "✓" : "✗"}`;
      el.predEeg.innerHTML = `<span style="color:${CLASS_COLORS[pe]}">${classOf(pe)}</span> ${pe === L ? "✓" : "✗"}`;
      const ibs = d.ibs[w];
      ibsCells.forEach((c, i) => { const v = Math.abs(ibs[i]); (c.firstElementChild as HTMLElement).style.setProperty("--h", `${v * 100}%`); c.classList.toggle("hi", v > 0.5); });
      // the strongest channels of this window, by the size of their correlation
      const order = ibs.map((_, c) => c).sort((a, b) => Math.abs(ibs[b]) - Math.abs(ibs[a]) || a - b);
      const listed = CHANNELS.length > tracks.length ? order : ibs.map((_, c) => c);
      tracks.forEach((t, i) => { const c = listed[i], v = Math.abs(ibs[c]); t.style.setProperty("--w", `${8 + v * 60}px`); t.classList.toggle("hi", v > 0.5); (t.lastElementChild as HTMLElement).textContent = `${CHANNELS[c]} ${(ibs[c] >= 0 ? "+" : "") + f2(ibs[c])}`; });

      // fusion
      const mu = d.mu, fr = d.firing[w];
      mkEl.lg.setAttribute("x1", mx(hi).toFixed(1)); mkEl.lg.setAttribute("x2", mx(hi).toFixed(1));
      mkEl.le.setAttribute("x1", mx(he).toFixed(1)); mkEl.le.setAttribute("x2", mx(he).toFixed(1));
      setMarker(mkEl.gr, hi, mu.img_rel[w]); setMarker(mkEl.gu, hi, mu.img_unrel[w]); setMarker(mkEl.er, he, mu.eeg_rel[w]); setMarker(mkEl.eu, he, mu.eeg_unrel[w]);
      fr.forEach((v, i) => { ruleBars[i].style.setProperty("--p", `${v * 100}%`); ruleVals[i].textContent = f2(v); });
      el.alphaBig.textContent = f2(a); el.alphaTiny.textContent = f2(a);
      el.abar.style.setProperty("--p", `${a * 100}%`);
      const dh = he - hi; el.dhTiny.textContent = (dh >= 0 ? "+" : "") + f2(dh);
      el.focusTag.textContent = a >= 0.5 ? "GAZE · SHARED SCREEN" : "EEG · INTER-BRAIN";
      el.focusUm.textContent = `α ${f2(a)}`;

      // steps
      stepV[1].innerHTML = `<span class="g">${f2(hi)}</span> · <span class="c">${f2(he)}</span>`;
      stepV[2].innerHTML = `<small>μ rel</small><span class="g">${f2(mu.img_rel[w])}</span> · <span class="c">${f2(mu.eeg_rel[w])}</span>`;
      stepV[3].innerHTML = `<span class="rb">${fr.map((v) => `<i style="--h:${Math.max(6, v * 100)}%"></i>`).join("")}</span>`;
      stepV[4].innerHTML = `<span class="f">${f2(a)}</span>`;
      const ev = eventAt.get(w);
      stepV[5].innerHTML = `<span class="${pf === L ? "ok" : "bad"}">${classOf(pf)}</span> ${pf === L ? "✓" : "✗"}`;
      steps[5].classList.toggle("hot", ev?.kind === "recovered");

      // tally + log (prefix sums make jumps and loop restarts free)
      el.tImg.innerHTML = `${cum[0][w]}<small>/ ${w + 1}</small>`; el.tEeg.innerHTML = `${cum[1][w]}<small>/ ${w + 1}</small>`; el.tFused.innerHTML = `${cum[2][w]}<small>/ ${w + 1}</small>`;
      const seen = d.events.filter((e) => e.w <= w);
      const key = `${seen.length}`;
      if (key !== eventsKey) {
        eventsKey = key;
        el.evCount.textContent = String(seen.length);
        el.events.innerHTML = seen.slice(-7).reverse().map((e, i) => e.kind === "recovered"
          ? `<li class="rec${i === 0 ? " new" : ""}"><span class="w">W ${pad3(e.w + 1)}</span><span class="t">GAZE ${d.pred.img[e.w] === d.labels[e.w] ? "✓" : "✗"} · EEG ${d.pred.eeg[e.w] === d.labels[e.w] ? "✓" : "✗"} → FUSED ✓ ${classOf(d.labels[e.w])}</span><span class="a">α ${f2(d.alpha[e.w])}</span></li>`
          : `<li class="ph${i === 0 ? " new" : ""}"><span class="w">W ${pad3(e.w + 1)}</span><span class="t">PHASE → ${classOf(e.to ?? 0)}</span><span class="a"></span></li>`).join("");
      }
      if (ev) { showCallout(ev, w); calloutUntil = w + CALLOUT_WINDOWS; }
      else if (w >= calloutUntil || w < calloutUntil - CALLOUT_WINDOWS) el.callout.classList.remove("show");

      // header spark: α over the last windows
      sparkPts.length = 0;
      for (let i = SPARK - 1; i >= 0; i--) sparkPts.push(d.alpha[((w - i) % N + N) % N]);
      el.spark.setAttribute("points", sparkPts.map((v, i) => `${i * 3},${17 - v * 15}`).join(" "));

      three_.setWindow(w, hmA, hmB);
      detail.windowChanged();
    };

    frameExtra = (t: number, w: number, frac: number) => {
      const run = runOf(w);
      const pass = (w - run[1] + frac) / (run[2] - run[1]);
      el.pass.textContent = `${Math.round(pass * 100)}%`.padStart(3, "0");
      el.bandHead.style.left = `${((w + frac) / N) * 100}%`;
      const hx = tx(w + frac).toFixed(1); tlHead.setAttribute("x1", hx); tlHead.setAttribute("x2", hx);
      el.needle.style.transform = `rotate(${(d.alpha[w] - 0.5) * 160}deg)`;
      const step = Math.floor(t * 2) % STEPS.length;
      if (step !== curStep) { curStep = step; steps.forEach((s, i) => { s.classList.toggle("on", i === step); (s.lastElementChild as HTMLElement).style.setProperty("--p", i < step ? "100%" : "0%"); }); }
      (steps[step].lastElementChild as HTMLElement).style.setProperty("--p", `${((t * 2) % 1) * 100}%`);
      // focus bracket follows whichever modality holds the trust
      const rects = three_.project(), k = gl.width / view.clientWidth;
      const r = d.alpha[w] >= 0.5 ? rects.screen : rects.heads;
      const target = { x: r.x / k - 12, y: r.y / k - 12, w: r.w / k + 24, h: r.h / k + 24 };
      focusCur.x = lerp(focusCur.x, target.x, 0.12); focusCur.y = lerp(focusCur.y, target.y, 0.12); focusCur.w = lerp(focusCur.w, target.w, 0.12); focusCur.h = lerp(focusCur.h, target.h, 0.12);
      Object.assign(el.focus.style, { left: `${focusCur.x}px`, top: `${focusCur.y}px`, width: `${focusCur.w}px`, height: `${focusCur.h}px` });
    };
    el.rot.textContent = paused ? "PAUSED" : "ROTATING";
    detail.enable();
  }

  /* ---------- frame loop ---------- */
  function frame(now: number) {
    if (!active) return;
    raf = requestAnimationFrame(frame);
    if (!data || !three) return;
    if (paused) now = pausedAt;
    const T = Math.max(0, (now - t0) / 1000), t = T % LOOP;
    const pos = (t / LOOP) * data.n;
    const w = Math.max(0, Math.min(data.n - 1, Math.floor(pos))), frac = pos - w;
    if (w !== curW) onWindow(w);
    frameExtra(t, w, frac);
    three.render(T, lensRect());
  }

  const currentW = () => { if (!data) return 0; const t = Math.max(0, ((paused ? pausedAt : performance.now()) - t0) / 1000) % LOOP; return Math.max(0, Math.min(data.n - 1, Math.floor((t / LOOP) * data.n))); };
  const jumpTo = (w: number) => {
    if (!data) return;
    const target = (w / data.n) * LOOP + 0.005;
    const now = paused ? pausedAt : performance.now();
    t0 = now - target * 1000;
  };

  const detail = createDetailLayer(stage, { active: () => active, trace: () => data, window: currentW, paused: () => paused, pause: stop, resume: go, jumpTo });

  /* ---------- load ---------- */
  Promise.all([loadHyperscan(), fetch("/data/bust.bin").then((r) => { if (!r.ok) throw new Error(`bust.bin: HTTP ${r.status}`); return r.arrayBuffer(); })])
    .then(([d, bust]) => {
      if (disposed) return;
      let st: HsStage | null = null;
      try { st = createHsStage(gl, d, bust); } catch (err) { console.error("hyperscan WebGL failed", err); }
      if (!st) { loading.innerHTML = "WEBGL <b>UNAVAILABLE</b>"; return; }
      data = d; three = st;
      build(d, st);
      fit();
      for (const [k, v] of Object.entries(headerQueue)) { if (k === "run" && d.real) continue; const target = root.querySelector(`[data-h="${k}"]`); if (target) target.innerHTML = v; }
      loading.classList.add("off");
      t0 = performance.now(); curW = -1;
    })
    .catch((err) => { console.error("hyperscan trace failed", err); loading.innerHTML = `TRACE <b>MISSING</b> · run tools/pack_hyperscan.py`; });

  const api: Dashboard = {
    get paused() { return paused; },
    setActive(on) {
      if (on === active) return;
      active = on;
      root.classList.toggle("active", on);
      // a page that is open when the dashboard is hidden is gone when it is shown again
      detail.reset();
      if (on) { fit(); t0 = performance.now(); curW = -1; curStep = -1; paused = false; eventsKey = ""; showPaused(); raf = requestAnimationFrame(frame); }
      else cancelAnimationFrame(raf);
    },
    pause() { detail.userPausedOrResumed(); stop(); },
    resume() { detail.userPausedOrResumed(); go(); },
    togglePause() { if (paused) api.resume(); else api.pause(); return paused; },
    next() { if (!data || detail.step(1)) return; const cur = currentW(); const e = data.events.find((x) => x.w > cur) ?? data.events[0]; if (e) jumpTo(e.w); },
    prev() { if (!data || detail.step(-1)) return; const cur = currentW(); const list = data.events.filter((x) => x.w < cur - 1); const e = list[list.length - 1] ?? data.events[data.events.length - 1]; if (e) jumpTo(e.w); },
    closeDetail: () => detail.close(),
    openDetail: (page) => isCellId(page) && detail.reach(page),
    setHeader(h) {
      for (const [k, v] of Object.entries(h)) {
        if (v === undefined) continue;
        headerQueue[k] = v;
        // the session of a real trace is its dyad, not the card's synthetic run name
        if (k === "run" && data?.real) continue;
        const target = root.querySelector(`[data-h="${k}"]`);
        if (target) target.innerHTML = v;
      }
    },
    dispose() { disposed = true; api.setActive(false); detail.dispose(); window.removeEventListener("resize", onResize); three?.dispose(); three = null; data = null; headerQueue = {}; root.innerHTML = ""; },
  };
  return api;
}
