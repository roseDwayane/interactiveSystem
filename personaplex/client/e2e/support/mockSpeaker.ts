/* Stands in for speaker_service.py on /api/speaker and /api/speakers. Messages are built from
   the samples pytest checks against the real service. Every `speaker` message has its own seq
   within its conversation, as in the real service.

   A test scripts its conversations itself: nothing here follows /api/chat, so the number of
   messages does not depend on when, or whether, the page reconnects.

   For "there is no speaker service", do not install this mock: Playwright opens every routed
   socket, while the real situation is a socket that never opens. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page, WebSocketRoute } from "@playwright/test";
import { settle, socketCounts } from "./browser";
import { isAppPath } from "./site";

type Message = Record<string, unknown>;
type SampleName = "status" | "recognised" | "unrecognised" | "quiet" | "noProfiles" | "conversationEnd";

const samples = (JSON.parse(readFileSync(
  fileURLToPath(new URL("../../../personaplex_mlx/tests/fixtures/speaker_messages.json", import.meta.url)), "utf8",
)) as { messages: Record<SampleName, Message> }).messages;

export class MockSpeaker {
  private sockets = new Set<WebSocketRoute>();
  private sent = 0;
  private seq = 0;
  private conversation = 1;
  private results = 0;

  /** The service sends its latest result again to each new subscriber, after `status`, until the
      conversation ends. */
  private last: Message | null = null;

  private constructor(private page: Page, private profiles: string[]) {}

  /** `staleResult` is from a conversation that has ended, which the service no longer sends. */
  static async install(page: Page, options: { profiles: string[]; staleResult?: { name: string; score: number } }) {
    const mock = new MockSpeaker(page, [...options.profiles]);
    if (options.staleResult) mock.last = mock.named(options.staleResult.name, options.staleResult.score);
    await page.route((url) => isAppPath(url, "/api/speakers"), (route) => route.fulfill({
      json: { ready: true, profiles: mock.profiles.map((name) => ({ name, seconds: 10, enrolled_at: "2026-01-01 00:00" })) },
    }));
    await page.routeWebSocket((url) => isAppPath(url, "/api/speaker"), (ws) => mock.accept(ws));
    return mock;
  }

  private accept(ws: WebSocketRoute) {
    this.sockets.add(ws);
    ws.onClose((code, reason) => {
      this.sockets.delete(ws);
      void ws.close({ code, reason }); // without this the page never gets its close event
    });
    this.transmit(ws, this.status());
    if (this.last) this.transmit(ws, this.last);
  }

  private status(): Message { return { ...samples.status, profiles: this.profiles }; }

  /** A new result: its own seq, and a later time than any before it. */
  private stamp(message: Message): Message {
    const t = (samples.recognised.t as number) + 0.5 * this.results++;
    return { ...message, t, conversationId: `conversation-${this.conversation}`, seq: ++this.seq };
  }

  private named(name: string, score: number): Message {
    return this.stamp({ ...samples.recognised, speaker: name, score, best: name, scores: { [name]: score } });
  }

  private transmit(ws: WebSocketRoute, message: Message) {
    this.sent++;
    ws.send(JSON.stringify(message));
  }

  private async broadcast(message: Message) {
    if (this.sockets.size === 0) throw new Error("no /api/speaker connection");
    this.sockets.forEach((ws) => this.transmit(ws, message));
    await this.delivered();
  }

  /** Wait until the page has received every message sent so far and drawn the result. */
  async delivered() {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const received = (await socketCounts(this.page, "/api/speaker")).reduce((n, c) => n + c.received, 0);
      if (received === this.sent && this.sent > 0) break;
      if (Date.now() > deadline) throw new Error(`speaker messages: sent ${this.sent}, received ${received}`);
      await this.page.waitForTimeout(20);
    }
    await settle(this.page);
  }

  /** A new conversation: its results get a new conversationId and seq restarts at 1. */
  startConversation() { this.conversation++; this.seq = 0; }

  setProfiles(profiles: string[]) { this.profiles = [...profiles]; return this.broadcast(this.status()); }

  hear(name: string, score: number) {
    this.last = this.named(name, score);
    return this.broadcast(this.last);
  }

  /** The closest match is `name`, but the score is below the service's threshold. */
  hearUnsure(name: string, score: number) {
    this.last = this.stamp({ ...samples.unrecognised, score, best: name, scores: { [name]: score } });
    return this.broadcast(this.last);
  }

  send(sample: Exclude<SampleName, "status" | "recognised">) {
    const message = this.stamp(samples[sample]);
    this.last = sample === "conversationEnd" ? null : message;
    return this.broadcast(message);
  }
}
