/* The particle head scene (three.js). Port of Humanoid_Particle_Shader/index.html as a class,
   plus audio reactivity: the face core and ripple rings follow the model's voice, the halo and
   rim follow the user's microphone, and a small state machine produces the HUD status. */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { headVert, pointFrag, terrainVert, haloVert, RIPPLES } from "./shaders";
import type { SocketStatus } from "../protocol/types";
import { headPose } from "../nexus/pose";

export type ConversationState = "OFFLINE" | "CONNECTING" | "STANDBY" | "LISTENING" | "THINKING" | "SPEAKING";
export type SceneStatus = {
  phase: "ORB" | "DISPERSING" | "ASSEMBLING" | "HUMANOID" | "DISSOLVING";
  conversation: ConversationState;
  label: string;        // what the HUD shows
  particles: number;
  voice: number;        // smoothed model voice level 0..1
  mic: number;          // smoothed user mic level 0..1
};

export type SceneSettings = { lines: number; core: number; nerve: number; terrain: number; bloom: number };
export const DEFAULT_SETTINGS: SceneSettings = { lines: 1, core: 1, nerve: 1, terrain: 1, bloom: 0.75 };

const T_END = 4.4; // seconds until the head is fully assembled
const VOICE_ON = 0.035, VOICE_OFF = 0.02;   // RMS thresholds for the model's voice
const MIC_ON = 0.045, MIC_OFF = 0.025;      // RMS thresholds for the user's microphone

function gauss() { return Math.sqrt(-2 * Math.log(Math.random() + 1e-9)) * Math.cos(2 * Math.PI * Math.random()); }
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* bust.bin: u32 count | i16 pos×3 (÷4000) | i8 nrm×3 (÷127) | u8 kind | u8 line | u8 arc (÷60)
   followed by the occluder mesh: u32 nv, u32 nf | i16 verts×3 | u32 faces×3 */
function parseBust(buf: ArrayBuffer) {
  const n = new DataView(buf).getUint32(0, true);
  let off = 4;
  const posQ = new Int16Array(buf, off, n * 3); off += n * 6;
  const nrmQ = new Int8Array(buf, off, n * 3); off += n * 3;
  const kind = new Uint8Array(buf, off, n); off += n;
  const line = new Uint8Array(buf, off, n); off += n;
  const arcQ = new Uint8Array(buf, off, n); off += n;
  const mh = new Uint32Array(buf.slice(off, off + 8)), nv = mh[0], nf = mh[1]; off += 8;
  const mvQ = new Int16Array(buf.slice(off, off + nv * 6)); off += nv * 6;
  const mfQ = new Uint32Array(buf.slice(off, off + nf * 12));
  const MV = new Float32Array(nv * 3); for (let i = 0; i < nv * 3; i++) MV[i] = mvQ[i] / 4000;
  const occ = new THREE.BufferGeometry();
  occ.setAttribute("position", new THREE.BufferAttribute(MV, 3));
  occ.setIndex(new THREE.BufferAttribute(mfQ, 1));

  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), K = new Float32Array(n), L = new Float32Array(n), A = new Float32Array(n);
  for (let i = 0; i < n * 3; i++) { P[i] = posQ[i] / 4000; N[i] = nrmQ[i] / 127; }
  for (let i = 0; i < n; i++) { K[i] = kind[i]; L[i] = line[i]; A[i] = arcQ[i] / 60; }

  const orb = new Float32Array(n * 3), cloud = new Float32Array(n * 3), rnd = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    if (Math.random() < 0.6) {
      const s = 0.05; orb[i * 3] = gauss() * s; orb[i * 3 + 1] = gauss() * s; orb[i * 3 + 2] = gauss() * s;
    } else {
      const t = Math.pow(Math.random(), 0.7), ang = t * 3.6, rad = 0.12 + t * 0.9, sp = 0.015 + t * 0.07;
      orb[i * 3] = Math.cos(ang) * rad + gauss() * sp; orb[i * 3 + 1] = t * 0.4 + gauss() * sp; orb[i * 3 + 2] = Math.sin(ang) * rad + gauss() * sp;
    }
    const t = Math.random(), ang = t * 5.5 + (Math.random() < 0.5 ? 0 : Math.PI), rad = 0.25 + t * 1.15;
    const spread = 0.08 + t * 0.22;
    cloud[i * 3] = Math.cos(ang) * rad + gauss() * spread;
    cloud[i * 3 + 1] = 0.3 + Math.sin(ang) * rad * 0.85 + gauss() * spread * 1.2;
    cloud[i * 3 + 2] = Math.sin(ang) * rad * 0.5 + gauss() * spread;
    rnd[i * 4] = Math.random(); rnd[i * 4 + 1] = Math.random(); rnd[i * 4 + 2] = Math.random(); rnd[i * 4 + 3] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("aNrm", new THREE.BufferAttribute(N, 3));
  g.setAttribute("aKind", new THREE.BufferAttribute(K, 1));
  g.setAttribute("aLine", new THREE.BufferAttribute(L, 1));
  g.setAttribute("aArc", new THREE.BufferAttribute(A, 1));
  g.setAttribute("aOrb", new THREE.BufferAttribute(orb, 3));
  g.setAttribute("aCloud", new THREE.BufferAttribute(cloud, 3));
  g.setAttribute("aRnd", new THREE.BufferAttribute(rnd, 4));
  return { g, occ };
}

/* dem.bin: u16 cols, u16 rows, then rows×cols u16 elevations (m). Real DEM around Zermatt / Matterhorn. */
function parseTerrain(buf: ArrayBuffer) {
  const hd = new Uint16Array(buf, 0, 2), cols = hd[0], rows = hd[1];
  const H = new Uint16Array(buf, 4, cols * rows);
  let hmin = 1e9, hmax = -1e9;
  for (let i = 0; i < H.length; i++) { if (H[i] < hmin) hmin = H[i]; if (H[i] > hmax) hmax = H[i]; }
  const hv = (c: number, r: number) => (H[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))] - hmin) / (hmax - hmin);
  const ridge = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const h = hv(c, r), nb = (hv(c - 2, r) + hv(c + 2, r) + hv(c, r - 2) + hv(c, r + 2)) / 4;
    ridge[r * cols + c] = Math.max(0, (h - nb) * 18);
  }
  const XW = 18, Z0 = -2.2, ZD = 8.5, YB = -1.95, YS = 2.7, SAMP = 1600;
  const P: number[] = [], G: number[] = [], R: number[] = [];
  for (let r = 0; r < rows; r += 2) {
    const z = Z0 - ZD * r / (rows - 1);
    for (let i = 0; i < SAMP; i++) {
      const fc = i / (SAMP - 1) * (cols - 1), c0 = Math.floor(fc), t = fc - c0;
      const h = hv(c0, r) * (1 - t) + hv(c0 + 1, r) * t;
      const rg = ridge[r * cols + c0] * (1 - t) + ridge[r * cols + Math.min(cols - 1, c0 + 1)] * t;
      const x = -XW / 2 + XW * i / (SAMP - 1);
      P.push(x, YB + h * YS, z);
      G.push(Math.min(1, rg * 1.4) * (h > 0.25 ? 1 : 0));
      R.push(Math.random(), Math.random());
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("aGold", new THREE.Float32BufferAttribute(G, 1));
  g.setAttribute("aRnd", new THREE.Float32BufferAttribute(R, 2));
  return g;
}

function buildHalo() {
  const n = 40000, P = new Float32Array(n * 3), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const rr = Math.sqrt(Math.random()), ph = Math.random() * Math.PI * 2;
    P[i * 3] = rr * Math.cos(ph); P[i * 3 + 1] = rr * Math.sin(ph); P[i * 3 + 2] = 0; R[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("aRnd", new THREE.BufferAttribute(R, 1));
  return g;
}

/* RMS of an analyser's time-domain signal, 0..1 */
class LevelMeter {
  private buf: Float32Array<ArrayBuffer> | null = null;
  read(a: AnalyserNode | null): number {
    if (!a) return 0;
    if (!this.buf || this.buf.length !== a.fftSize) this.buf = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    return Math.sqrt(s / this.buf.length);
  }
}

export class ParticleScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  private group = new THREE.Group();
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private shared = { uTime: { value: 0 }, uPR: { value: 1 } };
  private headU: Record<string, THREE.IUniform>;
  private terrU: Record<string, THREE.IUniform>;
  private haloU: Record<string, THREE.IUniform>;
  private points: THREE.Points;
  private occluder: THREE.Mesh;
  private terrain: THREE.Points;
  private halo: THREE.Points;
  private raf = 0;
  private last = performance.now();
  private time = 0;
  private timeScale = 1;
  private target = 0;
  private morphT = 0;
  private mx = 0; private my = 0;
  private active = true;                         // false while another NEXUS view is on screen
  private extraYaw = 0; private extraPitch = 0;  // pinch-drag rotation
  private userScale = 1; private curScale = 1;   // two-hand pinch zoom
  private camX = 0; private camY = 0;            // head-tracking parallax
  private serverAnalyser: AnalyserNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private socketStatus: SocketStatus = "disconnected";
  private voiceMeter = new LevelMeter();
  private micMeter = new LevelMeter();
  private voice = 0; private mic = 0;           // smoothed levels
  private voiceEnv = 0;                          // fast envelope used for onset detection
  private voiceOn = false; private micOn = false;
  private voiceOffAt = -1e9; private micOffAt = -1e9; private lastOnset = -1e9;
  private ripples: THREE.Vector2[] = [];
  private rippleIdx = 0;
  private glow = 0.8;
  private status: SceneStatus = { phase: "ORB", conversation: "OFFLINE", label: "STANDBY", particles: 0, voice: 0, mic: 0 };
  private listeners = new Set<(s: SceneStatus) => void>();
  private disposed = false;
  private ready = false;

  constructor(canvas: HTMLCanvasElement, private dataBase = "/data/") {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    const PR = Math.min(window.devicePixelRatio || 1, 2);
    this.shared.uPR.value = PR;
    this.renderer.setPixelRatio(PR);
    this.renderer.setClearColor(0x000000, 1);
    this.scene.add(this.group);

    for (let i = 0; i < RIPPLES; i++) this.ripples.push(new THREE.Vector2(-1, 0));
    this.headU = {
      ...this.shared, uT: { value: 0 }, uCore: { value: 1 }, uNerve: { value: 1 }, uLineStep: { value: 1 },
      uGlow: { value: 0.8 }, uVoice: { value: 0 }, uMic: { value: 0 }, uRip: { value: this.ripples },
      uOrbC: { value: new THREE.Vector3(0, -0.15, 0.3) },
    };
    this.terrU = { ...this.shared, uReveal: { value: 0 }, uTerrain: { value: 1 }, uVoice: { value: 0 } };
    this.haloU = { ...this.shared, uHalo: { value: 0 }, uMic: { value: 0 } };
    const mat = (u: Record<string, THREE.IUniform>, v: string) => new THREE.ShaderMaterial({
      uniforms: u, vertexShader: v, fragmentShader: pointFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const headMat = mat(this.headU, headVert), terrMat = mat(this.terrU, terrainVert), haloMat = mat(this.haloU, haloVert);
    headMat.depthTest = false;

    const occMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
    this.occluder = new THREE.Mesh(new THREE.BufferGeometry(), occMat); this.occluder.renderOrder = 0; this.occluder.visible = false; this.group.add(this.occluder);
    this.terrain = new THREE.Points(new THREE.BufferGeometry(), terrMat); this.terrain.frustumCulled = false; this.terrain.renderOrder = 1; this.scene.add(this.terrain);
    this.halo = new THREE.Points(buildHalo(), haloMat); this.halo.frustumCulled = false; this.halo.renderOrder = 1; this.group.add(this.halo);
    this.points = new THREE.Points(new THREE.BufferGeometry(), headMat); this.points.frustumCulled = false; this.points.renderOrder = 2; this.group.add(this.points);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.75, 0.3, 0.18);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.timeScale = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.35 : 1;
    window.addEventListener("resize", this.resize);
    window.addEventListener("pointermove", this.onPointer);
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
    this.load().catch((err) => { console.error("particle data failed to load", err); this.setStatus({ label: "LOAD FAILED" }); });
  }

  private async load() {
    const fetchBin = async (name: string) => {
      const r = await fetch(this.dataBase + name);
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      return r.arrayBuffer();
    };
    const [bustBuf, demBuf] = await Promise.all([fetchBin("bust.bin"), fetchBin("dem.bin")]);
    if (this.disposed) return;
    const { g, occ } = parseBust(bustBuf);
    const tg = parseTerrain(demBuf);
    this.points.geometry = g; this.occluder.geometry = occ; this.terrain.geometry = tg;
    const particles = g.getAttribute("aKind").count + tg.getAttribute("position").count + this.halo.geometry.getAttribute("position").count;
    this.ready = true;
    this.setStatus({ particles });
  }

  /* ---- public API ---- */
  subscribe(l: (s: SceneStatus) => void) { this.listeners.add(l); l(this.status); return () => { this.listeners.delete(l); }; }
  setServerAnalyser(a: AnalyserNode | null) { this.serverAnalyser = a; }
  setMicAnalyser(a: AnalyserNode | null) { this.micAnalyser = a; }
  setSocketStatus(s: SocketStatus) {
    this.socketStatus = s;
    // the head assembles when the conversation starts and dissolves back into the orb when it ends
    this.setTarget(s === "connected" ? 1 : 0);
  }
  setTarget(v: 0 | 1) { this.target = v; }
  getTarget() { return this.target; }
  setActive(on: boolean) { if (on && !this.active) this.last = performance.now(); this.active = on; }
  addRotation(dx: number, dy: number) { this.extraYaw += dx * 3; this.extraPitch -= dy * 3; this.extraPitch = Math.max(-0.8, Math.min(0.8, this.extraPitch)); }
  setScale(s: number) { this.userScale = Math.max(0.5, Math.min(2.2, s)); }
  setSettings(s: Partial<SceneSettings>) {
    if (s.lines !== undefined) this.headU.uLineStep.value = s.lines;
    if (s.core !== undefined) this.headU.uCore.value = s.core;
    if (s.nerve !== undefined) this.headU.uNerve.value = s.nerve;
    if (s.terrain !== undefined) this.terrU.uTerrain.value = s.terrain;
    if (s.bloom !== undefined) this.bloom.strength = s.bloom;
  }
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("pointermove", this.onPointer);
    this.points.geometry.dispose(); this.terrain.geometry.dispose(); this.halo.geometry.dispose(); this.occluder.geometry.dispose();
    (this.points.material as THREE.Material).dispose(); (this.terrain.material as THREE.Material).dispose(); (this.halo.material as THREE.Material).dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }

  /* ---- internals ---- */
  private setStatus(patch: Partial<SceneStatus>) {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof SceneStatus)[]) {
      if (this.status[k] !== patch[k]) { changed = true; break; }
    }
    if (!changed) return;
    this.status = { ...this.status, ...patch };
    this.listeners.forEach((l) => l(this.status));
  }

  private resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    const tanH = Math.tan(THREE.MathUtils.degToRad(17));
    const dist = Math.max(4.4, 1.0 / (tanH * this.camera.aspect));
    this.camera.position.set(0, 0.05, dist);
    this.camera.lookAt(0, 0.05, 0);
    this.camera.updateProjectionMatrix();
  };

  private onPointer = (e: PointerEvent) => {
    this.mx = e.clientX / window.innerWidth * 2 - 1;
    this.my = e.clientY / window.innerHeight * 2 - 1;
  };

  private triggerRipple(strength: number) {
    this.ripples[this.rippleIdx].set(this.time, Math.min(1, strength));
    this.rippleIdx = (this.rippleIdx + 1) % RIPPLES;
  }

  /* smooth the two audio levels, detect voice on/off with hysteresis, fire ripples on onsets */
  private updateAudio(dt: number) {
    const vRaw = this.voiceMeter.read(this.serverAnalyser);
    const mRaw = this.micMeter.read(this.micAnalyser);
    // normalise: typical speech RMS sits around 0.05–0.2
    const vN = Math.min(1, vRaw / 0.18), mN = Math.min(1, mRaw / 0.18);
    const kUp = 1 - Math.exp(-dt / 0.03), kDown = 1 - Math.exp(-dt / 0.12);
    this.voice += (vN - this.voice) * (vN > this.voice ? kUp : kDown);
    this.mic += (mN - this.mic) * (mN > this.mic ? kUp : kDown);

    // onset: fast envelope rising sharply above the slow one
    const kFast = 1 - Math.exp(-dt / 0.015);
    const prevEnv = this.voiceEnv;
    this.voiceEnv += (vN - this.voiceEnv) * kFast;
    if (this.voiceEnv - prevEnv > 0.06 && this.voiceEnv > 0.18 && this.time - this.lastOnset > 0.16) {
      this.lastOnset = this.time;
      this.triggerRipple(0.4 + this.voiceEnv);
    }

    if (this.voiceOn) { if (vRaw < VOICE_OFF) { this.voiceOn = false; this.voiceOffAt = this.time; } }
    else if (vRaw > VOICE_ON) { this.voiceOn = true; }
    if (this.micOn) { if (mRaw < MIC_OFF) { this.micOn = false; this.micOffAt = this.time; } }
    else if (mRaw > MIC_ON) { this.micOn = true; }

    const connected = this.socketStatus === "connected";
    const glowTarget = connected ? 0.4 + 1.5 * this.voice : 0.8;
    this.glow += (glowTarget - this.glow) * (1 - Math.exp(-dt / 0.06));
    this.headU.uGlow.value = this.glow;
    this.headU.uVoice.value = this.voice;
    this.terrU.uVoice.value = this.voice;
    this.headU.uMic.value = connected ? this.mic : 0;
    this.haloU.uMic.value = connected ? this.mic : 0;
  }

  private conversationState(): ConversationState {
    if (this.socketStatus === "disconnected") return "OFFLINE";
    if (this.socketStatus === "connecting") return "CONNECTING";
    const t = this.time;
    const speaking = this.voiceOn || t - this.voiceOffAt < 0.35;
    const listening = this.micOn || t - this.micOffAt < 0.35;
    if (speaking) return "SPEAKING";
    if (listening) return "LISTENING";
    if (t - this.micOffAt < 2.0) return "THINKING"; // user just stopped, model has not answered yet
    return "STANDBY";
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    if (!this.active) return;
    const dt = Math.min((now - this.last) / 1000, 0.05); this.last = now;
    this.time += dt * this.timeScale;
    this.shared.uTime.value = this.time;

    this.updateAudio(dt);

    this.morphT = this.target ? Math.min(T_END + 2.5, this.morphT + dt) : Math.max(0, this.morphT - dt * 1.6);
    this.headU.uT.value = Math.min(this.morphT, T_END);
    this.haloU.uHalo.value = sm(T_END - 0.4, T_END + 0.6, this.morphT) * (0.45 + 0.55 * sm(T_END + 2.2, T_END + 0.6, this.morphT));
    this.terrU.uReveal.value = sm(T_END + 0.3, T_END + 2.0, this.morphT);
    this.occluder.visible = this.morphT > T_END - 0.2;

    let phase: SceneStatus["phase"] = "ORB";
    if (this.target && this.morphT < T_END) phase = this.morphT < 1.9 ? "DISPERSING" : "ASSEMBLING";
    else if (this.target) phase = "HUMANOID";
    else if (this.morphT > 0) phase = "DISSOLVING";
    const conversation = this.conversationState();
    let label: string;
    if (!this.ready) label = "LOADING";
    else if (phase === "DISPERSING") label = "DISPERSING";
    else if (phase === "ASSEMBLING") label = "ASSEMBLING...";
    else if (phase === "DISSOLVING") label = "DISSOLVING";
    else label = conversation;
    this.setStatus({ phase, conversation, label, voice: Math.round(this.voice * 20) / 20, mic: Math.round(this.mic * 20) / 20 });

    // the head follows the user's face when the camera is on, else the mouse
    const face = headPose.present;
    const mx = face ? headPose.x : this.mx, my = face ? -headPose.y : this.my;
    const idle = Math.sin(this.time * 0.4) * 0.05;
    this.group.rotation.y += (mx * 0.4 + idle + this.extraYaw - this.group.rotation.y) * 0.05;
    this.group.rotation.x += (my * 0.12 + this.extraPitch - this.group.rotation.x) * 0.05;
    this.terrain.rotation.y = this.group.rotation.y * 0.3;
    this.curScale += (this.userScale - this.curScale) * 0.08;
    this.group.scale.setScalar(this.curScale);
    // parallax: slide the camera with the head and keep looking at the face
    const tx = face ? headPose.x * 0.35 : 0, ty = face ? headPose.y * 0.2 : 0;
    this.camX += (tx - this.camX) * 0.04; this.camY += (ty - this.camY) * 0.04;
    this.camera.position.x = this.camX; this.camera.position.y = 0.05 + this.camY;
    this.camera.lookAt(0, 0.05, 0);

    this.composer.render();
  };
}
