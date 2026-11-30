/* Does anything leave this machine? Requests are checked where Playwright blocks them, and
   sockets are checked in Chromium's own log. */
import { createSocket } from "node:dgram";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test, type Browser, type LaunchOptions, type Page, type Request } from "@playwright/test";
import { openHome, pressStart } from "./support/app";
import { prepareBrowser } from "./support/browser";
import { MockChat } from "./support/mockChat";
import { MockSpeaker } from "./support/mockSpeaker";
import { outside, parseNetLog, readNetLog } from "./support/netLog";
import { blockExternal } from "./support/network";
import { APP_HOST, APP_PORT, HARNESS_HOST } from "./support/site";

const FONTS = ["https://fonts.googleapis.com", "https://fonts.gstatic.com"];

/** From an empty page to a conversation that is sending microphone audio. */
async function runStartFlow(page: Page) {
  const network = await blockExternal(page.context());
  const chat = await MockChat.install(page);
  await MockSpeaker.install(page, { profiles: ["Sam"] });
  await prepareBrowser(page);
  await openHome(page);
  await pressStart(page);
  await expect.poll(() => chat.connections[0].audioFrames).toBeGreaterThan(0);
  return network;
}

function expectOnlyFonts(blocked: string[]) {
  // an empty list would mean the blocking never ran
  expect(blocked.length).toBeGreaterThan(0);
  expect(blocked.filter((origin) => !FONTS.includes(origin))).toEqual([]);
}

/** Runs a separate Chromium with the same settings and returns its NetLog, which is complete
    only after the browser has closed. */
async function recordNetLog(
  launchOptions: LaunchOptions, extraArgs: string[], run: (browser: Browser) => Promise<void>,
) {
  const dir = mkdtempSync(join(tmpdir(), "nexus-netlog-"));
  try {
    const path = join(dir, "netlog.json");
    const browser = await chromium.launch({
      ...launchOptions,
      args: [...(launchOptions.args ?? []), `--log-net-log=${path}`, ...extraArgs],
    });
    try {
      await run(browser);
    } finally {
      await browser.close();
    }
    return { activity: readNetLog(path), text: readFileSync(path, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("START asks other hosts only for Google Fonts, and every such request is blocked", async ({ page, context }) => {
  const requests: Request[] = [];
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && url.host !== APP_HOST) requests.push(request);
  });

  const network = await runStartFlow(page);

  expect(network.unexpected).toEqual([]);
  expectOnlyFonts(network.blocked);
  // the browser's own view must agree with what the blocking recorded
  expect(requests.map((r) => new URL(r.url()).origin).sort()).toEqual([...network.blocked].sort());
  // ".Inspector" means the request was stopped by Playwright, not by a failed name lookup
  await expect.poll(() => requests.map((r) => r.failure()?.errorText))
    .toEqual(requests.map(() => "net::ERR_BLOCKED_BY_CLIENT.Inspector"));
});

test("all three blocking layers are on", async ({ page, context, browser }) => {
  // if a layer were off, a reserved .invalid name still could not reach a real host
  await test.step("HTTP requests", async () => {
    const network = await blockExternal(context);
    await openHome(page);
    const failed = await page.evaluate(() => fetch("https://blocked.invalid/").then(() => false, () => true));
    expect(failed).toBe(true);
    expect(network.unexpected).toEqual(["https://blocked.invalid"]);
  });

  await test.step("WebSockets", async () => {
    const other = await browser.newContext();
    const network = await blockExternal(other);
    const otherPage = await other.newPage();
    await openHome(otherPage);
    await otherPage.evaluate(() => new Promise<void>((done) => {
      new WebSocket("wss://blocked.invalid/").addEventListener("close", () => done());
    }));
    expect(network.unexpected).toEqual(["wss://blocked.invalid"]);
    await other.close();
  });

  await test.step("name resolution", async () => {
    // Chromium resolves every *.localhost name to this machine, so only the rule can stop it.
    // This context has no request blocking, and the URL is a single image from the test site.
    const unblocked = await browser.newContext();
    const image = "/assets/favicon-32x32.png";
    const unblockedPage = await unblocked.newPage();
    expect((await unblockedPage.goto(`http://${APP_HOST}${image}`))?.status()).toBe(200);
    await expect(unblockedPage.goto(`http://resolver-check.localhost:${APP_PORT}${image}`))
      .rejects.toThrow("net::ERR_NAME_NOT_RESOLVED");
    await unblocked.close();
  });
});

test("NetLog shows no TCP connection or UDP data going to another machine", async ({ launchOptions }) => {
  const { activity, text } = await recordNetLog(launchOptions, [], async (browser) => {
    const page = await (await browser.newContext()).newPage();
    const network = await runStartFlow(page);
    expect(network.unexpected).toEqual([]);
    expectOnlyFonts(network.blocked);
  });

  await test.step("the log recorded this run", () => {
    expect(activity.tcpAttempts).toContain(APP_HOST);
    expect(activity.tcpConnected).toContain(APP_HOST);
  });

  // Chromium may connect() a UDP socket to a public address to see whether IPv6 has a route.
  // That sends nothing, so only sends are counted.
  expect(outside(activity, [APP_HOST])).toEqual({ tcpAttempts: [], udpSends: [], lookups: 0 });

  await test.step("the same log with external traffic added would fail", () => {
    const log = JSON.parse(text);
    const { logEventTypes: types, logEventPhase: phases } = log.constants;
    const add = (name: string, phase: string, id: number, params: object) =>
      log.events.push({ type: types[name], phase: phases[phase], source: { id, type: 0 }, time: "0", params });
    add("TCP_CONNECT_ATTEMPT", "PHASE_BEGIN", -1, { address: "192.0.2.1:443" });
    add("TCP_CONNECT_ATTEMPT", "PHASE_BEGIN", -1, { address: "127.0.0.1:8998" });
    add("UDP_CONNECT", "PHASE_BEGIN", -2, { address: "[2001:db8::1]:443" });
    add("UDP_BYTES_SENT", "PHASE_NONE", -2, { byte_count: 1 });
    add("UDP_BYTES_SENT", "PHASE_NONE", -3, { byte_count: 1, address: "224.0.0.251:5353" });
    add("UDP_SEND_ERROR", "PHASE_NONE", -4, { net_error: -109 });
    // connected but never used: not a send
    add("UDP_CONNECT", "PHASE_BEGIN", -5, { address: "[2001:db8::2]:443" });
    add("HOST_RESOLVER_SYSTEM_TASK", "PHASE_BEGIN", -6, {});
    add("HOST_RESOLVER_DNS_TASK", "PHASE_BEGIN", -7, {});
    expect(outside(parseNetLog(JSON.stringify(log)), [APP_HOST])).toEqual({
      tcpAttempts: ["192.0.2.1:443", "127.0.0.1:8998"],
      udpSends: ["[2001:db8::1]:443", "224.0.0.251:5353", "unknown address"],
      lookups: 2,
    });
  });
});

test("NetLog records UDP data that Chromium really sends", async ({ launchOptions }) => {
  // QUIC is forced to a socket owned by this test, so the datagram is confirmed on arrival
  const receiver = createSocket("udp4");
  try {
    await new Promise<void>((done) => receiver.bind(0, "127.0.0.1", done));
    const address = `127.0.0.1:${receiver.address().port}`;
    let receivedBytes = 0;
    receiver.on("message", (data) => { receivedBytes += data.length; });
    const { activity } = await recordNetLog(
      launchOptions, ["--enable-quic", `--origin-to-force-quic-on=${address}`],
      async (browser) => {
        const page = await (await browser.newContext()).newPage();
        // nothing answers the handshake, so this ends only when the browser closes
        page.goto(`https://${address}/`).catch(() => {});
        await expect.poll(() => receivedBytes).toBeGreaterThan(0);
      },
    );
    expect(activity.udpSends).toContain(address);
    expect(outside(activity, [APP_HOST, address])).toEqual({ tcpAttempts: [], udpSends: [], lookups: 0 });
  } finally {
    receiver.close();
  }
});

test("a missing, incomplete or unfamiliar NetLog is an error", () => {
  const names = ["TCP_CONNECT", "TCP_CONNECT_ATTEMPT", "UDP_CONNECT", "UDP_BYTES_SENT", "UDP_SEND_ERROR",
    "HOST_RESOLVER_SYSTEM_TASK", "HOST_RESOLVER_DNS_TASK"];
  const build = (types: string[], events: unknown) => JSON.stringify({
    constants: {
      logEventTypes: Object.fromEntries(types.map((name, i) => [name, i])),
      logEventPhase: { PHASE_NONE: 0, PHASE_BEGIN: 1, PHASE_END: 2 },
    },
    events,
  });
  const event = { type: 0, phase: 0, source: { id: 1 } };
  const valid = build(names, [event]);

  expect(parseNetLog(valid)).toEqual({ tcpAttempts: [], tcpConnected: [], udpSends: [], lookups: 0 });
  expect(() => readNetLog(join(tmpdir(), "nexus-netlog-missing", "netlog.json"))).toThrow("ENOENT");
  expect(() => parseNetLog("")).toThrow(SyntaxError);
  expect(() => parseNetLog(valid.slice(0, -2))).toThrow(SyntaxError);
  expect(() => parseNetLog("{}")).toThrow("NetLog has no logEventPhase.PHASE_BEGIN");
  for (const missing of names) {
    expect(() => parseNetLog(build(names.filter((name) => name !== missing), [event])))
      .toThrow(`NetLog has no logEventTypes.${missing}`);
  }
  expect(() => parseNetLog(build(names, []))).toThrow("NetLog has no events");
  expect(() => parseNetLog(build(names, undefined))).toThrow("NetLog has no events");
  expect(() => parseNetLog(build(names, [{ type: 0 }]))).toThrow("NetLog has a malformed event");
});

test("the mocks answer only for the test site", async ({ page, context }) => {
  const network = await blockExternal(context);
  const chat = await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await prepareBrowser(page);
  await openHome(page);
  await speaker.delivered();
  expect(network.unexpected).toEqual([]);

  // the same paths on another host, on another port, and on the recording page's site
  for (const host of ["blocked.invalid", "127.0.0.1:1", HARNESS_HOST]) {
    await page.evaluate(async (h) => {
      for (const path of ["/api/chat", "/api/speaker"]) {
        await new Promise<void>((done) => {
          new WebSocket(`ws://${h}${path}`).addEventListener("close", () => done());
        });
      }
      await fetch(`http://${h}/api/speakers`).catch(() => undefined);
    }, host);
  }
  expect(network.unexpected).toEqual([
    "ws://blocked.invalid", "ws://blocked.invalid", "http://blocked.invalid",
    "ws://127.0.0.1:1", "ws://127.0.0.1:1", "http://127.0.0.1:1",
    `ws://${HARNESS_HOST}`, `ws://${HARNESS_HOST}`, `http://${HARNESS_HOST}`,
  ]);
  expect(chat.connections).toHaveLength(0);
});
