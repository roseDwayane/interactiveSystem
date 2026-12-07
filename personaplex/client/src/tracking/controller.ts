/* Camera input for the whole shell: head pose → parallax, pinch gestures → per-mode actions,
   open-hand swipes → navigation. One tracker instance lives for the whole page.

   Gesture vocabulary (same in every mode, meaning depends on the mode):
     head moves            parallax / the particle head looks at you
     pinch + drag          Embodied: rotate the head · World: drag the carousel
     open hand swipe ←/→   World: previous / next card · Assistant: previous / next stage · Embodied: enter World
     pinch tap             Embodied: enter World · World: open the focused card ·
                           Assistant: on a cell, open its page; elsewhere pause / resume
     two-hand pinch, pull apart   drill in (open)        pull together   back out */
import { createTracker, type Tracker, type TrackerState } from "./tracker";
import { createGestures } from "./gestures";
import { headPose, sceneControls } from "../nexus/pose";
import { nexusBus } from "../nexus/bus";
import type { Intent } from "../nexus/types";

const SWIPE_DIST = 0.32;      // screen units (-1..1) within SWIPE_MS
const SWIPE_MS = 350;
const SWIPE_COOLDOWN = 750;
const DRAG_STEP = 0.24;       // pinch-drag distance per card
const ZOOM_IN = 1.45, ZOOM_OUT = 0.68;

let tracker: Tracker | null = null;
let starting = false;
const video = Object.assign(document.createElement("video"), { playsInline: true, muted: true });

const emit = (i: Intent) => nexusBus.emitIntent(i, "gesture");

let dragAcc = 0, lastNav = 0, zoomScale = 1;
const swipeHist: { t: number; x: number }[] = [];

const gestures = createGestures({
  onRotate: ({ dx, dy }) => {
    const mode = nexusBus.get().mode;
    if (mode === "embodied") sceneControls.embodied?.rotate?.(dx, dy);
    else if (mode === "world") {
      dragAcc += dx;
      const now = performance.now();
      if (Math.abs(dragAcc) > DRAG_STEP && now - lastNav > 300) {
        emit({ kind: dragAcc < 0 ? "next" : "prev" });
        dragAcc = 0; lastNav = now;
      }
    }
  },
  onZoom: ({ scale }) => {
    zoomScale = scale;
    if (nexusBus.get().mode === "embodied") sceneControls.embodied?.scale?.(scale);
  },
  onSelect: () => {
    const mode = nexusBus.get().mode;
    if (mode !== "assistant") return emit({ kind: "open" });
    // on a cell that has a page, the tap opens it; anywhere else the shell toggles pause/resume
    const page = cellUnderCursor();
    emit(page ? { kind: "open", page } : { kind: "pause" });
  },
  onModeChange: (m, prev) => {
    if (m === "idle" && prev === "zoom") {
      if (zoomScale > ZOOM_IN) emit({ kind: "open" });
      else if (zoomScale < ZOOM_OUT) emit({ kind: "back" });
      zoomScale = 1;
      sceneControls.embodied?.scale?.(1);
    }
    if (m === "idle") dragAcc = 0;
  },
});

function detectSwipe(state: TrackerState) {
  const now = performance.now();
  const hand = state.hands.find((h) => !h.pinch.active);
  if (!hand || state.hands.some((h) => h.pinch.active)) { swipeHist.length = 0; return; }
  swipeHist.push({ t: now, x: hand.index.x });
  while (swipeHist.length && now - swipeHist[0].t > SWIPE_MS) swipeHist.shift();
  if (swipeHist.length < 3 || now - lastNav < SWIPE_COOLDOWN) return;
  const dx = swipeHist[swipeHist.length - 1].x - swipeHist[0].x;
  if (Math.abs(dx) < SWIPE_DIST) return;
  lastNav = now; swipeHist.length = 0;
  const mode = nexusBus.get().mode;
  if (mode === "embodied") emit({ kind: "enter_world" });
  else emit({ kind: dx < 0 ? "next" : "prev" });
}

/** The page of the dashboard cell under the gesture cursor, if any (data-cell, which a dashboard
    sets on each cell that opens a page). The cursor itself takes no pointer events. */
function cellUnderCursor(): string | undefined {
  const c = gestures.cursor;
  if (!c) return undefined;
  const at = document.elementFromPoint(((c.x + 1) / 2) * innerWidth, ((1 - c.y) / 2) * innerHeight);
  return at?.closest<HTMLElement>("[data-cell]")?.dataset.cell;
}

function paintCursor() {
  const el = document.getElementById("gcursor");
  if (!el) return;
  const c = gestures.cursor;
  if (!c) { el.style.opacity = "0"; return; }
  el.style.opacity = "1";
  el.style.transform = `translate(${((c.x + 1) / 2) * innerWidth}px, ${((1 - c.y) / 2) * innerHeight}px) translate(-50%, -50%)`;
  el.classList.toggle("pinch", c.pinching);
}

function onFrame(state: TrackerState) {
  const f = state.face;
  headPose.present = f.present;
  if (f.present) { headPose.x = f.x; headPose.y = f.y; headPose.z = f.z; headPose.yaw = f.yaw; headPose.pitch = f.pitch; }
  headPose.t = state.ts;
  gestures.update(state);
  detectSwipe(state);
  paintCursor();
}

export const trackingController = {
  video,
  get running() { return !!tracker; },
  get fps() { return tracker?.state.fps ?? 0; },
  async start() {
    if (tracker || starting) return;
    starting = true;
    nexusBus.setInputs({ camera: "loading", cameraRequested: true });
    try {
      const t = await createTracker({ video, onFrame, onStatus: (s) => nexusBus.log("CAM", s.toUpperCase()) });
      await t.start();
      tracker = t;
      nexusBus.setInputs({ camera: "on" });
    } catch (err) {
      console.error("tracking failed", err);
      nexusBus.setInputs({ camera: "error" });
      nexusBus.log("CAM", `FAILED · ${(err as Error).name ?? err}`, true);
    } finally {
      starting = false;
    }
  },
  stop() {
    tracker?.stop();
    tracker = null;
    headPose.present = false;
    nexusBus.setInputs({ camera: "off", cameraRequested: false });
    const el = document.getElementById("gcursor"); if (el) el.style.opacity = "0";
  },
};
