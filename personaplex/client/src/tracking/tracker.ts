/* MediaPipe Face Landmarker + Hand Landmarker wrapper (TypeScript port of
   Head_Hand_Tracking/tracker.js). The MediaPipe bundle is fetched from the CDN on first use,
   so nothing is downloaded until the camera is switched on.

   Coordinates are screen coordinates: x right, y up, roughly -1..1, mirrored like a mirror. */

const MP_VERSION = "0.10.14";
const MP_BUNDLE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
const WASM_ROOT = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const SWAP_HANDEDNESS = false;
const PINCH_ON = 0.32;   // thumb-index distance / palm length below this → pinched
const PINCH_OFF = 0.48;  // above this → released (hysteresis)
const EYE_DIST_REF = 0.12;

export type Face = {
  present: boolean; x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number; t: [number, number, number];
};
export type Hand = {
  label: "Left" | "Right";
  x: number; y: number;
  pinch: { active: boolean; strength: number; x: number; y: number; ratio: number };
  index: { x: number; y: number };
};
export type TrackerState = { face: Face; hands: Hand[]; fps: number; ts: number; mirror: boolean };
export type Tracker = { start(): Promise<void>; stop(): void; state: TrackerState; video: HTMLVideoElement };

type Pt = { x: number; y: number };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist2 = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function toScreen(p: Pt, mirror: boolean): Pt {
  return { x: (p.x * 2 - 1) * (mirror ? -1 : 1), y: -(p.y * 2 - 1) };
}
function eulerFromMatrix(m: ArrayLike<number>) {
  const r02 = m[8], r12 = m[9], r22 = m[10], r10 = m[1], r11 = m[5];
  return { yaw: Math.atan2(r02, r22), pitch: Math.atan2(-r12, Math.hypot(r02, r22)), roll: Math.atan2(r10, r11) };
}
const emptyFace = (): Face => ({ present: false, x: 0, y: 0, z: 1, yaw: 0, pitch: 0, roll: 0, t: [0, 0, 0] });

export type TrackerOptions = {
  video?: HTMLVideoElement;
  face?: boolean; hands?: boolean; numHands?: number;
  mirror?: boolean; smoothing?: number;
  width?: number; height?: number;
  onFrame?: (s: TrackerState) => void;
  onStatus?: (s: string) => void;
};

export async function createTracker(opts: TrackerOptions = {}): Promise<Tracker> {
  const {
    video, face = true, hands = true, numHands = 2, mirror = true, smoothing = 0.35,
    width = 640, height = 480, onFrame = null, onStatus = null,
  } = opts;
  const status = (s: string) => onStatus && onStatus(s);
  const videoEl = video || Object.assign(document.createElement("video"), { playsInline: true, muted: true });

  status("loading mediapipe");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mp: any = await import(/* @vite-ignore */ MP_BUNDLE);
  const vision = await mp.FilesetResolver.forVisionTasks(WASM_ROOT);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let faceLm: any = null, handLm: any = null;
  if (face) {
    status("loading face model");
    faceLm = await mp.FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: FACE_MODEL, delegate: "GPU" },
      runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: false, outputFacialTransformationMatrixes: true,
    });
  }
  if (hands) {
    status("loading hand model");
    handLm = await mp.HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: HAND_MODEL, delegate: "GPU" }, runningMode: "VIDEO", numHands,
    });
  }

  const state: TrackerState = { face: emptyFace(), hands: [], fps: 0, ts: 0, mirror };
  const smFace = emptyFace();
  type SmHand = { x: number; y: number; px: number; py: number; ix: number; iy: number; strength: number };
  const smHands = new Map<string, SmHand>();
  const pinchLatch = new Map<string, boolean>();

  let stream: MediaStream | null = null, running = false, rafId = 0, lastVideoTime = -1;
  let fpsCount = 0, fpsLast = performance.now();

  function processFace(ts: number) {
    if (!faceLm) return;
    const res = faceLm.detectForVideo(videoEl, ts);
    const lm = res.faceLandmarks && res.faceLandmarks[0];
    if (!lm) { state.face.present = false; return; }
    const L = lm[33], R = lm[263];
    const c = toScreen({ x: (L.x + R.x) / 2, y: (L.y + R.y) / 2 }, mirror);
    const z = dist2(L, R) / EYE_DIST_REF;
    let yaw = 0, pitch = 0, roll = 0; let t: [number, number, number] = [0, 0, 0];
    const mtx = res.facialTransformationMatrixes && res.facialTransformationMatrixes[0];
    if (mtx) {
      const e = eulerFromMatrix(mtx.data);
      yaw = mirror ? -e.yaw : e.yaw; pitch = e.pitch; roll = mirror ? -e.roll : e.roll;
      t = [mirror ? -mtx.data[12] : mtx.data[12], mtx.data[13], mtx.data[14]];
    }
    const f = smFace, k = f.present ? smoothing : 0;
    f.x = lerp(c.x, f.x, k); f.y = lerp(c.y, f.y, k); f.z = lerp(z, f.z, k);
    f.yaw = lerp(yaw, f.yaw, k); f.pitch = lerp(pitch, f.pitch, k); f.roll = lerp(roll, f.roll, k);
    f.t = [lerp(t[0], f.t[0], k), lerp(t[1], f.t[1], k), lerp(t[2], f.t[2], k)];
    f.present = true;
    Object.assign(state.face, f);
  }

  function processHands(ts: number) {
    if (!handLm) return;
    const res = handLm.detectForVideo(videoEl, ts);
    const out: Hand[] = [];
    const n = res.landmarks ? res.landmarks.length : 0;
    const seen = new Set<string>();
    for (let i = 0; i < n; i++) {
      const lm = res.landmarks[i];
      let label: "Left" | "Right" = res.handednesses?.[i]?.[0]?.categoryName || res.handedness?.[i]?.[0]?.categoryName || "Right";
      if (SWAP_HANDEDNESS) label = label === "Left" ? "Right" : "Left";
      if (seen.has(label)) label = label === "Left" ? "Right" : "Left";
      seen.add(label);

      const palm = toScreen(lm[9], mirror);
      const idx = toScreen(lm[8], mirror);
      const pinchMid = toScreen({ x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 }, mirror);
      const handSize = Math.max(1e-4, dist2(lm[0], lm[9]));
      const ratio = dist2(lm[4], lm[8]) / handSize;

      let active = pinchLatch.get(label) || false;
      if (!active && ratio < PINCH_ON) active = true;
      else if (active && ratio > PINCH_OFF) active = false;
      pinchLatch.set(label, active);
      const strength = clamp(1 - (ratio - 0.15) / 0.5, 0, 1);

      let s = smHands.get(label);
      const k = s ? smoothing : 0;
      if (!s) { s = { x: 0, y: 0, px: 0, py: 0, ix: 0, iy: 0, strength: 0 }; smHands.set(label, s); }
      s.x = lerp(palm.x, s.x, k); s.y = lerp(palm.y, s.y, k);
      s.px = lerp(pinchMid.x, s.px, k); s.py = lerp(pinchMid.y, s.py, k);
      s.ix = lerp(idx.x, s.ix, k); s.iy = lerp(idx.y, s.iy, k);
      s.strength = lerp(strength, s.strength, k);
      out.push({ label, x: s.x, y: s.y, pinch: { active, strength: s.strength, x: s.px, y: s.py, ratio }, index: { x: s.ix, y: s.iy } });
    }
    for (const key of [...smHands.keys()]) if (!seen.has(key)) { smHands.delete(key); pinchLatch.delete(key); }
    state.hands = out;
  }

  function tick() {
    if (!running) return;
    rafId = requestAnimationFrame(tick);
    if (videoEl.readyState < 2 || videoEl.currentTime === lastVideoTime) return;
    lastVideoTime = videoEl.currentTime;
    const ts = performance.now();
    state.ts = ts;
    try { processFace(ts); processHands(ts); } catch (err) { console.error("[tracker]", err); }
    fpsCount++;
    if (ts - fpsLast > 500) { state.fps = Math.round(fpsCount * 1000 / (ts - fpsLast)); fpsCount = 0; fpsLast = ts; }
    if (onFrame) onFrame(state);
  }

  async function start() {
    if (running) return;
    status("requesting camera");
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: width }, height: { ideal: height }, facingMode: "user" }, audio: false });
    videoEl.srcObject = stream;
    await videoEl.play();
    running = true;
    status("running");
    tick();
  }
  function stop() {
    running = false;
    cancelAnimationFrame(rafId);
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    videoEl.srcObject = null;
    state.face = emptyFace(); state.hands = [];
    status("stopped");
  }
  return { start, stop, state, video: videoEl };
}
