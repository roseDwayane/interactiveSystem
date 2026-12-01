/* For recording how the page waits for the speaker service: a service that acts only when told to,
   and a page clock that moves only when told to and lists what happened to the waiting timer. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import { nexusState } from "./app";
import { socketCounts } from "./browser";
import { isAppPath } from "./site";

const WAIT_MS = 6000;
const SILENCE_MS = 10_000;   // the page closes a conversation that stays silent for longer

type Status = { ready: boolean; profiles: string[] };

const samples = (JSON.parse(readFileSync(
  fileURLToPath(new URL("../../../personaplex_mlx/tests/fixtures/speaker_messages.json", import.meta.url)), "utf8",
)) as { messages: { status: object; recognised: { t: number }; quiet: object } }).messages;

/** MockSpeaker answers at once, is always ready and never closes. This service leaves every attempt
    to connect unanswered until `open` or `refuse`: Playwright opens a socket only after its handler
    has finished. Its messages have the same fields as MockSpeaker's, all from one conversation. */
export class HeldSpeaker {
  private attempt: { ws: WebSocketRoute; finish: () => void } | null = null;
  private socket: WebSocketRoute | null = null;
  private current: Status | null = null;
  private seq = 0;
  private last: object | null = null;

  private constructor(private page: Page) {}

  static async install(page: Page): Promise<HeldSpeaker> {
    const held = new HeldSpeaker(page);
    await page.routeWebSocket((url) => isAppPath(url, "/api/speaker"),
      (ws) => new Promise<void>((finish) => { held.attempt = { ws, finish }; }));
    // the home page asks here; before the first status, the static server answers 404
    await page.route((url) => isAppPath(url, "/api/speakers"), (route) => (held.current
      ? route.fulfill({ json: { ready: held.current.ready, profiles: held.current.profiles.map((name) => ({ name })) } })
      : route.fallback()));
    return held;
  }

  /** The newest socket. The page only makes another after this one has closed. */
  private async newest() {
    const counts = await socketCounts(this.page, "/api/speaker");
    return counts[counts.length - 1];
  }

  private async unanswered() {
    await expect.poll(() => this.attempt !== null, { message: "the page must try to connect" }).toBe(true);
    const attempt = this.attempt!;
    this.attempt = null;
    expect(await this.newest(), "the attempt must still be unanswered").toMatchObject({ opened: 0, closed: 0 });
    return attempt;
  }

  /** Accept the connection, but send nothing yet. */
  async open() {
    const { ws, finish } = await this.unanswered();
    this.socket = ws;
    finish();
    await expect.poll(() => this.newest()).toMatchObject({ opened: 1, received: 0, closed: 0 });
  }

  /** Close the connection before it opens. */
  async refuse() {
    const { ws, finish } = await this.unanswered();
    await ws.close();
    finish();
    await expect.poll(() => this.newest()).toMatchObject({ opened: 0, closed: 1 });
  }

  async close() {
    await this.socket!.close();
    this.socket = null;
    await expect.poll(() => this.newest()).toMatchObject({ opened: 1, closed: 1 });
  }

  status(status: Status) {
    this.current = status;
    return this.send({ ...samples.status, ...status });
  }

  hear(name: string, score: number) {
    return this.result({ ...samples.recognised, speaker: name, score, best: name, scores: { [name]: score } });
  }

  /** A result that names nobody. */
  quiet() { return this.result(samples.quiet); }

  /** Send the latest result again, as the service does for each new connection. */
  again() { return this.send(this.last!); }

  /** The service sent some results while this page was not connected. */
  missed(count: number) { this.seq += count; }

  /** A new result: its own seq, and a later time than any before it. */
  private result(message: object) {
    const t = samples.recognised.t + 0.5 * this.seq++;
    this.last = { ...message, t, conversationId: "conversation-1", seq: this.seq };
    return this.send(this.last);
  }

  /** Returns once the page has received the message. */
  private async send(message: object) {
    const { received } = await this.newest();
    this.socket!.send(JSON.stringify(message));
    await expect.poll(async () => (await this.newest()).received).toBe(received + 1);
  }
}

type Step = { what: "starts" | "is cancelled" | "ends"; at: number };
type ClockWindow = typeof window & { __e2eWaits: Step[] };

/** Install it before the page loads and stop it before START. Animation frames stop as well, so
    settle(), and everything that calls it, only works again after `resume`. */
export class StoppedClock {
  private stoppedAt = 0;
  private silent = 0;
  private reported = 0;

  private constructor(private page: Page) {}

  static async install(page: Page): Promise<StoppedClock> {
    await page.clock.install();
    // This has to wrap the clock's timers. If the clock replaced it instead, nothing would be
    // listed, and every test that expects a timer would fail.
    await page.addInitScript((wait) => {
      const steps: Step[] = [];
      (window as ClockWindow).__e2eWaits = steps;
      const note = (what: Step["what"]) => { steps.push({ what, at: Date.now() }); };
      const set = window.setTimeout.bind(window), clear = window.clearTimeout.bind(window);
      const running = new Set<number>();
      window.setTimeout = ((callback: TimerHandler, ms?: number, ...args: unknown[]) => {
        if (ms !== wait || typeof callback !== "function") return set(callback, ms, ...args);
        const id = set(() => { running.delete(id); note("ends"); callback(...args); }, ms);
        running.add(id);
        note("starts");
        return id;
      }) as typeof window.setTimeout;
      // clearing a timer that has already ended does nothing, so it is not listed
      window.clearTimeout = ((id?: number) => {
        if (id !== undefined && running.delete(id)) note("is cancelled");
        clear(id);
      }) as typeof window.clearTimeout;
    }, WAIT_MS);
    return new StoppedClock(page);
  }

  async stop() {
    // It can only stop at a time that has not passed yet when the call reaches the page, which can
    // take more than a second on a busy machine. Times are counted from here, so 30 s changes none.
    await this.page.clock.pauseAt(await this.page.evaluate(() => Date.now()) + 30_000);
    this.stoppedAt = await this.page.evaluate(() => Date.now());
  }

  async resume() {
    await this.nextPing();
    await this.page.clock.resume();
  }

  /** Move the clock forward. Every timer that is due runs once, at the new time. */
  async pass(ms: number) {
    if (this.silent + ms >= SILENCE_MS) await this.nextPing();
    await this.page.clock.fastForward(ms);
    this.silent += ms;
  }

  /** The mock still pings in real time, and the page notes when by its own clock. */
  private async nextPing() {
    const received = async () => (await socketCounts(this.page, "/api/chat")).reduce((n, c) => n + c.received, 0);
    const before = await received();
    if (before > 0) await expect.poll(received, { message: "pings must still arrive" }).toBeGreaterThan(before);
    this.silent = 0;
  }

  /** The identity, then everything that has happened to a 6000 ms timer since the last call. Times
      are by the page's clock, counted from when it was stopped. */
  async seen(): Promise<string[]> {
    const steps = await this.page.evaluate(() => (window as ClockWindow).__e2eWaits);
    const added = steps.slice(this.reported);
    this.reported = steps.length;
    return [(await nexusState(this.page)).identity.status, ...added.map(({ what, at }) => `${what} at ${at - this.stoppedAt}`)];
  }
}
