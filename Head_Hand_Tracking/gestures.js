// gestures.js — 把 tracker 的捏合訊號變成「旋轉 / 縮放 / 選取」事件
//
// 用法：
//   import { createGestures } from './gestures.js';
//   const g = createGestures({
//     onRotate: ({ dx, dy }) => {},            // 單手捏住拖曳：每幀的位移（畫面座標）
//     onZoom:   ({ scale, delta }) => {},      // 雙手都捏住：兩捏合點距離 / 起始距離
//     onSelect: ({ x, y, label }) => {},       // 捏一下就放（快速點擊）：捏合點位置
//     onModeChange: (mode) => {},              // 'idle' | 'rotate' | 'zoom'
//   });
//   每幀呼叫 g.update(tracker.state)
//   g.mode / g.cursor 可讀：cursor 是第一隻手的食指尖（沒捏住時）或捏合點（捏住時）

const TAP_MAX_MS = 280;      // 捏合維持少於這個時間 → 算「點一下」
const TAP_MAX_MOVE = 0.06;   // 且移動少於這個距離（畫面座標 -1..1）
const DEADZONE = 0.002;      // 每幀位移小於這個視為沒動，不送 rotate

export function createGestures(handlers = {}) {
  const h = handlers;
  const g = {
    mode: 'idle',
    cursor: null,           // { x, y, pinching, label } | null
    pinchCount: 0,
    update,
  };

  // 單手拖曳的狀態
  let drag = null;   // { label, sx, sy, lx, ly, t0, moved }
  // 雙手縮放的狀態
  let zoom = null;   // { d0 }

  function setMode(m) {
    if (g.mode === m) return;
    g.mode = m;
    h.onModeChange && h.onModeChange(m);
  }

  function update(state) {
    const hands = state.hands || [];
    const pinched = hands.filter((hd) => hd.pinch.active);
    g.pinchCount = pinched.length;

    // 游標：優先用正在捏的手，否則第一隻手的食指
    if (pinched.length) {
      const p = pinched[0];
      g.cursor = { x: p.pinch.x, y: p.pinch.y, pinching: true, label: p.label };
    } else if (hands.length) {
      const p = hands[0];
      g.cursor = { x: p.index.x, y: p.index.y, pinching: false, label: p.label };
    } else {
      g.cursor = null;
    }

    // ---- 雙手捏住 → 縮放 ----
    if (pinched.length >= 2) {
      const a = pinched[0].pinch, b = pinched[1].pinch;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (!zoom) { zoom = { d0: Math.max(d, 1e-3), last: d }; drag = null; setMode('zoom'); }
      const scale = d / zoom.d0;
      const delta = d - zoom.last;
      zoom.last = d;
      h.onZoom && h.onZoom({ scale, delta, distance: d });
      return;
    }
    if (zoom) { zoom = null; setMode('idle'); }

    // ---- 單手捏住 → 拖曳旋轉；快速放開 → 選取 ----
    if (pinched.length === 1) {
      const p = pinched[0];
      const now = performance.now();
      if (!drag || drag.label !== p.label) {
        drag = { label: p.label, sx: p.pinch.x, sy: p.pinch.y, lx: p.pinch.x, ly: p.pinch.y, t0: now, moved: 0 };
        setMode('rotate');
        return;
      }
      const dx = p.pinch.x - drag.lx, dy = p.pinch.y - drag.ly;
      drag.lx = p.pinch.x; drag.ly = p.pinch.y;
      drag.moved = Math.max(drag.moved, Math.hypot(p.pinch.x - drag.sx, p.pinch.y - drag.sy));
      if (Math.abs(dx) > DEADZONE || Math.abs(dy) > DEADZONE) h.onRotate && h.onRotate({ dx, dy, x: p.pinch.x, y: p.pinch.y });
      return;
    }

    // ---- 放開 ----
    if (drag) {
      const held = performance.now() - drag.t0;
      if (held < TAP_MAX_MS && drag.moved < TAP_MAX_MOVE) {
        h.onSelect && h.onSelect({ x: drag.sx, y: drag.sy, label: drag.label });
      }
      drag = null;
      setMode('idle');
    }
  }

  return g;
}
