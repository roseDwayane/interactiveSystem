/* Stands in for the PersonaPlex server on /api/chat. Never connects to a real one.
   server.py answers a new connection with the single byte 0x00, then sends 0x01 + Opus and
   0x02 + UTF-8 text; the browser sends 0x01 + Opus. The client drops a connection that has been
   silent for 10 s, so this mock also sends the protocol's ping (0x06), which server.py does not. */
import type { Page, WebSocketRoute } from "@playwright/test";
import { isAppPath } from "./site";

const PING_MS = 2000;

export type ChatConnection = {
  textPrompt: string;
  audioFrames: number;
  otherFrames: number;
  open: boolean;
};

export class MockChat {
  readonly connections: ChatConnection[] = [];
  private current: WebSocketRoute | null = null;
  private attempts = 0;
  private acceptHeld = () => {};

  /** With `holdFirst`, the first attempt to connect is left unanswered, and is not in
      `connections`, until `release`. Playwright opens a socket only after its handler has finished. */
  static async install(page: Page, { holdFirst = false } = {}): Promise<MockChat> {
    const chat = new MockChat();
    await page.routeWebSocket((url) => isAppPath(url, "/api/chat"), (ws) => {
      if (holdFirst && chat.attempts++ === 0) {
        return new Promise<void>((finish) => { chat.acceptHeld = () => { chat.accept(ws); finish(); }; });
      }
      return chat.accept(ws);
    });
    return chat;
  }

  /** Accept the attempt that was held. */
  release() { this.acceptHeld(); }

  private accept(ws: WebSocketRoute) {
    const connection: ChatConnection = {
      textPrompt: new URL(ws.url()).searchParams.get("text_prompt") ?? "",
      audioFrames: 0,
      otherFrames: 0,
      open: true,
    };
    this.connections.push(connection);
    this.current = ws;
    ws.onMessage((message) => {
      if (typeof message !== "string" && message[0] === 0x01) connection.audioFrames++;
      else connection.otherFrames++;
    });
    const ping = setInterval(() => ws.send(Buffer.from([0x06])), PING_MS);
    // Playwright leaves a close that has a handler unfinished: without ws.close() the page would
    // never get its close event. Closing calls this handler once more, which is harmless.
    ws.onClose((code, reason) => {
      connection.open = false;
      clearInterval(ping);
      void ws.close({ code, reason });
    });
    ws.send(Buffer.from([0x00]));
  }

  /** The server ends the conversation. */
  async end() {
    if (!this.current) throw new Error("no /api/chat connection");
    this.connections[this.connections.length - 1].open = false;
    await this.current.close();
  }

  /** Text the model says. Wait until the page shows `Disconnect` first. */
  say(text: string) {
    if (!this.current) throw new Error("no /api/chat connection");
    this.current.send(Buffer.concat([Buffer.from([0x02]), Buffer.from(text, "utf8")]));
  }

  get prompts() { return this.connections.map((c) => c.textPrompt); }
}
