/* The SYSTEM card's dashboard (Story 9, UC-9): NEXUS's own state on this computer, read through
   SystemStatusReader. It never reads the shell's stores itself. It reads when it is shown, every
   second while it is shown and not paused, and at once when it resumes. Next and prev move the
   selection between the four values. A read that throws, or gives anything but four words, shows
   that the data is unavailable and no values (UC-9 EF-1). After dispose it does nothing. */
import type { Dashboard, DashHeader, SystemStatus, SystemStatusReader } from "../types";
import "./system.css";

const EVERY_MS = 1000;
const ITEMS: { key: keyof SystemStatus; label: string }[] = [
  { key: "mode", label: "模式 · MODE" },
  { key: "camera", label: "鏡頭 · CAMERA" },
  { key: "speech", label: "語音辨識 · SPEECH" },
  { key: "connection", label: "連線 · VOICE LINK" },
];

const TEMPLATE = `
<div class="sys">
  <header>
    <div class="sys-eyebrow" data-h="eyebrow"></div>
    <h1 data-h="title"></h1>
    <div class="sys-sub" data-h="sub"></div>
    <div class="sys-source" data-el="source">資料來源：NEXUS 本機狀態</div>
  </header>
  <div class="sys-state"><span data-el="rot">ROTATING</span><span data-el="updates">每秒更新</span></div>
  <ol class="sys-items" data-el="items">
    ${ITEMS.map(({ key, label }) => `<li data-item="${key}"><span>${label}</span><b data-value="${key}">—</b></li>`).join("")}
  </ol>
  <div class="sys-error" data-el="error" hidden>資料無法使用</div>
  <footer>NEXUS 本機狀態 · 不連接外部服務</footer>
</div>`;

export function createSystemDashboard(root: HTMLElement, { systemStatus }: { systemStatus: SystemStatusReader }): Dashboard {
  root.innerHTML = TEMPLATE;
  const $ = (name: string) => root.querySelector(`[data-el="${name}"]`) as HTMLElement;
  const values = new Map(ITEMS.map(({ key }) => [key, root.querySelector(`[data-value="${key}"]`) as HTMLElement]));
  const rows = [...root.querySelectorAll<HTMLElement>("[data-item]")];
  let active = false, paused = false, selected = 0, timer: number | undefined, disposed = false;

  /** The four values to show, or null when the status cannot be read or is not what it should be. */
  function readValues(): string[] | null {
    try {
      const status: Partial<Record<keyof SystemStatus, unknown>> | null = systemStatus.read();
      const shown = ITEMS.map(({ key }) => status?.[key]);
      return shown.every((value) => typeof value === "string" && /^[a-z]+$/.test(value)) ? (shown as string[]) : null;
    } catch {
      return null;
    }
  }
  function read() {
    const shown = readValues();
    $("error").hidden = shown !== null;
    ITEMS.forEach(({ key }, i) => { values.get(key)!.textContent = shown ? shown[i].toUpperCase() : "—"; });
  }
  const select = (index: number) => {
    selected = (index + ITEMS.length) % ITEMS.length;
    rows.forEach((row, i) => { row.classList.toggle("selected", i === selected); row.toggleAttribute("aria-current", i === selected); });
  };
  const stop = () => { if (timer !== undefined) { clearInterval(timer); timer = undefined; } };
  const start = () => { stop(); if (active && !paused) { read(); timer = window.setInterval(read, EVERY_MS); } };
  const showPaused = () => {
    $("rot").textContent = paused ? "PAUSED" : "ROTATING";
    $("updates").textContent = paused ? "已暫停更新" : "每秒更新";
  };
  select(0);

  const api: Dashboard = {
    get paused() { return paused; },
    // like the other dashboards, it runs again each time it is shown
    setActive(on) {
      if (disposed || on === active) return;
      active = on;
      root.classList.toggle("active", on);
      if (on) { paused = false; showPaused(); start(); } else stop();
    },
    pause() { if (!disposed && !paused) { paused = true; stop(); showPaused(); } },
    resume() { if (!disposed && paused) { paused = false; showPaused(); start(); } },
    togglePause() { if (paused) api.resume(); else api.pause(); return paused; },
    next() { if (!disposed) select(selected + 1); },
    prev() { if (!disposed) select(selected - 1); },
    setHeader(h: DashHeader) {
      for (const [key, value] of Object.entries(h)) {
        const target = root.querySelector(`[data-h="${key}"]`);
        if (target && value !== undefined) target.innerHTML = value;
      }
    },
    dispose() { api.setActive(false); disposed = true; root.innerHTML = ""; },
  };
  return api;
}
