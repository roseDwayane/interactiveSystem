/* Everything installed before the page loads: saved settings, a fake speech recogniser and
   WebSocket counters. Nothing here replaces product code. */
import type { Page } from "@playwright/test";

export type SocketCount = { path: string; opened: number; received: number; closed: number };

type TestWindow = typeof window & {
  __e2eSockets: SocketCount[];
  __e2eSay: (text: string, isFinal?: boolean) => void;
  __e2eListening: () => number;
};

export async function prepareBrowser(page: Page, options: { speech?: boolean } = {}) {
  await page.addInitScript(({ speech }) => {
    localStorage.setItem("nx_camera", "false");
    localStorage.setItem("nx_speech", speech ? "true" : "false");
    localStorage.setItem("pp_server_url", '""');
    localStorage.setItem("pp_api_key", '""');

    const w = window as unknown as TestWindow;

    /* Count what each socket delivers. Playwright installs its own WebSocket replacement and
       does not promise whether that happens before or after this script, so wrap whichever
       implementation is current each time the page reads `window.WebSocket`. The bundled eruda
       wraps it again on load, so one socket can pass through two of these proxies: count each
       socket object once. */
    const counts: SocketCount[] = [];
    const counted = new WeakSet<WebSocket>();
    w.__e2eSockets = counts;
    const wrapped = new WeakMap<typeof WebSocket, typeof WebSocket>();
    const wrap = (impl: typeof WebSocket) => {
      let proxy = wrapped.get(impl);
      if (!proxy) {
        proxy = new Proxy(impl, {
          construct(target, args: ConstructorParameters<typeof WebSocket>) {
            const socket = new target(...args);
            if (counted.has(socket)) return socket;
            counted.add(socket);
            const count = { path: new URL(String(args[0]), location.href).pathname, opened: 0, received: 0, closed: 0 };
            counts.push(count);
            socket.addEventListener("open", () => { count.opened++; });
            socket.addEventListener("message", () => { count.received++; });
            socket.addEventListener("close", () => { count.closed++; });
            return socket;
          },
        });
        wrapped.set(impl, proxy);
      }
      return proxy;
    };
    let current = window.WebSocket;
    Object.defineProperty(window, "WebSocket", {
      configurable: true,
      get: () => wrap(current),
      set: (impl: typeof WebSocket) => { current = impl; },
    });

    /* A recogniser that only says what a test tells it to; no audio leaves the browser. */
    const active = new Set<FakeRecognition>();
    class FakeRecognition {
      lang = ""; continuous = false; interimResults = false; maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onstart: (() => void) | null = null;
      start() { active.add(this); setTimeout(() => this.onstart?.(), 0); }
      stop() { if (active.delete(this)) setTimeout(() => this.onend?.(), 0); }
      abort() { this.stop(); }
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition, webkitSpeechRecognition: FakeRecognition });
    w.__e2eListening = () => active.size;
    w.__e2eSay = (text, isFinal = true) => {
      const result = { isFinal, 0: { transcript: text, confidence: 1 } };
      active.forEach((r) => r.onresult?.({ resultIndex: 0, results: [result] }));
    };
  }, { speech: options.speech ?? false });
}

export function socketCounts(page: Page, path: string): Promise<SocketCount[]> {
  return page.evaluate((p) => (window as unknown as TestWindow).__e2eSockets.filter((c) => c.path === p), path);
}

/** Let React draw what the last message changed. */
export async function settle(page: Page) {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

/** Say a final sentence into the fake recogniser (needs `prepareBrowser(page, { speech: true })`). */
export function say(page: Page, text: string) {
  return page.evaluate((t) => (window as unknown as TestWindow).__e2eSay(t), text);
}

/** How many fake recognisers are listening. say() reaches only these. */
export function listening(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as TestWindow).__e2eListening());
}

/** The same for text that the recogniser may still change (an interim result). */
export function sayUnfinished(page: Page, text: string) {
  return page.evaluate((t) => (window as unknown as TestWindow).__e2eSay(t, false), text);
}
