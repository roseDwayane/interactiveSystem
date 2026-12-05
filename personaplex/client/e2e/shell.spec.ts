/* What the shell does on the real page that the other specs do not show: spoken commands, the
   model's sentences, C and M, the help window, the dashboard that is shown, a verified user, the
   log and keys that are held down. Every expected value was observed before the shell was
   refactored, including behaviour that is thought to be wrong. */
import { expect, test as base, type Page } from "@playwright/test";
import type { Intent, IntentSource, Mode, NexusState } from "../src/nexus/types";
import { nexusState, openHome, pressStart } from "./support/app";
import { prepareBrowser, say, sayUnfinished, settle } from "./support/browser";
import { chatSettled, shownIdentity } from "./support/knownBug";
import { MockChat } from "./support/mockChat";
import { MockSpeaker } from "./support/mockSpeaker";
import { blockExternal } from "./support/network";

type Seen = { changes: string[]; intents: (Intent & { source: IntentSource; text?: string })[] };

type ShellWindow = typeof window & {
  __nexus: {
    get(): NexusState;
    subscribe(listener: (state: NexusState) => void): () => void;
    onIntent(listener: (intent: Intent, source: IntentSource, text?: string) => void): () => void;
  };
  __e2eSeen: Seen;
  __e2eKeys: KeyboardEvent[];
  __e2eCameraRefusals: (() => void)[];
};

const NOTHING: Seen = { changes: [], intents: [] };
/* A "!" marks an entry that is shown highlighted. */
const GATE = "log: GATE · IDENTITY REQUIRED · 說出你的名字，或按 G 以訪客進入 !";

/* See identity.spec.ts: some recordings of a conversation that ended cannot be read. */
const RECORDING_ERROR = /^Unrepresentable length: /;

/* Sam is enrolled but not heard, so the identity stays unknown until a test changes it. */
const test = base.extend<{ chat: MockChat; speaker: MockSpeaker }>({
  chat: async ({ page, context }, use) => {
    const network = await blockExternal(context);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const chat = await MockChat.install(page);
    await use(chat);
    expect(network.unexpected).toEqual([]);
    // only a page that reconnected has had a conversation end
    expect(errors.filter((message) => chat.connections.length < 2 || !RECORDING_ERROR.test(message))).toEqual([]);
  },
  speaker: [async ({ page, chat }, use) => {
    expect(chat.connections).toEqual([]);
    const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
    await prepareBrowser(page, { speech: true });
    await openHome(page);
    await speaker.delivered();
    await watch(page);
    await use(speaker);
  }, { auto: true }],
});

/** List the intents and, in order, the changes to the shared state. Only listens. A value that
    stays the same is not a change, however often it is set. World's entries are left out: its
    animation writes some of them later. */
async function watch(page: Page) {
  await page.evaluate(() => {
    const w = window as ShellWindow;
    const { changes, intents }: Seen = w.__e2eSeen = { changes: [], intents: [] };
    const values = ({ booted, lastModelLine, lastCommand: c, identity, mode, inputs }: NexusState) => [
      `booted: ${booted}`,
      `model: ${lastModelLine}`,
      `command: ${c && `${c.text} · ${c.source} · ${c.ok ? "ok" : "no match"}`}`,
      `identity: ${identity.status}`,
      `mode: ${mode}`,
      ...Object.entries(inputs).map(([name, value]) => `${name}: ${value}`),
    ];
    let last = { ...w.__nexus.get() };
    w.__nexus.subscribe((now) => {
      const before = values(last);
      changes.push(...values(now).filter((value, i) => value !== before[i]));
      for (const entry of now.log) {
        if (!last.log.includes(entry) && entry.k !== "WORLD") changes.push(`log: ${entry.k} · ${entry.v}${entry.hot ? " !" : ""}`);
      }
      last = now;
    });
    w.__nexus.onIntent((intent, source, text) => { intents.push({ ...intent, source, text }); });
    const keys: KeyboardEvent[] = w.__e2eKeys = [];
    window.addEventListener("keydown", (e) => { keys.push(e); }, true);
  });
}

/** What has happened since the last call. */
const seen = (page: Page): Promise<Seen> => page.evaluate(() => {
  const { changes, intents } = (window as ShellWindow).__e2eSeen;
  return { changes: changes.splice(0), intents: intents.splice(0) };
});

/** Every key that has arrived since the last call. The events are read after the page handled them. */
const keys = (page: Page) => page.evaluate(() => (window as ShellWindow).__e2eKeys.splice(0)
  .filter(({ key }) => !["Meta", "Control", "Alt"].includes(key))
  .map((e) => {
    const held = [e.metaKey && "Meta", e.ctrlKey && "Control", e.altKey && "Alt", e.repeat && "repeated"];
    return `${[...held, e.key].filter(Boolean).join(" ")} in ${(e.target as Element).tagName}${e.defaultPrevented ? ", prevented" : ""}`;
  }));

const inputs = async (page: Page) => (await nexusState(page)).inputs;
const commandChip = (page: Page) => page.locator("#ntop .chip.cmd");
const help = (page: Page) => page.locator("#nhelp");

async function start(page: Page, chat: MockChat) {
  await pressStart(page);
  // until then, say() would do nothing
  await expect.poll(async () => (await inputs(page)).speech).toBe("on");
  await chatSettled(page, chat);
}

/** Choosing guest before START does not reconnect. */
async function startAsGuest(page: Page, chat: MockChat) {
  await page.keyboard.press("g");
  await start(page, chat);
  expect((await shownIdentity(page)).status).toBe("guest");
  await seen(page);
}

async function modelSays(page: Page, chat: MockChat, sentence: string) {
  chat.say(sentence);
  await expect.poll(async () => (await nexusState(page)).lastModelLine).toBe(sentence);
}

async function typeCommand(page: Page, text: string) {
  const box = page.locator("#ncmd-input");
  await box.fill(text);
  await box.press("Enter");
  await box.press("Escape");
}

async function expectMode(page: Page, mode: Mode) {
  await expect(page.locator("body")).toHaveAttribute("data-mode", mode);
  await settle(page);
}

/** The card and state that the dashboard shows. */
const shownDashboard = async (page: Page) => [
  await page.locator('#dash [data-h="title"]').textContent(), await page.locator('#dash [data-el="rot"]').textContent(),
];

/* ---- the shared state ---- */

test("the state the page starts with, and how __nexus tells a subscriber", async ({ page }) => {
  const { log, ...state } = await nexusState(page);
  expect(state).toEqual({
    mode: "embodied",
    identity: { status: "unknown", name: null, score: 0, method: "none" },
    inputs: { camera: "off", speech: "off", speechLang: "en-US", cameraRequested: false, speechRequested: false },
    openedCard: null, lastCommand: null, lastModelLine: "", booted: false,
  });
  expect(log.map(({ k, v, hot }) => [k, v, hot])).toEqual([["WORLD", "DARK LAB", false], ["TRACK", "9 CARDS · WORLD 1 · LIVE", false]]);

  // at once, with a copy of the state
  const subscriber = await page.evaluateHandle(() => {
    const { __nexus } = window as ShellWindow;
    const told: { mode: Mode; copy: boolean }[] = [];
    return { told, stop: __nexus.subscribe((now) => { told.push({ mode: now.mode, copy: now !== __nexus.get() }); }) };
  });
  expect(await subscriber.evaluate(({ told }) => told.splice(0))).toEqual([{ mode: "embodied", copy: true }]);
  await page.keyboard.press("g");
  await page.keyboard.press("2");
  await expectMode(page, "world");
  expect(await subscriber.evaluate(({ told }) => told.splice(0).pop())).toEqual({ mode: "world", copy: true });
  await subscriber.evaluate(({ stop }) => { stop(); });
  await page.keyboard.press("1");
  await expectMode(page, "embodied");
  expect(await subscriber.evaluate(({ told }) => told)).toEqual([]);
});

test("a key or a typed command is reported before it takes effect or is refused", async ({ page }) => {
  await page.keyboard.press("2");
  expect(await seen(page)).toEqual({
    changes: ["command: 2 → ENTER WORLD · key · ok", GATE],
    intents: [{ kind: "enter_world", source: "key", text: "2 → ENTER WORLD" }],
  });
  await page.keyboard.press("g");
  expect(await seen(page)).toEqual({
    changes: ["command: g → GUEST MODE · key · ok", "identity: guest", "log: GATE · GUEST ACCESS !"],
    intents: [{ kind: "guest", source: "key", text: "g → GUEST MODE" }],
  });
  await page.keyboard.press("2");
  await expectMode(page, "world");
  expect(await seen(page)).toEqual({
    changes: ["command: 2 → ENTER WORLD · key · ok", "mode: world", "log: MODE · EMBODIED → WORLD !"],
    intents: [{ kind: "enter_world", source: "key", text: "2 → ENTER WORLD" }],
  });
  await typeCommand(page, "返回");
  await expectMode(page, "embodied");
  expect(await seen(page)).toEqual({
    changes: ["command: 返回 · ui · ok", "mode: embodied", "log: MODE · WORLD → EMBODIED !"],
    intents: [{ kind: "back", source: "ui", text: "返回" }],
  });
  await typeCommand(page, "xyzzy");
  expect(await seen(page)).toEqual({ changes: ["command: xyzzy · ui · no match", "log: CMD · NO MATCH · xyzzy"], intents: [] });
});

/* Both may be saved at once. How many times the state changes is not checked. */
test("the opened card is never saved after the change to Assistant", async ({ page }) => {
  const opened = await page.evaluateHandle(() => {
    const { __nexus } = window as ShellWindow, cards: NexusState["openedCard"][] = [];
    let last = __nexus.get().mode;
    __nexus.subscribe(({ mode, openedCard }) => {
      if (mode === "assistant" && last !== mode) cards.push(openedCard);
      last = mode;
    });
    return cards;
  });
  await page.keyboard.press("g");
  // the second time, the first card is still saved
  for (const card of ["projects", "weather"]) {
    await typeCommand(page, `open ${card}`);
    await expectMode(page, "assistant");
    await page.keyboard.press("1");
    await expectMode(page, "embodied");
  }
  expect(await opened.jsonValue()).toEqual(["PROJECTS", "WEATHER"]);
});

test("the log keeps exactly the last 10 entries", async ({ page }) => {
  const entries = async () => (await nexusState(page)).log.map(({ k, v, hot }) => `${k} · ${v}${hot ? " !" : ""}`);
  const spoken = (n: number) => `ASR · xyzzy ${n}`;
  await page.keyboard.press("m");
  await expect.poll(async () => (await inputs(page)).speech).toBe("on");
  for (let n = 1; n <= 8; n++) await say(page, `xyzzy ${n}`);
  expect(await entries()).toEqual([
    "WORLD · DARK LAB", "TRACK · 9 CARDS · WORLD 1 · LIVE", ...[1, 2, 3, 4, 5, 6, 7, 8].map(spoken),
  ]);
  await say(page, "xyzzy 9");
  expect(await entries()).toEqual(["TRACK · 9 CARDS · WORLD 1 · LIVE", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(spoken)]);
  for (let n = 10; n <= 11; n++) await say(page, `xyzzy ${n}`);
  expect(await entries()).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(spoken));
  // of which the page shows 7
  await settle(page);
  expect(await page.locator("#nlog .v").allTextContents()).toEqual([5, 6, 7, 8, 9, 10, 11].map((n) => `xyzzy ${n}`));
});

/* ---- spoken commands ---- */

/* Only what the model said in the last 12 seconds can be echoed, so nothing slow may happen
   between its sentence and the echo. */

test("unfinished speech does nothing, and the same text does once it is final", async ({ page, chat }) => {
  await startAsGuest(page, chat);
  await modelSays(page, chat, "Please let me show the way.");
  await seen(page);
  const before = await nexusState(page);
  // a command, text that matches nothing, and an echo
  for (const text of ["enter work mode", "xyzzy", "show the way"]) await sayUnfinished(page, text);
  await settle(page);
  expect(await seen(page)).toEqual(NOTHING);
  expect(await nexusState(page)).toEqual(before);

  await say(page, "enter work mode");
  await expectMode(page, "world");
  expect(await seen(page)).toEqual({
    changes: ["command: enter work mode · speech · ok", "mode: world", "log: MODE · EMBODIED → WORLD !"],
    intents: [{ kind: "enter_world", source: "speech", text: "enter work mode" }],
  });
  await say(page, "xyzzy");
  expect(await seen(page)).toEqual({ changes: ["command: xyzzy · speech · no match", "log: ASR · xyzzy"], intents: [] });
  await modelSays(page, chat, "Yes, show me the way.");
  await say(page, "show the way");
  expect(await seen(page)).toEqual({
    changes: ["model: Yes, show me the way.", "log: ASR · ECHO DROPPED · show the way"], intents: [],
  });
});

test("a spoken command is reported, then takes effect", async ({ page, chat }) => {
  await startAsGuest(page, chat);
  const commands: { text: string; intent: Intent; effect: string[]; mode: Mode; dashboard?: string[] }[] = [
    { text: "enter work mode", intent: { kind: "enter_world" }, effect: ["mode: world", "log: MODE · EMBODIED → WORLD !"], mode: "world" },
    {
      text: "open projects", intent: { kind: "open_card", card: "PROJECTS" },
      effect: ["mode: assistant", "log: MODE · WORLD → ASSISTANT !"], mode: "assistant", dashboard: ["PROJECTS", "ROTATING"],
    },
    { text: "暫停", intent: { kind: "pause" }, effect: ["log: DASH · PAUSED"], mode: "assistant", dashboard: ["PROJECTS", "PAUSED"] },
    { text: "resume", intent: { kind: "resume" }, effect: ["log: DASH · RUNNING"], mode: "assistant", dashboard: ["PROJECTS", "ROTATING"] },
    { text: "markets", intent: { kind: "focus_card", card: "MARKETS" }, effect: [], mode: "assistant", dashboard: ["MARKETS", "ROTATING"] },
    { text: "go back", intent: { kind: "back" }, effect: ["mode: world", "log: MODE · ASSISTANT → WORLD !"], mode: "world" },
    { text: "回到待機", intent: { kind: "home" }, effect: ["mode: embodied", "log: MODE · WORLD → EMBODIED !"], mode: "embodied" },
    {
      text: "open weather", intent: { kind: "open_card", card: "WEATHER" },
      effect: ["mode: world", "log: MODE · EMBODIED → WORLD !", "mode: assistant", "log: MODE · WORLD → ASSISTANT !"],
      mode: "assistant", dashboard: ["WEATHER", "ROTATING"],
    },
  ];
  for (const { text, intent, effect, mode, dashboard } of commands) {
    await test.step(text, async () => {
      await say(page, text);
      await expectMode(page, mode);
      expect(await seen(page)).toEqual({
        changes: [`command: ${text} · speech · ok`, ...effect], intents: [{ ...intent, source: "speech", text }],
      });
      await expect(commandChip(page)).toHaveText(`SPEECH · ${text} ✓`);
      if (dashboard) {
        expect(await shownDashboard(page)).toEqual(dashboard);
        expect((await nexusState(page)).openedCard).toBe(dashboard[0]);
      }
    });
  }
});

test("speech that matches nothing is reported, and the first 60 characters are logged", async ({ page, chat }) => {
  await startAsGuest(page, chat);
  await say(page, "This sentence is spoken quite slowly and matches none of the known requests");
  expect(await seen(page)).toEqual({
    changes: [
      "command: This sentence is spoken quite slowly and matches none of the known requests · speech · no match",
      "log: ASR · This sentence is spoken quite slowly and matches none of the",
    ],
    intents: [],
  });
  await expect(commandChip(page)).toHaveText("SPEECH · This sentence is spoken quite slowly and matches ✕");
});

test("speech is dropped as an echo once the model has just said 60% of its words", async ({ page, chat }) => {
  await startAsGuest(page, chat);
  await say(page, "xyzzy");
  await seen(page);
  const { lastCommand } = await nexusState(page);
  expect(lastCommand).toMatchObject({ text: "xyzzy", source: "speech", ok: false });

  await modelSays(page, chat, "Please let me show the way.");
  // 3 of 3 words, 2 of 3, exactly 6 of 10, and 3 of 4 in a whole command that would enter World
  for (const text of ["show the way", "Show the world!", "please let me show the way into world mode tonight", "please show the cards"]) {
    await say(page, text);
  }
  const afterEchoes = await nexusState(page);
  // 7 of 12: heard, but since Story 3 a sentence that only mentions the world is not a command
  const heard = "please let me show the way the world looks from up here";
  await say(page, heard);
  // 2 of 4, and a whole command
  const accepted = "please enter the world";
  await say(page, accepted);

  expect(afterEchoes.mode).toBe("embodied");
  expect(afterEchoes.lastCommand, "not even the time changes").toEqual(lastCommand);
  await expectMode(page, "world");
  expect(await seen(page)).toEqual({
    changes: [
      "model: Please let me show the way.",
      "log: ASR · ECHO DROPPED · show the way",
      "log: ASR · ECHO DROPPED · Show the world!",
      "log: ASR · ECHO DROPPED · please let me show the way into world mo",
      "log: ASR · ECHO DROPPED · please show the cards",
      `command: ${heard} · speech · no match`, `log: ASR · ${heard}`,
      `command: ${accepted} · speech · ok`, "mode: world", "log: MODE · EMBODIED → WORLD !",
    ],
    intents: [{ kind: "enter_world", source: "speech", text: accepted }],
  });
});

test("a single English word and Chinese text are never an echo", async ({ page, chat }) => {
  await startAsGuest(page, chat);
  await modelSays(page, chat, "I said 世界模式.");
  await seen(page);
  await say(page, "世界模式");
  await expectMode(page, "world");
  expect(await seen(page)).toEqual({
    changes: ["command: 世界模式 · speech · ok", "mode: world", "log: MODE · EMBODIED → WORLD !"],
    intents: [{ kind: "enter_world", source: "speech", text: "世界模式" }],
  });
  await modelSays(page, chat, "I will be back.");
  await seen(page);
  await say(page, "back");
  await expectMode(page, "embodied");
  expect(await seen(page)).toEqual({
    changes: ["command: back · speech · ok", "mode: embodied", "log: MODE · WORLD → EMBODIED !"],
    intents: [{ kind: "back", source: "speech", text: "back" }],
  });
});

test("commands that need an identity are reported, then refused, until a spoken command chooses guest", async ({ page, chat }) => {
  await start(page, chat);
  await seen(page);
  const spoken: [string, Intent][] = [
    ["enter work mode", { kind: "enter_world" }],
    ["open projects", { kind: "open_card", card: "PROJECTS" }],
    ["打開這個", { kind: "open" }],
  ];
  for (const [text, intent] of spoken) {
    await say(page, text);
    expect(await seen(page)).toEqual({
      changes: [`command: ${text} · speech · ok`, GATE], intents: [{ ...intent, source: "speech", text }],
    });
    await expect(commandChip(page)).toHaveText(`SPEECH · ${text} ✓`);
  }
  // this one needs no identity, but does nothing in Embodied
  await say(page, "markets");
  expect(await seen(page)).toEqual({
    changes: ["command: markets · speech · ok"],
    intents: [{ kind: "focus_card", card: "MARKETS", source: "speech", text: "markets" }],
  });
  const fromModel: [string, Intent][] = [
    ["Entering world mode.", { kind: "enter_world" }],
    ["Opening Projects.", { kind: "open_card", card: "PROJECTS" }],
  ];
  for (const [text, intent] of fromModel) {
    await modelSays(page, chat, text);
    expect(await seen(page)).toEqual({
      changes: [`model: ${text}`, `command: ${text} · model · ok`, GATE], intents: [{ ...intent, source: "model", text }],
    });
  }
  // opening a card from Embodied would take 650 ms, then 520 ms of animation
  await page.waitForTimeout(1500);
  await expectMode(page, "embodied");
  expect(await seen(page)).toEqual(NOTHING);
  expect(chat.connections).toHaveLength(1);

  await say(page, "guest mode");
  await expect.poll(() => chat.connections.length).toBe(2);
  await chatSettled(page, chat);
  expect(await seen(page)).toEqual({
    changes: [
      "command: guest mode · speech · ok", "identity: guest", "log: GATE · GUEST ACCESS !",
      "log: VOICE · RECONNECTING WITH NEW PERSONA",
    ],
    intents: [{ kind: "guest", source: "speech", text: "guest mode" }],
  });
  expect(await shownIdentity(page)).toEqual({ status: "guest", name: null, score: 0, method: "manual" });
  expect(chat.connections).toHaveLength(2);
});

/* ---- the model's sentences ---- */

test("every model sentence is kept, but only one that matches is reported", async ({ page, chat }) => {
  await startAsGuest(page, chat);
  const { lastCommand } = await nexusState(page);
  expect(lastCommand).toMatchObject({ text: "g → GUEST MODE", source: "key" });
  // said by the user, the second one would enter World
  for (const sentence of ["Hello there.", "Let us start working in the world.", "Opening the door."]) {
    await modelSays(page, chat, sentence);
    expect(await seen(page)).toEqual({ changes: [`model: ${sentence}`], intents: [] });
    expect((await nexusState(page)).lastCommand).toEqual(lastCommand);
  }
  await expectMode(page, "embodied");
  await expect(page.locator("#nsay")).toHaveCount(0);

  await modelSays(page, chat, "Entering world mode.");
  await expectMode(page, "world");
  expect(await seen(page)).toEqual({
    changes: [
      "model: Entering world mode.", "command: Entering world mode. · model · ok",
      "mode: world", "log: MODE · EMBODIED → WORLD !",
    ],
    intents: [{ kind: "enter_world", source: "model", text: "Entering world mode." }],
  });
  const focused = page.locator("#world .card.focused:not(.wghost) h2");
  await modelSays(page, chat, "Next card.");
  expect(await seen(page)).toEqual({
    changes: ["model: Next card.", "command: Next card. · model · ok"],
    intents: [{ kind: "next", source: "model", text: "Next card." }],
  });
  await expect(focused).toHaveText("PROJECTS");
  await modelSays(page, chat, "Previous card.");
  expect(await seen(page)).toEqual({
    changes: ["model: Previous card.", "command: Previous card. · model · ok"],
    intents: [{ kind: "prev", source: "model", text: "Previous card." }],
  });
  await expect(focused).toHaveText("MARKETS");

  await modelSays(page, chat, "How are you today?");
  expect(await seen(page)).toEqual({ changes: ["model: How are you today?"], intents: [] });
  await expect(page.locator("#nsay")).toHaveText("NEXUS · How are you today?");
  await expect(commandChip(page)).toHaveText("MODEL · Previous card. ✓");
});

/* ---- C, M and the buttons and boxes that do the same ---- */

/** A camera that never starts, and that loads nothing. The page first imports MediaPipe from
    another site. An import map replaces that file with one that is part of the page, so nothing is
    requested; without it, blockExternal would stop the request and the test would fail. Then every
    request for the camera waits until the test refuses it. Only START may use the microphone. */
async function replaceCamera(page: Page, { microphone = false } = {}) {
  await page.evaluate((allowMicrophone) => {
    const refusals: ShellWindow["__e2eCameraRefusals"] = (window as ShellWindow).__e2eCameraRefusals = [];
    const bundle = `const model = { createFromOptions: async () => ({}) };
      export { model as FaceLandmarker, model as HandLandmarker };
      export const FilesetResolver = { forVisionTasks: async () => ({}) };`;
    const map = document.createElement("script");
    map.type = "importmap";
    map.textContent = JSON.stringify({ imports: {
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs": `data:text/javascript,${encodeURIComponent(bundle)}`,
    } });
    document.head.append(map);
    const devices = navigator.mediaDevices, getUserMedia = devices.getUserMedia.bind(devices);
    devices.getUserMedia = (constraints) => {
      if (allowMicrophone && !constraints?.video) return getUserMedia(constraints);
      return new Promise((_, reject) => {
        refusals.push(() => { reject(new DOMException("refused by the test", "NotAllowedError")); });
      });
    };
  }, microphone);
}

const expectCameraRequests = (page: Page, count: number) =>
  expect.poll(() => page.evaluate(() => (window as ShellWindow).__e2eCameraRefusals.length)).toBe(count);

async function refuseCamera(page: Page) {
  await page.evaluate(() => { (window as ShellWindow).__e2eCameraRefusals.forEach((refuse) => { refuse(); }); });
  await expect.poll(async () => (await inputs(page)).camera).toBe("error");
  await settle(page);
}

const ALL_OFF = { camera: "off", speech: "off", speechLang: "en-US", cameraRequested: false, speechRequested: false };
const CAMERA_STARTS = [
  "camera: loading", "cameraRequested: true", "log: CAM · LOADING MEDIAPIPE", "log: CAM · LOADING FACE MODEL",
  "log: CAM · LOADING HAND MODEL", "log: CAM · REQUESTING CAMERA",
];
const CAMERA_REFUSED = ["camera: error", "log: CAM · FAILED · NotAllowedError !"];

/** The same keys on their own, outside a field. */
async function expectCAndMWork(page: Page) {
  await page.keyboard.press("c");
  await page.keyboard.press("m");
  expect(await keys(page)).toEqual(["c in BODY, prevented", "m in BODY, prevented"]);
  await expect.poll(() => inputs(page)).toEqual({
    ...ALL_OFF, camera: "loading", cameraRequested: true, speech: "on", speechRequested: true,
  });
}

test("c and m do nothing with Meta, Control or Alt", async ({ page }) => {
  await replaceCamera(page);
  const before = await nexusState(page);
  for (const key of ["c", "m"]) {
    for (const modifier of ["Meta", "Control", "Alt"]) await page.keyboard.press(`${modifier}+${key}`);
  }
  expect(await keys(page)).toEqual([
    "Meta c in BODY", "Control c in BODY", "Alt c in BODY", "Meta m in BODY", "Control m in BODY", "Alt m in BODY",
  ]);
  await settle(page);
  expect(await seen(page)).toEqual(NOTHING);
  expect(await nexusState(page)).toEqual(before);
  await expectCameraRequests(page, 0);
  await expectCAndMWork(page);
});

test("c and m, also as capitals, do nothing in a field", async ({ page }) => {
  await replaceCamera(page);
  const before = await nexusState(page);
  await page.locator("#text-prompt").fill("");
  for (const [field, tag, value] of [
    ["#text-prompt", "TEXTAREA", "cmCM"], ["#ncmd-input", "INPUT", "cmCM"], ["#ntop select", "SELECT", "en-US"],
  ]) {
    await page.locator(field).focus();
    await keys(page);   // emptying the prompt also pressed a key
    await page.keyboard.type("cmCM");
    expect(await keys(page)).toEqual(["c", "m", "C", "M"].map((key) => `${key} in ${tag}`));
    await expect(page.locator(field)).toHaveValue(value);
  }
  await settle(page);
  expect(await seen(page)).toEqual(NOTHING);
  expect(await nexusState(page)).toEqual(before);
  await expectCameraRequests(page, 0);
  await page.locator("#home h1").click();
  await expectCAndMWork(page);
});

test("M alone turns speech recognition on and off, and nothing else", async ({ page }) => {
  await replaceCamera(page);
  for (const [first, second] of [["m", "M"], ["M", "m"]]) {
    await page.keyboard.press(first);
    await expect.poll(async () => (await inputs(page)).speech).toBe("on");
    expect(await seen(page)).toEqual({ changes: ["speechRequested: true", "speech: on"], intents: [] });
    expect(await inputs(page)).toEqual({ ...ALL_OFF, speech: "on", speechRequested: true });
    await page.keyboard.press(second);
    await settle(page);
    expect(await seen(page)).toEqual({ changes: ["speechRequested: false", "speech: off"], intents: [] });
    expect(await inputs(page)).toEqual(ALL_OFF);
    expect(await keys(page)).toEqual([`${first} in BODY, prevented`, `${second} in BODY, prevented`]);
  }
  expect((await nexusState(page)).lastCommand).toBeNull();
  await expectCameraRequests(page, 0);
});

test("C alone starts the camera, or stops one that is starting, and changes nothing else", async ({ page }) => {
  await replaceCamera(page);
  await page.keyboard.press("c");
  await expectCameraRequests(page, 1);
  expect(await seen(page)).toEqual({ changes: CAMERA_STARTS, intents: [] });
  expect(await inputs(page)).toEqual({ ...ALL_OFF, camera: "loading", cameraRequested: true });

  await page.keyboard.press("C");
  await settle(page);
  expect(await seen(page)).toEqual({ changes: ["camera: off", "cameraRequested: false"], intents: [] });
  expect(await inputs(page)).toEqual(ALL_OFF);
  // but the first start has not ended: another one does nothing until then, and its failure is still shown
  await page.keyboard.press("c");
  await settle(page);
  expect(await seen(page)).toEqual(NOTHING);
  await refuseCamera(page);
  expect(await seen(page)).toEqual({ changes: CAMERA_REFUSED, intents: [] });
  expect(await inputs(page)).toEqual({ ...ALL_OFF, camera: "error" });

  // after a failure, C starts it again
  await page.keyboard.press("C");
  await expectCameraRequests(page, 2);
  expect(await seen(page)).toEqual({ changes: CAMERA_STARTS, intents: [] });
  await refuseCamera(page);
  expect(await seen(page)).toEqual({ changes: CAMERA_REFUSED, intents: [] });
  expect(await inputs(page)).toEqual({ ...ALL_OFF, camera: "error", cameraRequested: true });
  expect(await keys(page)).toEqual(["c", "C", "c", "C"].map((key) => `${key} in BODY, prevented`));
  expect((await nexusState(page)).lastCommand).toBeNull();
});

test("M turns speech recognition on or off again each time it repeats", async ({ page }) => {
  await replaceCamera(page);
  await page.keyboard.down("m");
  await expect.poll(async () => (await inputs(page)).speech).toBe("on");
  expect(await seen(page)).toEqual({ changes: ["speechRequested: true", "speech: on"], intents: [] });
  await page.keyboard.down("m");
  await settle(page);
  expect(await seen(page)).toEqual({ changes: ["speechRequested: false", "speech: off"], intents: [] });
  expect(await inputs(page)).toEqual(ALL_OFF);
  expect(await keys(page)).toEqual(["m in BODY, prevented", "repeated m in BODY, prevented"]);
  await page.keyboard.up("m");
  await expectCameraRequests(page, 0);
});

test("C starts the camera, and stops it when the key repeats", async ({ page }) => {
  await replaceCamera(page);
  await page.keyboard.down("c");
  await expectCameraRequests(page, 1);
  expect(await seen(page)).toEqual({ changes: CAMERA_STARTS, intents: [] });
  await page.keyboard.down("c");
  await settle(page);
  expect(await seen(page)).toEqual({ changes: ["camera: off", "cameraRequested: false"], intents: [] });
  expect(await inputs(page)).toEqual(ALL_OFF);
  expect(await keys(page)).toEqual(["c in BODY, prevented", "repeated c in BODY, prevented"]);
  await page.keyboard.up("c");
  await expectCameraRequests(page, 1);
});

test("C and M also work in World and Assistant", async ({ page }) => {
  await replaceCamera(page);
  await page.keyboard.press("g");
  await page.keyboard.press("2");
  await expectMode(page, "world");
  await keys(page);
  await expectCAndMWork(page);

  await page.keyboard.press("Enter");
  await expectMode(page, "assistant");
  await keys(page);
  await page.keyboard.press("c");
  await page.keyboard.press("m");
  await settle(page);
  expect(await keys(page)).toEqual(["c in BODY, prevented", "m in BODY, prevented"]);
  expect(await inputs(page)).toEqual(ALL_OFF);
  await expectCameraRequests(page, 1);
});

test("the ASR button and the language menu", async ({ page }) => {
  await replaceCamera(page);
  const button = page.locator("#ntop button", { hasText: "ASR" }), language = page.locator("#ntop select");
  await expect(button).toHaveText("ASR OFF");
  await button.click();
  await expect(button).toHaveText("ASR en-US");
  expect(await seen(page)).toEqual({ changes: ["speechRequested: true", "speech: on"], intents: [] });

  // the recogniser is replaced: only one hears this
  await language.selectOption("ja-JP");
  await expect(button).toHaveText("ASR ja-JP");
  expect(await seen(page)).toEqual({ changes: ["speechLang: ja-JP"], intents: [] });
  await say(page, "help");
  await expect(help(page)).toBeVisible();
  expect(await seen(page)).toEqual({
    changes: ["command: help · speech · ok"], intents: [{ kind: "show_help", source: "speech", text: "help" }],
  });

  // the button keeps the focus, and M still works there
  await button.focus();
  await page.keyboard.press("m");
  await expect(button).toHaveText("ASR OFF");
  expect(await keys(page)).toEqual(["m in BUTTON, prevented"]);
  expect(await seen(page)).toEqual({ changes: ["speechRequested: false", "speech: off"], intents: [] });
  await say(page, "help");
  await language.selectOption("zh-TW");
  await settle(page);
  await expect(button).toHaveText("ASR OFF");
  expect(await seen(page)).toEqual({ changes: ["speechLang: zh-TW"], intents: [] });
  expect(await inputs(page)).toEqual({ ...ALL_OFF, speechLang: "zh-TW" });
  await expectCameraRequests(page, 0);
});

test("the CAM button", async ({ page }) => {
  await replaceCamera(page);
  const button = page.locator("#ntop button", { hasText: "CAM" });
  await expect(button).toHaveText("CAM OFF");
  await button.click();
  await expectCameraRequests(page, 1);
  await expect(button).toHaveText("CAM LOADING");
  expect(await seen(page)).toEqual({ changes: CAMERA_STARTS, intents: [] });
  await button.click();
  await expect(button).toHaveText("CAM OFF");
  expect(await seen(page)).toEqual({ changes: ["camera: off", "cameraRequested: false"], intents: [] });
  await refuseCamera(page);
  await expect(button).toHaveText("CAM ERROR");
  expect(await seen(page)).toEqual({ changes: CAMERA_REFUSED, intents: [] });
  expect(await inputs(page)).toEqual({ ...ALL_OFF, camera: "error" });
});

test("START turns on the camera alone when only its box is ticked", async ({ page, chat }) => {
  await replaceCamera(page, { microphone: true });
  await page.getByLabel("語音指令").uncheck();
  await page.getByLabel("鏡頭追蹤").check();
  await pressStart(page);
  await chatSettled(page, chat);
  await expectCameraRequests(page, 1);
  expect(await seen(page)).toEqual({ changes: ["booted: true", "log: NEXUS · SESSION START !", ...CAMERA_STARTS], intents: [] });
  expect(await inputs(page)).toEqual({ ...ALL_OFF, camera: "loading", cameraRequested: true });
  await refuseCamera(page);
  expect(await seen(page)).toEqual({ changes: CAMERA_REFUSED, intents: [] });
  expect(chat.connections.map((connection) => connection.open)).toEqual([true]);
});

test("START turns on speech recognition alone when only its box is ticked", async ({ page, chat }) => {
  await replaceCamera(page, { microphone: true });
  await expect(page.getByLabel("語音指令")).toBeChecked();
  await expect(page.getByLabel("鏡頭追蹤")).not.toBeChecked();
  await start(page, chat);
  expect(await seen(page)).toEqual({
    changes: ["booted: true", "log: NEXUS · SESSION START !", "speechRequested: true", "speech: on"], intents: [],
  });
  expect(await inputs(page)).toEqual({ ...ALL_OFF, speech: "on", speechRequested: true });
  await expectCameraRequests(page, 0);
});

/* ---- the help window ---- */

test("H opens the help window, and a click closes it without changing anything else", async ({ page }) => {
  await page.keyboard.press("g");
  for (const [key, mode] of [["1", "embodied"], ["2", "world"], ["Enter", "assistant"]] as const) {
    await page.keyboard.press(key);
    await expectMode(page, mode);
    await seen(page);
    await page.keyboard.press("h");
    await expect(help(page)).toBeVisible();
    expect(await seen(page)).toEqual({
      changes: ["command: h → HELP · key · ok"], intents: [{ kind: "show_help", source: "key", text: "h → HELP" }],
    });
    const { lastCommand } = await nexusState(page);
    await help(page).click();
    await expect(help(page)).toHaveCount(0);
    await expectMode(page, mode);
    expect(await seen(page)).toEqual(NOTHING);
    expect((await nexusState(page)).lastCommand).toEqual(lastCommand);
  }

  // another command leaves it open, and H closes it as well
  await page.keyboard.press("h");
  await expect(help(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expectMode(page, "world");
  await expect(help(page)).toBeVisible();
  await page.keyboard.press("H");
  await expect(help(page)).toHaveCount(0);
  await expectMode(page, "world");
});

/* ---- the dashboard that is shown ---- */

/** P must pause or resume the dashboard that is shown, and be reported as that. */
async function pressP(page: Page, card: string, does: "PAUSE" | "RESUME") {
  await page.keyboard.press("p");
  await settle(page);
  expect(await seen(page)).toEqual({
    changes: [`command: p → ${does} · key · ok`, `log: DASH · ${does === "PAUSE" ? "PAUSED" : "RUNNING"}`],
    intents: [{ kind: does === "PAUSE" ? "pause" : "resume", source: "key", text: `p → ${does}` }],
  });
  expect((await nexusState(page)).lastCommand).toMatchObject({ text: `p → ${does}`, source: "key", ok: true });
  expect(await shownDashboard(page)).toEqual([card, does === "PAUSE" ? "PAUSED" : "ROTATING"]);
}

/* HYPERSCANNING has a dashboard of its own kind, so opening it replaces the one that is shown. */
test("P acts on the new dashboard once another kind is opened", async ({ page }) => {
  await page.keyboard.press("g");
  await typeCommand(page, "open projects");
  await expectMode(page, "assistant");
  await seen(page);
  await pressP(page, "PROJECTS", "PAUSE");
  await pressP(page, "PROJECTS", "RESUME");

  await typeCommand(page, "open hyperscanning");
  await expect(page.locator('#dash [data-el="loading"]')).toHaveClass("loading off");
  expect(await shownDashboard(page)).toEqual(["HYPERSCANNING", "ROTATING"]);
  await seen(page);
  await pressP(page, "HYPERSCANNING", "PAUSE");
  await pressP(page, "HYPERSCANNING", "RESUME");
});

test("opening a card of another kind forgets the pause, but one of the same kind keeps it", async ({ page }) => {
  await page.keyboard.press("g");
  await typeCommand(page, "open hyperscanning");
  await expectMode(page, "assistant");
  await expect(page.locator('#dash [data-el="loading"]')).toHaveClass("loading off");
  await seen(page);
  await pressP(page, "HYPERSCANNING", "PAUSE");

  await typeCommand(page, "open weather");
  await settle(page);
  expect(await shownDashboard(page)).toEqual(["WEATHER", "ROTATING"]);
  await seen(page);
  await pressP(page, "WEATHER", "PAUSE");

  await typeCommand(page, "open audio");
  await settle(page);
  expect(await shownDashboard(page)).toEqual(["AUDIO", "PAUSED"]);
  await seen(page);
  await pressP(page, "AUDIO", "RESUME");
});

test("a paused dashboard runs again after leaving and returning, so P pauses it", async ({ page }) => {
  await page.keyboard.press("g");
  await typeCommand(page, "open projects");
  await expectMode(page, "assistant");
  await seen(page);
  await pressP(page, "PROJECTS", "PAUSE");

  await page.keyboard.press("Escape");
  await expectMode(page, "world");
  expect(await shownDashboard(page)).toEqual(["PROJECTS", "PAUSED"]);
  await seen(page);
  // in World, P is always reported as a pause, and does nothing
  await page.keyboard.press("p");
  expect(await seen(page)).toEqual({
    changes: ["command: p → PAUSE · key · ok"], intents: [{ kind: "pause", source: "key", text: "p → PAUSE" }],
  });

  await page.keyboard.press("Enter");
  await expectMode(page, "assistant");
  expect(await shownDashboard(page)).toEqual(["PROJECTS", "ROTATING"]);
  await seen(page);
  await pressP(page, "PROJECTS", "PAUSE");
});

/* ---- a verified user ---- */

/* Both results are new and belong to one conversation, after START. */
const verified = test.extend({
  speaker: async ({ page, chat, speaker }, use) => {
    await start(page, chat);
    speaker.startConversation();
    await seen(page);
    await speaker.hear("Sam", 0.6);
    expect(await seen(page)).toEqual(NOTHING);
    await speaker.hear("Sam", 0.61);
    await expect.poll(() => chat.connections.length).toBe(2);
    await chatSettled(page, chat);
    expect(await seen(page)).toEqual({
      changes: ["identity: verified", "log: GATE · IDENTITY LOCKED · SAM 0.61 !", "log: VOICE · RECONNECTING WITH NEW PERSONA"],
      intents: [],
    });
    await use(speaker);
    expect(await shownIdentity(page)).toEqual({ status: "verified", name: "Sam", score: 0.61, method: "voice" });
    expect(chat.connections.map((connection) => connection.open)).toEqual([false, true]);
  },
});

verified("a verified user can enter World and open a card with the keyboard", async ({ page }) => {
  await page.keyboard.press("2");
  await expectMode(page, "world");
  expect(await seen(page)).toEqual({
    changes: ["command: 2 → ENTER WORLD · key · ok", "mode: world", "log: MODE · EMBODIED → WORLD !"],
    intents: [{ kind: "enter_world", source: "key", text: "2 → ENTER WORLD" }],
  });
  await page.keyboard.press("Enter");
  await expectMode(page, "assistant");
  expect(await seen(page)).toEqual({
    changes: ["command: Enter → OPEN · key · ok", "mode: assistant", "log: MODE · WORLD → ASSISTANT !"],
    intents: [{ kind: "open", source: "key", text: "Enter → OPEN" }],
  });
  expect(await shownDashboard(page)).toEqual(["MARKETS", "ROTATING"]);

  await page.keyboard.press("1");
  await expectMode(page, "embodied");
  await seen(page);
  await page.keyboard.press("Enter");
  await expectMode(page, "world");
  expect(await seen(page)).toEqual({
    changes: ["command: Enter → OPEN · key · ok", "mode: world", "log: MODE · EMBODIED → WORLD !"],
    intents: [{ kind: "open", source: "key", text: "Enter → OPEN" }],
  });
});

verified("a verified user can open a card from each mode by voice, in the HUD and through the model", async ({ page, chat }) => {
  await say(page, "open projects");
  await expectMode(page, "assistant");
  expect(await seen(page)).toEqual({
    changes: [
      "command: open projects · speech · ok", "mode: world", "log: MODE · EMBODIED → WORLD !",
      "mode: assistant", "log: MODE · WORLD → ASSISTANT !",
    ],
    intents: [{ kind: "open_card", card: "PROJECTS", source: "speech", text: "open projects" }],
  });
  expect(await shownDashboard(page)).toEqual(["PROJECTS", "ROTATING"]);

  await typeCommand(page, "open weather");
  await settle(page);
  expect(await seen(page)).toEqual({
    changes: ["command: open weather · ui · ok"],
    intents: [{ kind: "open_card", card: "WEATHER", source: "ui", text: "open weather" }],
  });
  expect(await shownDashboard(page)).toEqual(["WEATHER", "ROTATING"]);

  await say(page, "go back");
  await expectMode(page, "world");
  await seen(page);
  await modelSays(page, chat, "Opening Audio.");
  await expectMode(page, "assistant");
  expect(await seen(page)).toEqual({
    changes: [
      "model: Opening Audio.", "command: Opening Audio. · model · ok", "mode: assistant", "log: MODE · WORLD → ASSISTANT !",
    ],
    intents: [{ kind: "open_card", card: "AUDIO", source: "model", text: "Opening Audio." }],
  });
  expect(await shownDashboard(page)).toEqual(["AUDIO", "ROTATING"]);
});

/* ---- keys ---- */

test("a key that is held down acts again each time it repeats", async ({ page }) => {
  await page.keyboard.press("g");
  await page.keyboard.press("2");
  await expectMode(page, "world");
  await seen(page);
  await keys(page);
  const focused = page.locator("#world .card.focused:not(.wghost) h2");
  await expect(focused).toHaveText("MARKETS");
  const next = { kind: "next", source: "key", text: "ArrowRight → NEXT" };

  await page.keyboard.down("ArrowRight");
  expect(await keys(page)).toEqual(["ArrowRight in BODY, prevented"]);
  expect(await seen(page)).toEqual({ changes: ["command: ArrowRight → NEXT · key · ok"], intents: [next] });
  await expect(focused).toHaveText("PROJECTS");

  await page.keyboard.down("ArrowRight");
  expect(await keys(page)).toEqual(["repeated ArrowRight in BODY, prevented"]);
  expect(await seen(page)).toEqual({ changes: [], intents: [next] });   // the same command again
  await expect(focused).toHaveText("WEATHER");
  await page.keyboard.up("ArrowRight");
  await settle(page);
  expect(await seen(page)).toEqual(NOTHING);
  await expect(focused).toHaveText("WEATHER");
});

/* keyMap.spec.ts says that the shell ignores Space. On the real page, the head handles it. */
test("Space on the home page is handled, but not by the shell", async ({ page }) => {
  const before = await nexusState(page);
  await page.keyboard.press("Space");
  expect(await keys(page)).toEqual(["  in BODY, prevented"]);
  expect(await seen(page)).toEqual(NOTHING);
  expect(await nexusState(page)).toEqual(before);
});
