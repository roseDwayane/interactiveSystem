/* Three.js stage for the HYPERSCANNING dashboard: two particle heads (the Embodied bust, reused)
   facing a shared screen that shows both players' gaze heat maps, EEG electrodes on each scalp and
   inter-brain arcs between homologous channels. α decides what glows: gaze rays + screen (α high)
   or arcs + electrodes (α low).
   createHsStage(canvas, data, bust) → { setWindow, render, resize, project, dispose } */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { headPose } from "../../nexus/pose";
import { channelsOf, eegFrame, type HyperscanData } from "./data";

export type Rect = { x: number; y: number; w: number; h: number };
export type HsStage = {
  setWindow(w: number, screenA: HTMLCanvasElement, screenB: HTMLCanvasElement): void;
  render(t: number, lens: number[] | null): void;
  resize(w: number, h: number): void;
  project(): { screen: Rect; heads: Rect };   // canvas pixels, y down
  dispose(): void;
};

const HEAD_SCALE = 0.78;
const SKULL = { c: new THREE.Vector3(0, 0.62, -0.03), r: 0.47 };   // bust units (measured from bust.bin)
const EYE = new THREE.Vector3(0, 0.62, 0.42);
/* Where the eight channels of the synthetic trace sit. A real trace brings the standard 10-20
   positions of its own channels instead (see electrodeDirections). */
const SEEDS = [[-0.2, 0.95, 0.38], [0.2, 0.95, 0.38], [-0.33, 1.02, 0.18], [0.33, 1.02, 0.18], [-0.46, 0.98, -0.05], [0.46, 0.98, -0.05], [-0.33, 0.92, -0.33], [0.33, 0.92, -0.33]];
const HEAD_POS = [new THREE.Vector3(-1.85, -0.35, 1.0), new THREE.Vector3(1.85, -0.35, 1.0)];
const SCREEN = { w: 3.4, h: 2.125, pos: new THREE.Vector3(0, 0.95, -1.9) };
const CAM = new THREE.Vector3(0, 1.75, 6.4), LOOK = new THREE.Vector3(0, 0.35, -0.4);
const PINK = 0xff3f86, VIOLET = 0xb86dff, CYAN = 0x56d9ff;

/* bust.bin header: u32 count | i16 pos×3 (÷4000) | i8 nrm×3 (÷127) | u8 kind … (see ParticleScene.ts).
   Keeps every third surface point plus the crown set, which is plenty for two heads. */
function parseBust(buf: ArrayBuffer) {
  const n = new DataView(buf).getUint32(0, true);
  let off = 4;
  const posQ = new Int16Array(buf, off, n * 3); off += n * 6;
  const nrmQ = new Int8Array(buf, off, n * 3); off += n * 3;
  const kind = new Uint8Array(buf, off, n);
  const keep: number[] = [];
  for (let i = 0; i < n; i++) { const k = kind[i]; if (k === 0 ? i % 3 === 0 : k === 2) keep.push(i); }
  const P = new Float32Array(keep.length * 3), N = new Float32Array(keep.length * 3), R = new Float32Array(keep.length);
  keep.forEach((i, j) => { for (let c = 0; c < 3; c++) { P[j * 3 + c] = posQ[i * 3 + c] / 4000; N[j * 3 + c] = nrmQ[i * 3 + c] / 127; } R[j] = Math.random(); });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("aNrm", new THREE.BufferAttribute(N, 3));
  g.setAttribute("aRnd", new THREE.BufferAttribute(R, 1));
  return g;
}

const HEAD_VERT = `
  attribute vec3 aNrm; attribute float aRnd;
  uniform float uSize; varying float vA;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * aNrm);
    float rim = 1.0 - abs(n.z);
    float facing = smoothstep(-0.25, 0.3, n.z);          // no occluder mesh here: fade the far side instead
    float fadeBottom = smoothstep(-1.45, -0.5, position.y);
    vA = (0.05 + 0.26 * rim * rim + 0.04 * aRnd) * fadeBottom * mix(0.12, 1.0, facing);
    gl_PointSize = uSize * (1.0 + 0.7 * rim) * (6.6 / -mv.z);   // ≈ uSize px at the heads' distance
    gl_Position = projectionMatrix * mv;
  }`;
const HEAD_FRAG = `
  uniform vec3 uColor; varying float vA;
  void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.12, d) * vA; gl_FragColor = vec4(uColor * a, a); }`;

const GRID_VERT = `varying vec3 vPos; void main(){ vPos = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const GRID_FRAG = `
  uniform float uTime; uniform vec3 uColor; varying vec3 vPos;
  float gridLine(vec2 p, float step){ vec2 g = abs(fract(p / step - 0.5) - 0.5) / fwidth(p / step); return 1.0 - min(min(g.x, g.y), 1.0); }
  void main(){
    vec2 p = vPos.xz;
    float lines = max(gridLine(p, 0.5) * 0.3, gridLine(p, 2.0) * 0.8);
    float dist = length(p - vec2(0.0, 1.0));
    float fade = exp(-dist * 0.16);
    float ring = smoothstep(0.0, 1.0, 1.0 - abs(fract(dist * 0.14 - uTime * 0.06) - 0.5) * 2.0);
    vec3 col = uColor * lines * (0.5 + 0.3 * ring) * fade;
    gl_FragColor = vec4(col, clamp(lines * fade * 0.8, 0.0, 1.0));
  }`;

/* A real trace gives head coordinates (x right, y nose, z up, from the head's centre at ear level).
   The bust faces +z with y up, and its skull centre sits above the ears, so the cap is lifted a
   little before each electrode is put on the skull. */
const CAP_LIFT = 0.045;   // metres
export function electrodeDirections(data: HyperscanData): THREE.Vector3[] {
  const positions = data.eeg.positions;
  if (!positions) return SEEDS.map((s) => new THREE.Vector3(s[0], s[1], s[2]).sub(SKULL.c).normalize());
  return positions.map(([x, y, z]) => new THREE.Vector3(x, z + CAP_LIFT, y).normalize());
}

export function createHsStage(canvas: HTMLCanvasElement, data: HyperscanData, bust: ArrayBuffer): HsStage {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.setClearColor(0x07031a, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0420, 0.03);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  const lensCam = new THREE.PerspectiveCamera(36, 1, 0.05, 100);

  // floor grid + dust
  const gridMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0x7a4aff) } }, vertexShader: GRID_VERT, fragmentShader: GRID_FRAG });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), gridMat);
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.62; scene.add(floor);
  const DN = 700, dpos = new Float32Array(DN * 3);
  for (let i = 0; i < DN; i++) { dpos[i * 3] = (Math.random() - 0.5) * 24; dpos[i * 3 + 1] = Math.random() * 8 - 1.5; dpos[i * 3 + 2] = -Math.random() * 14 + 4; }
  const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(dpos, 3)),
    new THREE.PointsMaterial({ color: 0xc8b4ff, size: 0.04, transparent: true, opacity: 0.5, sizeAttenuation: true, depthWrite: false }));
  scene.add(dust);

  // heads
  const headGeom = parseBust(bust);
  const headMat = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(0xcdbfff) }, uSize: { value: 2 } }, vertexShader: HEAD_VERT, fragmentShader: HEAD_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const elGeom = new THREE.SphereGeometry(0.05, 10, 8);
  const CH = channelsOf(data).length;
  const elLocal = electrodeDirections(data).map((d) => d.multiplyScalar(SKULL.r).add(SKULL.c));
  const heads = HEAD_POS.map((pos) => {
    const g = new THREE.Group();
    g.add(new THREE.Points(headGeom, headMat));
    const el = new THREE.InstancedMesh(elGeom, new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.95 }), CH);
    const o = new THREE.Object3D();
    elLocal.forEach((p, i) => { o.position.copy(p); o.updateMatrix(); el.setMatrixAt(i, o.matrix); el.setColorAt(i, new THREE.Color(CYAN)); });
    g.add(el);
    g.scale.setScalar(HEAD_SCALE);
    g.position.copy(pos);
    g.rotation.y = Math.atan2(SCREEN.pos.x - pos.x, SCREEN.pos.z - pos.z);   // the bust faces +z; turn it towards the screen
    g.updateMatrixWorld(true);
    scene.add(g);
    const world = elLocal.map((p) => p.clone().applyMatrix4(g.matrixWorld));
    const eye = EYE.clone().applyMatrix4(g.matrixWorld);
    const skull = SKULL.c.clone().applyMatrix4(g.matrixWorld);
    return { g, el, world, eye, skull };
  });

  // inter-brain arcs (bow towards the viewer so they stay below the screen)
  // the bows fan out between the same near and far limits, however many channels there are
  const arcs = elLocal.map((_, i) => {
    const a = heads[0].world[i], b = heads[1].world[i];
    const mid = a.clone().add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.55 + (i % 2) * 0.2, 0.9 + (CH > 1 ? i / (CH - 1) : 0) * 0.84));
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    const mat = new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)), mat);
    scene.add(line);
    return { line, mat };
  });

  // shared screen with the two heat maps
  const sc = document.createElement("canvas"); sc.width = 152; sc.height = 95;
  const sctx = sc.getContext("2d")!;
  const tex = new THREE.CanvasTexture(sc); tex.colorSpace = THREE.SRGBColorSpace;
  const screenMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h), screenMat);
  screen.position.copy(SCREEN.pos); scene.add(screen);
  const frame = new THREE.LineSegments(new THREE.EdgesGeometry(screen.geometry), new THREE.LineBasicMaterial({ color: VIOLET, transparent: true, opacity: 0.55 }));
  frame.position.copy(SCREEN.pos); scene.add(frame);

  // gaze rays + hot spots
  const rays = [PINK, VIOLET].map((c, i) => {
    const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
    const mat = new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    const line = new THREE.Line(geo, mat); scene.add(line);
    const spot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9 }));
    scene.add(spot);
    const eye = heads[i].eye;
    geo.attributes.position.setXYZ(0, eye.x, eye.y, eye.z);
    return { geo, mat, spot };
  });

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, cam));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.55, 0.82);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let W = 1, H = 1, alpha = 0.5;
  const tmpC = new THREE.Color();

  function setWindow(w: number, screenA: HTMLCanvasElement, screenB: HTMLCanvasElement) {
    alpha = data.alpha[w];
    // screen texture: faint 4×4 grid, then both heat maps added
    sctx.globalCompositeOperation = "source-over";
    sctx.fillStyle = "#06031a"; sctx.fillRect(0, 0, sc.width, sc.height);
    sctx.strokeStyle = "rgba(200,180,255,0.2)"; sctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) { const x = (sc.width * i) / 4, y = (sc.height * i) / 4; sctx.beginPath(); sctx.moveTo(x, 0); sctx.lineTo(x, sc.height); sctx.moveTo(0, y); sctx.lineTo(sc.width, y); sctx.stroke(); }
    if (data.gaze.kind === "image") {
      // two real images would wash each other out if added: they stand side by side
      sctx.drawImage(screenA, 0, 0, sc.width / 2, sc.height);
      sctx.drawImage(screenB, sc.width / 2, 0, sc.width / 2, sc.height);
    } else {
      sctx.globalCompositeOperation = "lighter";
      sctx.drawImage(screenA, 0, 0, sc.width, sc.height);
      sctx.drawImage(screenB, 0, 0, sc.width, sc.height);
    }
    tex.needsUpdate = true;
    screenMat.opacity = 0.3 + 0.7 * alpha;
    // rays to each player's hot spot
    const hot = [data.hot.a[w], data.hot.b[w]];
    rays.forEach((r, i) => {
      const side = data.gaze.kind === "image";
      const [hx, hy] = side ? [(hot[i][0] + i) / 2, hot[i][1]] : hot[i];   // each image has its own half
      const x = SCREEN.pos.x + (hx - 0.5) * SCREEN.w, y = SCREEN.pos.y + (0.5 - hy) * SCREEN.h, z = SCREEN.pos.z + 0.03;
      r.geo.attributes.position.setXYZ(1, x, y, z); r.geo.attributes.position.needsUpdate = true;
      r.spot.position.set(x, y, z);
      r.mat.opacity = 0.12 + 0.85 * alpha;
      (r.spot.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.8 * alpha;
    });
    // electrodes glow with channel energy, arcs with inter-brain correlation; both fade as trust moves to gaze
    const eegTrust = 0.3 + 0.7 * (1 - alpha);
    heads.forEach((h, p) => {
      for (let c = 0; c < CH; c++) {
        const s = eegFrame(data, w, p as 0 | 1, c);
        let acc = 0; for (let i = 0; i < s.length; i++) acc += s[i] * s[i];
        const v = Math.min(1, Math.sqrt(acc / s.length) / 55);
        tmpC.setRGB(0.25 + 0.75 * v, 0.7 + 0.3 * v, 1).multiplyScalar(0.35 + 0.65 * eegTrust);
        h.el.setColorAt(c, tmpC);
      }
      if (h.el.instanceColor) h.el.instanceColor.needsUpdate = true;
    });
    const ibs = data.ibs[w];
    arcs.forEach((a, i) => { a.mat.opacity = (0.05 + 0.85 * Math.min(1, Math.abs(ibs[i]))) * eegTrust; });
  }

  function resize(w: number, h: number) {
    W = Math.max(2, Math.round(w)); H = Math.max(2, Math.round(h));
    renderer.setSize(W, H, false); composer.setSize(W, H); bloom.resolution.set(W, H);
    cam.aspect = W / H; cam.updateProjectionMatrix();
    headMat.uniforms.uSize.value = 2.2 * (H / 660);
  }

  function render(t: number, lens: number[] | null) {
    const a = t * 0.08;
    const px = headPose.present ? headPose.x * 1.3 : 0, py = headPose.present ? -headPose.y * 1.3 : 0;
    cam.position.set(CAM.x + Math.sin(a) * 1.1 + px * 0.5, CAM.y + Math.sin(t * 0.21) * 0.2 - py * 0.3, CAM.z + Math.cos(a * 0.7) * 0.35);
    cam.lookAt(LOOK);
    gridMat.uniforms.uTime.value = t;
    dust.rotation.y = t * 0.01;
    arcs.forEach((arc, i) => { arc.line.visible = arc.mat.opacity > 0.03; arc.line.position.y = Math.sin(t * 1.4 + i) * 0.015; });
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    composer.render();
    if (lens) {
      const [x, y, w, h] = lens;
      lensCam.aspect = w / h; lensCam.updateProjectionMatrix();
      lensCam.position.set(SCREEN.pos.x + Math.sin(t * 0.4) * 0.25, SCREEN.pos.y + 0.1, SCREEN.pos.z + 3.4);
      lensCam.lookAt(SCREEN.pos);
      renderer.autoClear = false; renderer.setScissorTest(true);
      renderer.setScissor(x, y, w, h); renderer.setViewport(x, y, w, h);
      renderer.setClearColor(0x0b0520, 1); renderer.clear(true, true, false);
      renderer.render(scene, lensCam);
      renderer.setScissorTest(false); renderer.autoClear = true; renderer.setClearColor(0x07031a, 1);
    }
  }

  const v = new THREE.Vector3();
  const toPx = (p: THREE.Vector3) => { v.copy(p).project(cam); return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]; };
  const bbox = (pts: THREE.Vector3[]): Rect => {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of pts) { const [x, y] = toPx(p); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };
  function project() {
    cam.updateMatrixWorld();
    const hw = SCREEN.w / 2, hh = SCREEN.h / 2, s = SCREEN.pos;
    const screenRect = bbox([new THREE.Vector3(s.x - hw, s.y - hh, s.z), new THREE.Vector3(s.x + hw, s.y - hh, s.z), new THREE.Vector3(s.x - hw, s.y + hh, s.z), new THREE.Vector3(s.x + hw, s.y + hh, s.z)]);
    const r = SKULL.r * HEAD_SCALE * 1.3;
    const pts: THREE.Vector3[] = [];
    heads.forEach((h) => { const c = h.skull; pts.push(new THREE.Vector3(c.x - r, c.y - r, c.z), new THREE.Vector3(c.x + r, c.y + r, c.z), new THREE.Vector3(c.x, c.y, c.z + r), new THREE.Vector3(c.x, c.y, c.z - r)); });
    return { screen: screenRect, heads: bbox(pts) };
  }

  function dispose() {
    composer.dispose(); renderer.dispose();
    headGeom.dispose(); elGeom.dispose(); headMat.dispose(); tex.dispose(); screenMat.dispose();
    arcs.forEach((a) => { a.line.geometry.dispose(); a.mat.dispose(); });
    rays.forEach((r) => { r.geo.dispose(); r.mat.dispose(); });
  }
  return { setWindow, render, resize, project, dispose };
}
