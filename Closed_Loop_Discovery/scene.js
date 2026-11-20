// Procedural "yeast genome" organisms rendered with three.js + bloom.
// Exposes createStage(canvas) → { setScene(i), render(t, lensRect), resize() }
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const V3 = THREE.Vector3;
let seed = 7;
const rnd = (a = 1, b) => {            // seeded so every reload looks the same
  seed = (seed * 16807) % 2147483647;
  const r = (seed - 1) / 2147483646;
  return b === undefined ? r * a : a + r * (b - a);
};
const rv = (s = 1) => new V3(rnd(-s, s), rnd(-s, s), rnd(-s, s));

function mat(hex, extra = {}) {
  const c = new THREE.Color(hex);
  return new THREE.MeshPhysicalMaterial({
    color: c, roughness: 0.34, metalness: 0, clearcoat: 0.9, clearcoatRoughness: 0.22,
    emissive: c.clone().multiplyScalar(0.22), sheen: 0.8,
    sheenColor: c.clone().lerp(new THREE.Color(1, 1, 1), 0.6), ...extra,
  });
}

/* ───────── generators ───────── */
function branch(g, m, origin, dir, len, radius, depth) {
  const pts = [origin.clone()];
  let p = origin.clone(), d = dir.clone().normalize();
  for (let i = 0; i < 5; i++) {
    d.add(rv(0.5)).normalize();
    p = p.clone().addScaledVector(d, len / 5);
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, radius, 12, false), m));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(radius * rnd(2.3, 3.4), 28, 20), m);
  bulb.position.copy(p);
  g.add(bulb);
  if (depth > 0) {
    const k = 1 + Math.floor(rnd(2.4));
    for (let i = 0; i < k; i++) branch(g, m, p, d.clone().add(rv(1.2)), len * 0.68, radius * 0.72, depth - 1);
  }
}
export function makeBranchForm(color, { arms = 6, len = 3.2, radius = 0.24, depth = 2 } = {}) {
  const g = new THREE.Group(), m = mat(color);
  g.add(new THREE.Mesh(new THREE.SphereGeometry(radius * 2.6, 28, 20), m));
  for (let i = 0; i < arms; i++) branch(g, m, new V3(), rv(1).normalize(), len, radius, depth);
  return g;
}

export function makeSpiky(color, { spikes = 110, r = 1, len = 2.4, tip = 0.1, tipColor = 0xfff2f8 } = {}) {
  const g = new THREE.Group(), m = mat(color);
  const mt = mat(tipColor, { emissive: new THREE.Color(tipColor).multiplyScalar(0.25) });
  g.add(new THREE.Mesh(new THREE.SphereGeometry(r, 36, 26), m));
  const cyl = new THREE.CylinderGeometry(0.018, 0.06, len, 6, 1); cyl.translate(0, len / 2, 0);
  const im = new THREE.InstancedMesh(cyl, m, spikes);
  const it = new THREE.InstancedMesh(new THREE.SphereGeometry(tip, 10, 8), mt, spikes);
  const o = new THREE.Object3D(), up = new V3(0, 1, 0), dir = new V3();
  const phi = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < spikes; i++) {
    const y = 1 - (i / (spikes - 1)) * 2, rr = Math.sqrt(1 - y * y), th = phi * i;
    dir.set(Math.cos(th) * rr, y, Math.sin(th) * rr);
    const L = len * rnd(0.6, 1.25);
    o.position.copy(dir).multiplyScalar(r * 0.9);
    o.quaternion.setFromUnitVectors(up, dir);
    o.scale.set(1, L / len, 1); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
    o.scale.set(1, 1, 1); o.position.copy(dir).multiplyScalar(r * 0.9 + L); o.updateMatrix(); it.setMatrixAt(i, o.matrix);
  }
  g.add(im, it);
  return g;
}

export function makeBeads(color, { count = 28, r = 0.46, len = 10, wobble = 0.6 } = {}) {
  const g = new THREE.Group(), m = mat(color);
  const pts = []; let p = new V3(-len / 2, 0, 0), d = new V3(1, 0, 0);
  for (let i = 0; i < 7; i++) {
    pts.push(p.clone());
    d.add(new V3(0, rnd(-wobble, wobble), rnd(-wobble, wobble))).normalize();
    p = p.clone().addScaledVector(d, len / 6);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const im = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 22, 16), m, count);
  const o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    o.position.copy(curve.getPoint(i / (count - 1)));
    o.scale.setScalar(r * rnd(0.7, 1.3)); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
  }
  g.add(im);
  return g;
}

export function makeCluster(color, { count = 44, R = 2.6, r = 0.8, accent } = {}) {
  const g = new THREE.Group(), m = mat(color);
  const im = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 26, 20), m, count);
  const o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    o.position.copy(rv(1).normalize().multiplyScalar(R * Math.cbrt(rnd())));
    o.scale.setScalar(r * rnd(0.45, 1.35)); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
  }
  g.add(im);
  if (accent) {                         // a few translucent amber bubbles hiding in the pack
    const ma = mat(accent, { transparent: true, opacity: 0.55, roughness: 0.15 });
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(r * rnd(1.2, 2), 26, 20), ma);
      s.position.copy(rv(1).normalize().multiplyScalar(R * 0.8)); g.add(s);
    }
  }
  return g;
}

const PALETTE = [0xff4fa0, 0x7c5cff, 0x4fd0ff, 0xff8ad0, 0x59e0c8, 0xf3ecff, 0xd24cff];
export function makeField() {
  const g = new THREE.Group();
  for (let i = 0; i < 30; i++) {
    const c = PALETTE[Math.floor(rnd(PALETTE.length))];
    const k = Math.floor(rnd(4));
    const o = k === 0 ? makeSpiky(c, { spikes: 50, r: 0.22, len: 0.9, tip: 0.05 })
      : k === 1 ? makeBranchForm(c, { arms: 3, len: 1.1, radius: 0.07, depth: 1 })
      : k === 2 ? makeBeads(c, { count: 10, r: 0.14, len: 2.2 })
      : makeCluster(c, { count: 14, R: 0.6, r: 0.22 });
    o.position.set(rnd(-8, 8), rnd(-4.5, 4.5), rnd(-5, 3));
    o.rotation.set(rnd(6.3), rnd(6.3), rnd(6.3));
    g.add(o);
  }
  return g;
}

/* ───────── scene list (matches the 30 s timeline in app.js) ───────── */
export const SCENES = [
  { build: () => makeField(), dist: 10.5, spin: 0.03 },
  { build: () => { const g = new THREE.Group(); g.add(makeBeads(0xff3f9a, { count: 30, r: 0.5, len: 11 })); const s = makeSpiky(0xffd2ea, { spikes: 120, r: 0.9, len: 2.6 }); s.position.set(3.2, -1.2, 0.5); g.add(s); const b = makeBranchForm(0x4f9cff, { arms: 3, len: 1.6, radius: 0.1, depth: 1 }); b.position.set(-3.5, 1.4, -1); g.add(b); return g; }, dist: 11, spin: 0.08 },
  { build: () => { const g = new THREE.Group(); g.add(makeBeads(0xff3f9a, { count: 30, r: 0.5, len: 11 })); const s = makeSpiky(0xffd2ea, { spikes: 120, r: 0.9, len: 2.6 }); s.position.set(3.2, -1.2, 0.5); g.add(s); const b = makeBranchForm(0x4f9cff, { arms: 3, len: 1.6, radius: 0.1, depth: 1 }); b.position.set(-3.5, 1.4, -1); g.add(b); return g; }, dist: 10.5, spin: 0.08 },
  { build: () => makeBranchForm(0xb24cff, { arms: 9, len: 2.4, radius: 0.2, depth: 1 }), dist: 11.5, spin: 0.12 },
  { build: () => { const g = new THREE.Group(); g.add(makeBeads(0xe8c9a0, { count: 24, r: 0.55, len: 10, wobble: 0.5 })); const c = makeCluster(0xff3fd0, { count: 30, R: 1.4, r: 0.45 }); c.position.set(1.5, 1.2, 1.5); g.add(c); const b = makeBranchForm(0x4f9cff, { arms: 4, len: 2, radius: 0.12, depth: 1 }); b.position.set(-4, 2, -2); g.add(b); return g; }, dist: 11, spin: 0.07 },
  { build: () => makeBranchForm(0x5a6cff, { arms: 6, len: 2.6, radius: 0.26, depth: 2 }), dist: 12.5, spin: 0.1 },
  { build: () => makeCluster(0x37c8ff, { count: 44, R: 2.4, r: 0.75, accent: 0xf0b070 }), dist: 11.5, spin: 0.06 },
  { build: () => makeBranchForm(0x2f7bff, { arms: 5, len: 2.3, radius: 0.24, depth: 2 }), dist: 11.5, spin: 0.1 },
  { build: () => { const g = new THREE.Group(); g.add(makeBranchForm(0x9b5cff, { arms: 7, len: 2.2, radius: 0.24, depth: 1 })); const s = makeSpiky(0x7d3fff, { spikes: 140, r: 1.1, len: 2.8, tipColor: 0xd9c4ff }); s.position.set(-2.8, -2.4, 1); g.add(s); return g; }, dist: 12, spin: 0.09 },
  { build: () => makeCluster(0xff3f8a, { count: 40, R: 2.2, r: 0.75 }), dist: 11, spin: 0.07 },
  { build: () => makeField(), dist: 10.5, spin: 0.03 },
];

/* ───────── stage ───────── */
export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.setClearColor(0x07031a, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0420, 0.038);
  const cam = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  const lensCam = new THREE.PerspectiveCamera(30, 1, 0.05, 100);

  scene.add(new THREE.HemisphereLight(0x9a7cff, 0x24082e, 1.1));
  const key = new THREE.PointLight(0xff5fa8, 220, 60, 1.6); key.position.set(6, 7, 7); scene.add(key);
  const rim = new THREE.PointLight(0x4f9cff, 180, 60, 1.6); rim.position.set(-8, 3, -5); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffffff, 0.9); fill.position.set(2, 4, 8); scene.add(fill);

  // dust
  const N = 900, pos = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) pos[i] = rnd(-14, 14);
  const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)),
    new THREE.PointsMaterial({ color: 0xc8b4ff, size: 0.045, transparent: true, opacity: 0.55, sizeAttenuation: true }));
  scene.add(dust);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, cam));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.7, 0.72);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const cache = new Map();
  let cur = null, prev = null, switchAt = 0, curIdx = -1, dist = 9;
  const get = (i) => { if (!cache.has(i)) { seed = 1000 + i * 97; cache.set(i, SCENES[i].build()); } return cache.get(i); };

  function setScene(i, t) {
    if (i === curIdx) return;
    curIdx = i;
    if (prev) scene.remove(prev);
    prev = cur; cur = get(i); dist = SCENES[i].dist;
    cur.scale.setScalar(0.001);
    scene.add(cur);
    switchAt = t;
  }

  let W = 1, H = 1;
  function resize(w, h) {
    W = Math.max(2, Math.round(w)); H = Math.max(2, Math.round(h));
    renderer.setSize(W, H, false);
    composer.setSize(W, H);
    bloom.resolution.set(W, H);
    cam.aspect = W / H; cam.updateProjectionMatrix();
  }

  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  function render(t, lens) {
    const k = ease((t - switchAt) / 0.9);
    if (cur) { cur.scale.setScalar(0.001 + k * 0.999); cur.rotation.y += SCENES[curIdx].spin * 0.016; cur.rotation.x = Math.sin(t * 0.17) * 0.12; }
    if (prev) { prev.scale.setScalar(Math.max(0.001, 1 - k * 1.4)); if (k >= 1) { scene.remove(prev); prev = null; } }
    dust.rotation.y = t * 0.012;

    const a = t * 0.11;
    cam.position.set(Math.sin(a) * 2.2, 0.6 + Math.sin(t * 0.23) * 0.5, dist + Math.cos(a * 0.7) * 0.6);
    cam.lookAt(0, 0, 0);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    composer.render();

    if (lens) {                                   // close-up inset, drawn into a sub-rectangle of the same canvas
      const [x, y, w, h] = lens;
      lensCam.aspect = w / h; lensCam.updateProjectionMatrix();
      const b = t * 0.3;
      lensCam.position.set(Math.cos(b) * 5.5, 0.8, Math.sin(b) * 5.5);
      lensCam.lookAt(0, 0.2, 0);
      renderer.autoClear = false;
      renderer.setScissorTest(true);
      renderer.setScissor(x, y, w, h); renderer.setViewport(x, y, w, h);
      renderer.setClearColor(0x0b0520, 1);
      renderer.clear(true, true, false);
      renderer.render(scene, lensCam);
      renderer.setScissorTest(false);
      renderer.autoClear = true;
      renderer.setClearColor(0x07031a, 1);
    }
  }
  return { setScene, render, resize };
}
