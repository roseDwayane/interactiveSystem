/* Pinch signals → rotate / zoom / select events (port of Head_Hand_Tracking/gestures.js). */
import type { Intent } from "../nexus/types";
import type { TrackerState } from "./tracker";

const TAP_MAX_MS = 280;
const TAP_MAX_MOVE = 0.06;
const DEADZONE = 0.002;

export type GestureMode = "idle" | "rotate" | "zoom";
export type GestureHandlers = {
  onRotate?: (e: { dx: number; dy: number; x: number; y: number }) => void;
  onZoom?: (e: { scale: number; delta: number; distance: number }) => void;
  onSelect?: (e: { x: number; y: number; label: string }) => void;
  onModeChange?: (mode: GestureMode, prev: GestureMode) => void;
};
export type Cursor = { x: number; y: number; pinching: boolean; label: string } | null;

export function createGestures(h: GestureHandlers = {}) {
  const g = { mode: "idle" as GestureMode, cursor: null as Cursor, pinchCount: 0, update };
  let drag: { label: string; sx: number; sy: number; lx: number; ly: number; t0: number; moved: number } | null = null;
  let zoom: { d0: number; last: number } | null = null;

  function setMode(m: GestureMode) {
    if (g.mode === m) return;
    const prev = g.mode; g.mode = m;
    h.onModeChange?.(m, prev);
  }

  function update(state: TrackerState) {
    const hands = state.hands || [];
    const pinched = hands.filter((hd) => hd.pinch.active);
    g.pinchCount = pinched.length;

    if (pinched.length) { const p = pinched[0]; g.cursor = { x: p.pinch.x, y: p.pinch.y, pinching: true, label: p.label }; }
    else if (hands.length) { const p = hands[0]; g.cursor = { x: p.index.x, y: p.index.y, pinching: false, label: p.label }; }
    else g.cursor = null;

    if (pinched.length >= 2) {
      const a = pinched[0].pinch, b = pinched[1].pinch;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (!zoom) { zoom = { d0: Math.max(d, 1e-3), last: d }; drag = null; setMode("zoom"); }
      const scale = d / zoom.d0, delta = d - zoom.last;
      zoom.last = d;
      h.onZoom?.({ scale, delta, distance: d });
      return;
    }
    if (zoom) { zoom = null; setMode("idle"); }

    if (pinched.length === 1) {
      const p = pinched[0], now = performance.now();
      if (!drag || drag.label !== p.label) {
        drag = { label: p.label, sx: p.pinch.x, sy: p.pinch.y, lx: p.pinch.x, ly: p.pinch.y, t0: now, moved: 0 };
        setMode("rotate");
        return;
      }
      const dx = p.pinch.x - drag.lx, dy = p.pinch.y - drag.ly;
      drag.lx = p.pinch.x; drag.ly = p.pinch.y;
      drag.moved = Math.max(drag.moved, Math.hypot(p.pinch.x - drag.sx, p.pinch.y - drag.sy));
      if (Math.abs(dx) > DEADZONE || Math.abs(dy) > DEADZONE) h.onRotate?.({ dx, dy, x: p.pinch.x, y: p.pinch.y });
      return;
    }

    if (drag) {
      const held = performance.now() - drag.t0;
      if (held < TAP_MAX_MS && drag.moved < TAP_MAX_MOVE) h.onSelect?.({ x: drag.sx, y: drag.sy, label: drag.label });
      drag = null;
      setMode("idle");
    }
  }
  return g;
}

/* What a pinch tap means in Assistant, from the element under the place the pinch started: on the
   ✕ or the backdrop of a dashboard's page it closes the page, as a click there does; on a cell that
   has a page (data-cell) it opens that page; anywhere else it pauses or resumes. */
/** Only what the lookup needs, so that a test can pass a stand-in for an element. */
export type Found = { closest(selector: string): { dataset?: { cell?: string } } | null } | null;

export function tapInAssistant(at: Found): Intent {
  if (at?.closest("[data-close]")) return { kind: "back" };
  const page = at?.closest("[data-cell]")?.dataset?.cell;
  return page ? { kind: "open", page } : { kind: "pause" };
}

/** The screen point of a tracker position (−1…1, y up). */
export const onScreen = (x: number, y: number, width: number, height: number) =>
  ({ x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height });
