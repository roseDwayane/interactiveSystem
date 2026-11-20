// tracker.js — MediaPipe Face Landmarker + Hand Landmarker 封裝
//
// 用法：
//   import { createTracker } from './tracker.js';
//   const tracker = await createTracker({ video, onFrame: (state) => { ... } });
//   await tracker.start();           // 開鏡頭 + 開始偵測
//   tracker.state                    // 隨時可讀的最新狀態（下面有欄位說明）
//   tracker.stop();
//
// state 結構（所有座標都是「畫面座標」：x 向右為正、y 向上為正、範圍約 -1..1，
// 並且已經做過鏡像，所以使用者往自己右邊移動，x 就變大，跟照鏡子一樣）：
//
//   state.face = {
//     present: bool,
//     x, y:   臉中心（兩眼中點）位置，-1..1
//     z:      距離感，1 = 離鏡頭約 50cm；越靠近越大
//     yaw, pitch, roll:  頭部轉向（弧度），yaw 往右轉為正、pitch 抬頭為正
//     t:      [tx, ty, tz] MediaPipe 的平移（約為公分），要做更精確的視差可以用它
//     landmarks: 原始 478 個點（normalized 0..1，未鏡像），畫 debug 用
//   }
//   state.hands = [ {               // 最多 numHands 隻，沒偵測到就是空陣列
//     label: 'Left' | 'Right',      // 使用者的左手 / 右手
//     x, y:   手掌中心（landmark 9）
//     pinch:  { active, strength, x, y, ratio }
//             active   = 拇指與食指捏在一起（有遲滯，不會抖）
//             strength = 0..1，越接近 1 捏得越緊
//             x, y     = 捏合點（拇指尖與食指尖中點）
//     index:  { x, y }  食指尖，可當游標
//     landmarks: 原始 21 個點（normalized 0..1，未鏡像）
//   } ]
//   state.fps     偵測頻率
//   state.ts      這一幀的時間戳（ms）

import {
  FilesetResolver,
  FaceLandmarker,
  HandLandmarker,
} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';

const WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// 官方文件說 handedness 是假設影像已鏡像來判斷、未鏡像要對調；
// 但用原始 webcam 畫面 + tasks-vision 0.10.14 實測（右手舉在額頭前的範例照），
// 回報的 'Right' 就是使用者的右手，不用對調。如果你的環境左右相反，把這個改成 true。
const SWAP_HANDEDNESS = false;

// 捏合判定：拇指尖(4)到食指尖(8)的距離，除以手掌長度(0→9)，做尺度不變。
const PINCH_ON = 0.32;   // 比值小於這個 → 捏住
const PINCH_OFF = 0.48;  // 比值大於這個 → 放開（遲滯避免抖動）

// 兩眼外角 (33, 263) 的距離在 50cm 左右大約是畫面寬度的 0.12
const EYE_DIST_REF = 0.12;

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// normalized (0..1, 原點左上) → 畫面座標 (-1..1, 原點中央, y 向上, 鏡像)
function toScreen(p, mirror) {
  const x = (p.x * 2 - 1) * (mirror ? -1 : 1);
  const y = -(p.y * 2 - 1);
  return { x, y };
}

// 從 MediaPipe 4x4 column-major 矩陣取出 yaw / pitch / roll（YXZ 順序）
function eulerFromMatrix(m) {
  const r02 = m[8], r12 = m[9], r22 = m[10], r10 = m[1], r11 = m[5];
  const yaw = Math.atan2(r02, r22);
  const pitch = Math.atan2(-r12, Math.hypot(r02, r22));
  const roll = Math.atan2(r10, r11);
  return { yaw, pitch, roll };
}

function emptyFace() {
  return { present: false, x: 0, y: 0, z: 1, yaw: 0, pitch: 0, roll: 0, t: [0, 0, 0], landmarks: null };
}

export async function createTracker(opts = {}) {
  const {
    video,                 // <video> 元素；沒給就自己建一個（不顯示）
    face = true,
    hands = true,
    numHands = 2,
    mirror = true,         // 輸出座標是否鏡像（照鏡子那樣）
    smoothing = 0.35,      // 0 = 不平滑、1 = 完全不動；0.3~0.5 手感最好
    width = 640,
    height = 480,
    onFrame = null,        // 每幀回呼 (state) => {}
    onStatus = null,       // 載入進度文字回呼
  } = opts;

  const status = (s) => onStatus && onStatus(s);
  const videoEl = video || Object.assign(document.createElement('video'), { playsInline: true, muted: true });

  status('loading wasm');
  const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);

  let faceLm = null, handLm = null;
  if (face) {
    status('loading face model');
    faceLm = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: true,
    });
  }
  if (hands) {
    status('loading hand model');
    handLm = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: HAND_MODEL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands,
    });
  }

  const state = { face: emptyFace(), hands: [], fps: 0, ts: 0, mirror };
  // 平滑用的內部暫存
  const sm = { face: emptyFace(), hands: new Map() /* label -> {x,y,px,py,strength} */ };
  const pinchLatch = new Map(); // label -> bool（遲滯）

  let stream = null, running = false, rafId = 0, lastVideoTime = -1;
  let fpsAcc = 0, fpsCount = 0, fpsLast = performance.now();

  function processFace(ts) {
    if (!faceLm) return;
    const res = faceLm.detectForVideo(videoEl, ts);
    const lm = res.faceLandmarks && res.faceLandmarks[0];
    if (!lm) {
      state.face.present = false;
      return;
    }
    const L = lm[33], R = lm[263];
    const c = toScreen({ x: (L.x + R.x) / 2, y: (L.y + R.y) / 2 }, mirror);
    const z = dist2(L, R) / EYE_DIST_REF;

    let yaw = 0, pitch = 0, roll = 0, t = [0, 0, 0];
    const mtx = res.facialTransformationMatrixes && res.facialTransformationMatrixes[0];
    if (mtx) {
      const e = eulerFromMatrix(mtx.data);
      // 原始矩陣是以「相機看到的畫面」為準；鏡像後使用者往右轉頭 → yaw 為正
      yaw = mirror ? -e.yaw : e.yaw;
      pitch = e.pitch;
      roll = mirror ? -e.roll : e.roll;
      t = [mirror ? -mtx.data[12] : mtx.data[12], mtx.data[13], mtx.data[14]];
    }

    const f = sm.face, k = f.present ? smoothing : 0;
    f.x = lerp(c.x, f.x, k); f.y = lerp(c.y, f.y, k); f.z = lerp(z, f.z, k);
    f.yaw = lerp(yaw, f.yaw, k); f.pitch = lerp(pitch, f.pitch, k); f.roll = lerp(roll, f.roll, k);
    f.t = [lerp(t[0], f.t[0], k), lerp(t[1], f.t[1], k), lerp(t[2], f.t[2], k)];
    f.present = true;

    Object.assign(state.face, f, { landmarks: lm });
  }

  function processHands(ts) {
    if (!handLm) return;
    const res = handLm.detectForVideo(videoEl, ts);
    const out = [];
    const n = res.landmarks ? res.landmarks.length : 0;
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      const lm = res.landmarks[i];
      let label = (res.handednesses?.[i]?.[0]?.categoryName) || (res.handedness?.[i]?.[0]?.categoryName) || 'Right';
      if (SWAP_HANDEDNESS) label = label === 'Left' ? 'Right' : 'Left';
      // 兩隻手都被判成同一邊時，第二隻改名以免覆蓋
      if (seen.has(label)) label = label === 'Left' ? 'Right' : 'Left';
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

      let s = sm.hands.get(label);
      const k = s ? smoothing : 0;
      if (!s) { s = { x: 0, y: 0, px: 0, py: 0, ix: 0, iy: 0, strength: 0 }; sm.hands.set(label, s); }
      s.x = lerp(palm.x, s.x, k); s.y = lerp(palm.y, s.y, k);
      s.px = lerp(pinchMid.x, s.px, k); s.py = lerp(pinchMid.y, s.py, k);
      s.ix = lerp(idx.x, s.ix, k); s.iy = lerp(idx.y, s.iy, k);
      s.strength = lerp(strength, s.strength, k);

      out.push({
        label,
        x: s.x, y: s.y,
        pinch: { active, strength: s.strength, x: s.px, y: s.py, ratio },
        index: { x: s.ix, y: s.iy },
        landmarks: lm,
      });
    }
    // 消失的手把平滑暫存清掉，下次出現才不會從舊位置飄過來
    for (const key of [...sm.hands.keys()]) if (!seen.has(key)) { sm.hands.delete(key); pinchLatch.delete(key); }
    state.hands = out;
  }

  function tick() {
    if (!running) return;
    rafId = requestAnimationFrame(tick);
    if (videoEl.readyState < 2 || videoEl.currentTime === lastVideoTime) return;
    lastVideoTime = videoEl.currentTime;
    const ts = performance.now();
    state.ts = ts;
    try {
      processFace(ts);
      processHands(ts);
    } catch (err) {
      console.error('[tracker]', err);
    }
    fpsCount++;
    if (ts - fpsLast > 500) { state.fps = Math.round(fpsCount * 1000 / (ts - fpsLast)); fpsCount = 0; fpsLast = ts; }
    if (onFrame) onFrame(state);
  }

  async function start() {
    if (running) return;
    status('requesting camera');
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: width }, height: { ideal: height }, facingMode: 'user' },
      audio: false,
    });
    videoEl.srcObject = stream;
    await videoEl.play();
    running = true;
    status('running');
    tick();
  }

  function stop() {
    running = false;
    cancelAnimationFrame(rafId);
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    videoEl.srcObject = null;
    state.face = emptyFace();
    state.hands = [];
    status('stopped');
  }

  return { start, stop, state, video: videoEl };
}
