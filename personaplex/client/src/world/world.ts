/* World mode: holographic card carousel on a perspective grid floor (port of World_Cards/index.html).
   WebGL layer (grid, dust, light beam, bloom) + CSS3D layer (HTML cards in the same camera).
   Keyboard is handled by the shell; this class only owns wheel / drag / click inside its root. */
import * as THREE from "three";
import { CSS3DRenderer, CSS3DObject } from "three/examples/jsm/renderers/CSS3DRenderer.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { CARDS, type CardData } from "./cardCatalog";
import { cardHTML } from "./cards";
import { headPose } from "../nexus/pose";

const CARD_PX = { w: 320, h: 470 };
const CARD_SCALE = 0.0075;
const SPACING = 3.3, RECEDE = 1.3, TURN = 0.22, VISIBLE = 3;
const CARD_Y = 1.05, FLOOR_Y = -1.25;
const EASE_MAIN = 9, EASE_GHOST = 3.2;
const OPEN_MS = 520;

type Pose = { x: number; y: number; z: number; ry: number; s: number; o: number };
type Item = { data: CardData; el: HTMLDivElement; obj: CSS3DObject; ghostEl: HTMLDivElement; ghost: CSS3DObject; cur: Pose; gcur: Pose; target: Pose };

export type WorldHooks = {
  log: (k: string, v: string, hot?: boolean) => void;
  chips: (list: string[]) => void;
  onOpen: (card: CardData) => void;
  onFocus?: (card: CardData) => void;
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export class WorldScene {
  private scene = new THREE.Scene();
  private cssScene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  private CAM = new THREE.Vector3(0, 1.25, 10.5);
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private cssRenderer: CSS3DRenderer;
  private gridMat: THREE.ShaderMaterial;
  private beamMat: THREE.ShaderMaterial;
  private haloMat: THREE.ShaderMaterial;
  private beam: THREE.Mesh;
  private halo: THREE.Mesh;
  private items: Item[];
  private focused = 2;
  private sweepT = -1;
  private beamX = 0;
  private opening: { at: number; done: boolean } | null = null;
  private active = false;
  private raf = 0;
  private last = performance.now();
  private mouse = { x: 0, y: 0 };
  private wheelAcc = 0; private wheelLock = 0;
  private drag: { x: number; t: number } | null = null;
  private disposed = false;

  constructor(private root: HTMLElement, gl: HTMLCanvasElement, cssEl: HTMLDivElement, private hooks: WorldHooks) {
    this.scene.fog = new THREE.FogExp2(0x02050d, 0.055);
    this.camera.position.copy(this.CAM);
    this.camera.lookAt(0, 0.85, 0);

    this.renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true, alpha: false });
    this.renderer.setClearColor(0x02050d, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.55));
    this.composer.addPass(new OutputPass());
    this.cssRenderer = new CSS3DRenderer({ element: cssEl });

    // floor grid
    this.gridMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uFocus: { value: new THREE.Vector2(0, 0) }, uColor: { value: new THREE.Color(0x4aa8ff) } },
      vertexShader: `varying vec3 vPos; void main(){ vPos = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform vec2 uFocus; uniform vec3 uColor; varying vec3 vPos;
        float gridLine(vec2 p, float step){ vec2 g = abs(fract(p / step - 0.5) - 0.5) / fwidth(p / step); return 1.0 - min(min(g.x, g.y), 1.0); }
        void main(){
          vec2 p = vPos.xz;
          float lines = max(gridLine(p, 0.5) * 0.35, gridLine(p, 2.0) * 0.9);
          float dist = length(p - vec2(0.0, 2.0));
          float fade = exp(-dist * 0.11);
          float ring = smoothstep(0.0, 1.0, 1.0 - abs(fract(dist * 0.12 - uTime * 0.08) - 0.5) * 2.0);
          float focus = exp(-length(p - uFocus) * 0.9);
          vec3 col = uColor * lines * (0.55 + 0.35 * ring) * fade;
          col += uColor * focus * 0.9 * (0.6 + lines);
          col += vec3(1.0, 0.72, 0.4) * focus * 0.22;
          float a = clamp(lines * fade * 0.9 + focus * 0.6, 0.0, 1.0);
          gl_FragColor = vec4(col, a);
        }`,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), this.gridMat);
    floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR_Y;
    this.scene.add(floor);

    // dust
    {
      const N = 1400, pos = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * 40; pos[i * 3 + 1] = Math.random() * 10 - 1.5; pos[i * 3 + 2] = -Math.random() * 30 + 4; }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9fd0ff, size: 0.045, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true })));
    }

    // light beam
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uSweep: { value: -1 }, uBase: { value: 0.0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime, uSweep, uBase; varying vec2 vUv;
        void main(){
          float x = vUv.x - 0.5;
          float core = exp(-x * x * 900.0), halo = exp(-x * x * 60.0);
          float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
          vec3 blue = vec3(0.45, 0.75, 1.0), warm = vec3(1.0, 0.85, 0.6);
          vec3 col = (blue * halo * 0.08 + vec3(1.0) * core * 0.22) * vert * uBase;
          if (uSweep >= 0.0) {
            float y = 1.0 - vUv.y;
            float band = exp(-pow((y - uSweep) * 9.0, 2.0));
            float trail = smoothstep(uSweep, uSweep - 0.5, y) * (1.0 - smoothstep(0.0, 1.2, uSweep)) * 0.5;
            col += (warm * core * 1.1 + blue * halo * 0.35) * (band + trail);
          }
          float flick = 0.9 + 0.1 * sin(uTime * 23.0 + vUv.y * 40.0);
          gl_FragColor = vec4(col * flick, 1.0);
        }`,
    });
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 7.5), this.beamMat);
    this.beam.position.set(0, CARD_Y + 1.0, -0.25);
    this.scene.add(this.beam);

    this.haloMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uInt: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uInt; varying vec2 vUv;
        void main(){ vec2 d = (vUv - 0.5) * vec2(1.0, 0.8); float r = length(d);
          float g = exp(-r * r * 14.0); gl_FragColor = vec4(vec3(0.35, 0.6, 1.0) * g * 0.16 * uInt + vec3(1.0, 0.6, 0.3) * g * g * 0.08 * uInt, 1.0); }`,
    });
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(6, 7), this.haloMat);
    this.halo.position.set(0, CARD_Y, -0.6);
    this.scene.add(this.halo);

    // cards
    this.items = CARDS.map((data, i) => {
      const el = document.createElement("div");
      el.className = "card";
      el.innerHTML = cardHTML(data);
      el.addEventListener("click", () => { if (!this.active) return; if (i !== this.focused) this.focus(i); else this.open(); });
      const obj = new CSS3DObject(el); obj.scale.setScalar(CARD_SCALE);
      const ghostEl = el.cloneNode(true) as HTMLDivElement;
      ghostEl.classList.add("wghost");
      const ghost = new CSS3DObject(ghostEl); ghost.scale.setScalar(CARD_SCALE);
      this.cssScene.add(ghost); this.cssScene.add(obj);
      const st: Pose = { x: 0, y: CARD_Y, z: -6, ry: 0, s: 1, o: 0 };
      return { data, el, obj, ghostEl, ghost, cur: { ...st }, gcur: { ...st }, target: { ...st } };
    });

    root.addEventListener("wheel", this.onWheel, { passive: true });
    root.addEventListener("pointerdown", this.onDown);
    root.addEventListener("pointerup", this.onUp);
    root.addEventListener("pointermove", this.onMove);
    window.addEventListener("resize", this.resize);
    this.resize();
    this.layout();
    hooks.log("WORLD", "DARK LAB");
    hooks.log("TRACK", `${this.items.length} CARDS · WORLD 1 · LIVE`);
    this.focus(this.focused, { quiet: true });
  }

  /* ---- public API ---- */
  get focusedCard() { return this.items[this.focused].data; }
  get count() { return this.items.length; }
  indexOf(title: string) { return this.items.findIndex((it) => it.data.title === title.toUpperCase()); }

  focus(i: number, { quiet = false } = {}) {
    this.opening = null;
    this.focused = (i + this.items.length) % this.items.length;
    this.layout();
    this.sweepT = 0;
    this.beamMat.uniforms.uBase.value = 0;
    const name = this.items[this.focused].data.title;
    if (!quiet) {
      this.hooks.log("WORLD", `FOCUS · ${name}`, true);
      setTimeout(() => this.hooks.log("WORLD", `PRESENTING · ${name}`), 450);
    }
    this.hooks.chips([`FOCUSED ${name}`, `OPENED ${name}`]);
    this.hooks.onFocus?.(this.items[this.focused].data);
  }
  next() { this.focus(this.focused + 1); }
  prev() { this.focus(this.focused - 1); }

  /* Zoom the focused card towards the camera, then hand over to the Assistant view. */
  open() {
    if (this.opening) return;
    const it = this.items[this.focused];
    this.hooks.log("WORLD", `OPEN · ${it.data.title}`, true);
    this.opening = { at: performance.now(), done: false };
    this.items.forEach((o, i) => { if (i !== this.focused) o.target.o = 0; });
    it.target.z = 6.2; it.target.s = 1.9; it.target.y = CARD_Y + 0.2;
    this.beamMat.uniforms.uSweep.value = -1;
  }

  /* Called when World becomes visible again: undo the open animation. */
  setActive(on: boolean) {
    if (on === this.active) return;
    this.active = on;
    this.root.classList.toggle("active", on);
    if (on) {
      this.opening = null;
      this.items.forEach((it) => { it.cur.o = 0; it.gcur.o = 0; it.cur.z = it.gcur.z = -6; });
      this.layout();
      this.sweepT = 0;
      this.last = performance.now();
      this.resize();
      this.raf = requestAnimationFrame(this.frame);
    } else {
      cancelAnimationFrame(this.raf);
    }
  }

  dispose() {
    this.disposed = true;
    this.setActive(false);
    this.root.removeEventListener("wheel", this.onWheel);
    this.root.removeEventListener("pointerdown", this.onDown);
    this.root.removeEventListener("pointerup", this.onUp);
    this.root.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("resize", this.resize);
    this.composer.dispose();
    this.renderer.dispose();
  }

  /* ---- internals ---- */
  private layout() {
    this.items.forEach((it, i) => {
      const d = i - this.focused, ad = Math.abs(d), t = it.target;
      t.x = d * SPACING; t.z = -ad * RECEDE; t.y = CARD_Y - ad * 0.06; t.ry = -d * TURN;
      t.s = ad === 0 ? 1 : 0.88 - ad * 0.04;
      t.o = ad === 0 ? 1 : ad > VISIBLE ? 0 : 0.5 - (ad - 1) * 0.16;
      it.el.classList.toggle("focused", d === 0);
    });
  }

  private onWheel = (e: WheelEvent) => {
    if (!this.active) return;
    const now = performance.now();
    if (now < this.wheelLock) return;
    this.wheelAcc += e.deltaX || e.deltaY;
    if (Math.abs(this.wheelAcc) > 60) { this.focus(this.focused + Math.sign(this.wheelAcc)); this.wheelAcc = 0; this.wheelLock = now + 450; }
  };
  private onDown = (e: PointerEvent) => { this.drag = { x: e.clientX, t: performance.now() }; };
  private onUp = (e: PointerEvent) => {
    if (!this.drag || !this.active) { this.drag = null; return; }
    const dx = e.clientX - this.drag.x;
    if (Math.abs(dx) > 60 && performance.now() - this.drag.t < 600) this.focus(this.focused - Math.sign(dx));
    this.drag = null;
  };
  private onMove = (e: PointerEvent) => { this.mouse.x = (e.clientX / innerWidth) * 2 - 1; this.mouse.y = (e.clientY / innerHeight) * 2 - 1; };

  private resize = () => {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.cssRenderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  private frame = (now: number) => {
    if (this.disposed || !this.active) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    const time = now / 1000;
    const kMain = 1 - Math.exp(-dt * EASE_MAIN), kGhost = 1 - Math.exp(-dt * EASE_GHOST);

    let ghostTotal = 0;
    for (const it of this.items) {
      const { cur, gcur, target } = it;
      for (const key of ["x", "y", "z", "ry", "s", "o"] as const) { cur[key] = lerp(cur[key], target[key], kMain); gcur[key] = lerp(gcur[key], target[key], kGhost); }
      const bob = Math.sin(time * 1.1 + it.data.id.charCodeAt(2)) * 0.02;
      it.obj.position.set(cur.x, cur.y + bob, cur.z); it.obj.rotation.y = cur.ry; it.obj.scale.setScalar(CARD_SCALE * cur.s);
      it.el.style.opacity = cur.o.toFixed(3); it.el.style.visibility = cur.o < 0.01 ? "hidden" : "visible";
      const gap = Math.abs(gcur.x - cur.x) + Math.abs(gcur.z - cur.z) * 0.5 + Math.abs(gcur.ry - cur.ry) * 2;
      const go = gap < 0.012 ? 0 : Math.min(0.55, gap * 1.6) * Math.max(cur.o, target.o);
      ghostTotal += go;
      it.ghost.position.set(gcur.x, gcur.y + bob, gcur.z); it.ghost.rotation.y = gcur.ry; it.ghost.scale.setScalar(CARD_SCALE * gcur.s);
      it.ghostEl.style.opacity = go.toFixed(3); it.ghostEl.style.visibility = go < 0.01 ? "hidden" : "visible";
    }

    if (this.opening && !this.opening.done && now - this.opening.at > OPEN_MS) {
      this.opening.done = true;
      this.hooks.onOpen(this.items[this.focused].data);
    }

    const fx = this.items[this.focused].cur.x;
    this.beamX = lerp(this.beamX, fx, 1 - Math.exp(-dt * 10));
    this.beam.position.x = this.beamX; this.halo.position.x = this.beamX;
    this.gridMat.uniforms.uFocus.value.set(this.beamX, 0);
    if (this.sweepT >= 0) {
      this.sweepT += dt * 1.35;
      this.beamMat.uniforms.uSweep.value = this.sweepT;
      if (this.sweepT > 1.4) { this.sweepT = -1; this.beamMat.uniforms.uSweep.value = -1; }
    }
    this.beamMat.uniforms.uBase.value = lerp(this.beamMat.uniforms.uBase.value, this.opening ? 0 : 1, 1 - Math.exp(-dt * 2.5));
    this.haloMat.uniforms.uInt.value = 0.85 + 0.15 * Math.sin(time * 2.2) + ghostTotal * 0.4;
    this.beamMat.uniforms.uTime.value = time;
    this.gridMat.uniforms.uTime.value = time;

    // parallax: head position when the camera is on, otherwise the mouse
    const px = headPose.present ? headPose.x * 1.3 : this.mouse.x;
    const py = headPose.present ? -headPose.y * 1.3 : this.mouse.y;
    this.camera.position.x = lerp(this.camera.position.x, this.CAM.x + px * 0.45, 0.04);
    this.camera.position.y = lerp(this.camera.position.y, this.CAM.y - py * 0.25, 0.04);
    this.camera.lookAt(this.beamX * 0.15, 0.85, 0);

    this.composer.render();
    this.cssRenderer.render(this.cssScene, this.camera);
  };
}

export const WORLD_CARD_PX = CARD_PX;
