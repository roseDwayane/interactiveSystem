/* How the page decides who is talking, when it reconnects and how long it waits for the speaker
   service, on the real page. The expected values were observed before the shell was refactored,
   including behaviour that is thought to be wrong. Only a fix may change those it is about; the
   fixes so far are for B4 (only new results from after START count), B5 (a result that names nobody
   clears the count), B6 (only the service has a threshold), B3 (a user the page makes a guest gets
   the guest prompt too) and B8 (the page makes nobody a guest before START). Guests also keep a
   prompt they chose. */
import { expect, test as base, type Page } from "@playwright/test";
import type { Intent, IntentSource, NexusState } from "../src/nexus/types";
import { nexusState, openHome, pressStart } from "./support/app";
import { prepareBrowser, say, settle, socketCounts } from "./support/browser";
import { chatSettled, shownIdentity } from "./support/knownBug";
import { MockChat } from "./support/mockChat";
import { MockSpeaker } from "./support/mockSpeaker";
import { blockExternal } from "./support/network";
import { HeldSpeaker, StoppedClock } from "./support/speakerWait";

const CUSTOM = "Say good night.";

/* The prompts the page sent. Written out, so a change to their text is noticed as well. */
const GATE = "You are NEXUS, the calm voice of a personal operating system. Someone just walked up. "
  + "Greet them in one short sentence and ask them to say their name so their voice can be verified. "
  + "Keep every reply under two sentences. While they are unverified, politely answer small questions "
  + "but do not open any work views.";
const GUEST = "You are NEXUS, the calm voice of a personal operating system. The user is a guest. "
  + "Help briefly with questions. The system has a World view with nine work cards: System, Social, Markets, "
  + "Projects, Weather, Cognition, Hyperscanning, Intel and Audio. "
  + "When the user asks to start working or to see the world view, say exactly: Entering world mode. "
  + "When they ask to open one of the cards, say exactly: Opening <card name>. "
  + "When they ask to go back, say exactly: Going back. "
  + "When they ask for the avatar or standby view, say exactly: Returning home. "
  + "Otherwise answer normally in one or two sentences.";
const SAM = "You are NEXUS, the calm voice of Sam's personal operating system. "
  + "Sam's identity was just verified by voice; welcome Sam back by name in one short sentence, then wait. "
  + "Help briefly with questions. The system has a World view with nine work cards: System, Social, Markets, "
  + "Projects, Weather, Cognition, Hyperscanning, Intel and Audio. "
  + "When Sam asks to start working or to see the world view, say exactly: Entering world mode. "
  + "When Sam asks to open one of the cards, say exactly: Opening <card name>. "
  + "When Sam asks to go back, say exactly: Going back. "
  + "When Sam asks for the avatar or standby view, say exactly: Returning home. "
  + "Otherwise answer normally in one or two sentences.";
const ALEX = SAM.replace(/Sam/g, "Alex");

const UNKNOWN = { identity: { status: "unknown", name: null, score: 0, method: "none" }, chip: "ID · UNVERIFIED" };
const CHOSE_GUEST = { identity: { status: "guest", name: null, score: 0, method: "manual" }, chip: "ID · GUEST" };
const MADE_GUEST = { identity: { status: "guest", name: null, score: 0, method: "none" }, chip: "ID · GUEST" };
const verified = (name: string, score: number, chip: string) => ({ identity: { status: "verified", name, score, method: "voice" }, chip });

/* A "!" marks an entry that is shown highlighted. */
const STARTED = "NEXUS · SESSION START !";
const RECONNECTING = "VOICE · RECONNECTING WITH NEW PERSONA";
const open = (prompt: string) => ({ prompt, open: true });
const closed = (prompt: string) => ({ prompt, open: false });

const AS_GUEST_AFTER_START = {
  ...CHOSE_GUEST, connections: [closed(GATE), open(GUEST)], log: [STARTED, "GATE · GUEST ACCESS !", RECONNECTING],
};
const NO_SERVICE = {
  ...MADE_GUEST, connections: [closed(GATE), open(GUEST)],
  log: [STARTED, "GATE · NO SPEAKER SERVICE · GUEST ACCESS", RECONNECTING],
};
/* START asks to reconnect before the first conversation is made, so there is only one connection. */
const AS_GUEST_AT_START = {
  ...MADE_GUEST, connections: [open(GUEST)], log: ["GATE · NO VOICE PROFILES · GUEST ACCESS", RECONNECTING, STARTED],
};

/* When a conversation ends, the page passes its recording to webm-duration-fix, which sometimes
   throws an error that starts like this. Every stack that was read came from there. What else the
   error may affect was not tested. Any other error fails the test. */
const RECORDING_ERROR = /^Unrepresentable length: /;

const test = base.extend<{ chat: MockChat; speech: boolean }>({
  speech: [false, { option: true }],
  chat: async ({ page, context, speech }, use) => {
    const network = await blockExternal(context);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const chat = await MockChat.install(page);
    await prepareBrowser(page, { speech });
    await use(chat);
    expect(network.unexpected).toEqual([]);
    expect(errors.filter((message) => !RECORDING_ERROR.test(message))).toEqual([]);
  },
});

const relevantLog = ({ log }: NexusState) => {
  expect(log.length, "the log keeps 10 entries, so a full one may have lost some").toBeLessThan(10);
  return log.filter(({ k }) => ["GATE", "VOICE", "NEXUS"].includes(k)).map(({ k, v, hot }) => `${k} · ${v}${hot ? " !" : ""}`);
};

async function shown(page: Page) {
  const identity = await shownIdentity(page);
  return { identity, chip: await page.locator("#ntop .chip").filter({ hasText: /^ID · / }).textContent() };
}

type Expected = {
  identity: object; chip: string; connections: { prompt: string; open: boolean }[]; log: string[];
};

/** Check everything these tests look at. It waits for as many connections as are expected; one
    too many would be seen as well. */
async function check(page: Page, chat: MockChat, expected: Expected) {
  const connections = expected.connections.length;
  await expect.poll(() => chat.connections.length).toBeGreaterThanOrEqual(connections);
  if (connections > 0) await chatSettled(page, chat);
  else await settle(page);
  // the page has seen the same connections close as the mock
  await expect.poll(async () => (await socketCounts(page, "/api/chat")).map((socket) => socket.opened - socket.closed))
    .toEqual(chat.connections.map((connection) => (connection.open ? 1 : 0)));
  expect({
    ...(await shown(page)),
    connections: chat.connections.map(({ textPrompt, open: isOpen }) => ({ prompt: textPrompt, open: isOpen })),
    log: relevantLog(await nexusState(page)),
  }).toEqual(expected);
}

const promptBox = (page: Page) => page.locator("#text-prompt");

async function leaveField(page: Page) {
  await page.locator("#home h1").click();
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
}

/** Type a prompt with real key presses, or keep the one that is already there. */
async function choosePrompt(page: Page, prompt: string, before = GATE) {
  await expect(promptBox(page)).toHaveValue(before);
  if (prompt === GATE) return;
  await promptBox(page).press("ControlOrMeta+a");
  await page.keyboard.type(prompt);
  await expect(promptBox(page)).toHaveValue(prompt);
  await leaveField(page);
}

async function start(page: Page) {
  await pressStart(page);
  expect((await nexusState(page)).booted).toBe(true);
}

/* Later fixes do not treat the two prompts the same, so each has all its own expected values, even
   those that are the same today. `box` is the prompt box before START. */
const WITH_PROMPT = [
  {
    name: "the default prompt",
    prompt: GATE,
    guestBeforeStart: {
      beforeStart: { ...CHOSE_GUEST, connections: [], log: ["GATE · GUEST ACCESS !"] },
      box: GUEST,
      afterStart: { ...CHOSE_GUEST, connections: [open(GUEST)], log: ["GATE · GUEST ACCESS !", STARTED] },
    },
    guestAfterStart: {
      ...CHOSE_GUEST, connections: [closed(GATE), open(GUEST)], log: [STARTED, "GATE · GUEST ACCESS !", RECONNECTING],
    },
    noProfiles: AS_GUEST_AT_START,
    heardBeforeStart: {
      beforeStart: { ...UNKNOWN, connections: [], log: [] },
      box: GATE,
      afterStart: { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] },
    },
  },
  {
    name: "a custom prompt",
    prompt: CUSTOM,
    guestBeforeStart: {
      beforeStart: { ...CHOSE_GUEST, connections: [], log: ["GATE · GUEST ACCESS !"] },
      box: CUSTOM,
      afterStart: { ...CHOSE_GUEST, connections: [open(CUSTOM)], log: ["GATE · GUEST ACCESS !", STARTED] },
    },
    guestAfterStart: {
      ...CHOSE_GUEST, connections: [open(CUSTOM)], log: [STARTED, "GATE · GUEST ACCESS !"],
    },
    noProfiles: {
      ...MADE_GUEST, connections: [open(CUSTOM)], log: ["GATE · NO VOICE PROFILES · GUEST ACCESS", STARTED],
    },
    heardBeforeStart: {
      beforeStart: { ...UNKNOWN, connections: [], log: [] },
      box: CUSTOM,
      afterStart: { ...UNKNOWN, connections: [open(CUSTOM)], log: [STARTED] },
    },
  },
];

for (const { name, prompt, guestBeforeStart, guestAfterStart, noProfiles, heardBeforeStart } of WITH_PROMPT) {
  test.describe(`with ${name}`, () => {
    test("G before START", async ({ page, chat }) => {
      const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
      await openHome(page);
      await speaker.delivered();
      await choosePrompt(page, prompt);
      await check(page, chat, { ...UNKNOWN, connections: [], log: [] });

      await page.keyboard.press("g");
      await check(page, chat, guestBeforeStart.beforeStart);
      await expect(promptBox(page)).toHaveValue(guestBeforeStart.box);

      await start(page);
      await check(page, chat, guestBeforeStart.afterStart);
    });

    test("G after START", async ({ page, chat }) => {
      const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
      await openHome(page);
      await speaker.delivered();
      await choosePrompt(page, prompt);
      await start(page);
      await check(page, chat, { ...UNKNOWN, connections: [open(prompt)], log: [STARTED] });

      await page.keyboard.press("g");
      await check(page, chat, guestAfterStart);
    });

    test("no voice profiles", async ({ page, chat }) => {
      const speaker = await MockSpeaker.install(page, { profiles: [] });
      await openHome(page);
      await speaker.delivered();
      await choosePrompt(page, prompt);
      await check(page, chat, { ...UNKNOWN, connections: [], log: [] });
      await expect(promptBox(page)).toHaveValue(prompt);

      await start(page);
      await check(page, chat, noProfiles);
    });

    // repro/b4.spec.ts sends one old result and then a status. Here two new results arrive, and the
    // whole log, the prompt box and every connection are checked.
    test("two results for Sam before START do not count, not even after it", async ({ page, chat }) => {
      const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
      await openHome(page);
      await speaker.delivered();
      await choosePrompt(page, prompt);
      await speaker.hear("Sam", 0.6);
      await check(page, chat, { ...UNKNOWN, connections: [], log: [] });
      await expect(promptBox(page)).toHaveValue(prompt);

      await speaker.hear("Sam", 0.61);
      await check(page, chat, heardBeforeStart.beforeStart);
      await expect(promptBox(page)).toHaveValue(heardBeforeStart.box);

      await start(page);
      await check(page, chat, heardBeforeStart.afterStart);
      // the page looks at the latest result again
      await speaker.setProfiles(["Sam", "Alex"]);
      await check(page, chat, heardBeforeStart.afterStart);
      // a new one of the same conversation is the first that counts
      await speaker.hear("Sam", 0.62);
      await check(page, chat, heardBeforeStart.afterStart);
    });
  });
}

/* The prompts above are typed. */
for (const [name, profiles] of [["G after START", ["Sam"]], ["no voice profiles", []]] as [string, string[]][]) {
  test(`a preset other than the gate is kept: ${name}`, async ({ page, chat }) => {
    const speaker = await MockSpeaker.install(page, { profiles });
    await openHome(page);
    await speaker.delivered();
    await page.getByRole("button", { name: "Assistant", exact: true }).click();
    const preset = await promptBox(page).inputValue();
    expect(["", GATE, GUEST]).not.toContain(preset);
    await start(page);
    if (profiles.length === 0) {
      await check(page, chat, {
        ...MADE_GUEST, connections: [open(preset)], log: ["GATE · NO VOICE PROFILES · GUEST ACCESS", STARTED],
      });
      return;
    }
    await check(page, chat, { ...UNKNOWN, connections: [open(preset)], log: [STARTED] });
    await page.keyboard.press("g");
    await check(page, chat, { ...CHOSE_GUEST, connections: [open(preset)], log: [STARTED, "GATE · GUEST ACCESS !"] });
  });
}

/* The default prompt is covered below. After START there is no prompt box to check. */
test("two results for Sam after START, with a custom prompt", async ({ page, chat }) => {
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await openHome(page);
  await speaker.delivered();
  await choosePrompt(page, CUSTOM);
  await start(page);
  await expect(promptBox(page)).toHaveCount(0);
  speaker.startConversation();
  await speaker.hear("Sam", 0.6);
  await check(page, chat, { ...UNKNOWN, connections: [open(CUSTOM)], log: [STARTED] });
  await speaker.hear("Sam", 0.61);
  await check(page, chat, {
    ...verified("Sam", 0.61, "ID · SAM ✓ 0.61"), connections: [closed(CUSTOM), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.61 !", RECONNECTING],
  });
});

/* As in the real order, the result after START is from a new conversation. */
test("one result for Sam before START and one after it do not verify Sam, but the next one does", async ({ page, chat }) => {
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await openHome(page);
  await speaker.delivered();
  await speaker.hear("Sam", 0.6);
  await check(page, chat, { ...UNKNOWN, connections: [], log: [] });
  await start(page);
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
  speaker.startConversation();
  await speaker.hear("Sam", 0.61);
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
  await speaker.hear("Sam", 0.62);
  await check(page, chat, {
    ...verified("Sam", 0.62, "ID · SAM ✓ 0.62"), connections: [closed(GATE), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.62 !", RECONNECTING],
  });
  // a new socket would have received an earlier result again
  expect((await socketCounts(page, "/api/speaker")).map((socket) => [socket.opened, socket.received, socket.closed])).toEqual([[1, 4, 0]]);
});

test("removing the last voice profile before START makes the user a guest only at START", async ({ page, chat }) => {
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await openHome(page);
  await speaker.delivered();
  await check(page, chat, { ...UNKNOWN, connections: [], log: [] });
  await speaker.setProfiles([]);
  await check(page, chat, { ...UNKNOWN, connections: [], log: [] });
  await start(page);
  await check(page, chat, AS_GUEST_AT_START);
});

/* The default prompt is covered by repro/b3.spec.ts. This uses the normal clock, so the wait may
   already have ended when the state can first be read. A test on the stopped clock, below, checks
   what comes before. */
test("no speaker service, with a custom prompt", async ({ page, chat }) => {
  // no mock: the static server must refuse /api/speaker, so it never opens
  await openHome(page);
  const sockets = () => socketCounts(page, "/api/speaker");
  await expect.poll(async () => (await sockets()).some((socket) => socket.closed > 0)).toBe(true);
  await choosePrompt(page, CUSTOM);
  await check(page, chat, { ...UNKNOWN, connections: [], log: [] });

  await start(page);
  await expect.poll(async () => (await nexusState(page)).identity.status, { timeout: 15_000 }).toBe("guest");
  // a missing reconnect has no event to wait for, so always watch for as long as repro/b3.spec.ts
  await page.waitForTimeout(5_000);
  await check(page, chat, {
    ...MADE_GUEST, connections: [open(CUSTOM)], log: [STARTED, "GATE · NO SPEAKER SERVICE · GUEST ACCESS"],
  });
  expect((await sockets()).filter((socket) => socket.opened > 0)).toEqual([]);
});

/* G only reconnects once `booted` is set, and only results from after that count. */
test("START sets `booted` and is logged before the first connection is made", async ({ page, chat }) => {
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await openHome(page);
  await speaker.delivered();
  type OrderWindow = typeof window & { __nexus: { get(): NexusState }; __e2eOrder: { booted: boolean; log: string[] }[] };
  await page.evaluate(() => {
    const w = window as OrderWindow;
    const made: OrderWindow["__e2eOrder"] = w.__e2eOrder = [];
    w.WebSocket = new Proxy(w.WebSocket, {
      construct(target, args: ConstructorParameters<typeof WebSocket>) {
        const { booted, log } = w.__nexus.get();
        if (String(args[0]).includes("/api/chat")) made.push({ booted, log: log.map(({ k, v }) => `${k} · ${v}`) });
        return new target(...args);
      },
    });
  });
  await start(page);
  await chatSettled(page, chat);
  const made = await page.evaluate(() => (window as OrderWindow).__e2eOrder);
  expect(made.map(({ booted, log }) => ({ booted, log: log.filter((entry) => entry.startsWith("NEXUS")) })))
    .toEqual([{ booted: true, log: ["NEXUS · SESSION START"] }]);
});

/* These results are all new and belong to one conversation, after START. */
const heard = test.extend<{ speaker: MockSpeaker; hear: (name: string, score: number) => ReturnType<typeof shown> }>({
  speaker: async ({ page, chat }, use) => {
    const speaker = await MockSpeaker.install(page, { profiles: ["Sam", "Alex"] });
    await openHome(page);
    await speaker.delivered();
    await start(page);
    speaker.startConversation();
    await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
    await use(speaker);
    expect((await socketCounts(page, "/api/speaker")).map((socket) => [socket.opened, socket.closed]),
      "every result arrived on the same socket").toEqual([[1, 0]]);
  },
  hear: async ({ page, speaker }, use) => {
    await use(async (name, score) => {
      await speaker.hear(name, score);
      return shown(page);
    });
  },
});

heard("two results for Sam reconnect once, and later only Sam's results change the score", async ({ page, chat, hear }) => {
  expect(await hear("Sam", 0.6)).toEqual(UNKNOWN);
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
  expect(await hear("Sam", 0.61)).toEqual(verified("Sam", 0.61, "ID · SAM ✓ 0.61"));
  const after = { connections: [closed(GATE), open(SAM)], log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.61 !", RECONNECTING] };
  await check(page, chat, { ...verified("Sam", 0.61, "ID · SAM ✓ 0.61"), ...after });

  expect(await hear("Sam", 0.72)).toEqual(verified("Sam", 0.72, "ID · SAM ✓ 0.72"));
  expect(await hear("Alex", 0.9)).toEqual(verified("Sam", 0.72, "ID · SAM ✓ 0.72"));
  expect(await hear("Alex", 0.91)).toEqual(verified("Sam", 0.72, "ID · SAM ✓ 0.72"));
  // even one that would not have been enough to verify Sam
  expect(await hear("Sam", 0.2)).toEqual(verified("Sam", 0.2, "ID · SAM ✓ 0.20"));
  await check(page, chat, { ...verified("Sam", 0.2, "ID · SAM ✓ 0.20"), ...after });
});

/* Only the service knows its threshold (repro/b6.spec.ts). At 0.30 it names Sam with 0.32. */
heard("two results below 0.35 verify Sam, because the service named Sam", async ({ page, chat, hear }) => {
  expect(await hear("Sam", 0.31)).toEqual(UNKNOWN);
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
  expect(await hear("Sam", 0.32)).toEqual(verified("Sam", 0.32, "ID · SAM ✓ 0.32"));
  await check(page, chat, {
    ...verified("Sam", 0.32, "ID · SAM ✓ 0.32"), connections: [closed(GATE), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.32 !", RECONNECTING],
  });
});

/* At 0.40 it names nobody with 0.38, although Sam is the closest match. */
heard("results that name nobody do not verify the closest match, however high the score is", async ({ page, chat, speaker }) => {
  for (const score of [0.38, 0.38, 0.9]) {
    await speaker.hearUnsure("Sam", score);
    await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
  }
});

heard("the latest score is kept, even if the first one was lower", async ({ page, chat, hear }) => {
  expect(await hear("Sam", 0.34)).toEqual(UNKNOWN);
  expect(await hear("Sam", 0.6)).toEqual(verified("Sam", 0.6, "ID · SAM ✓ 0.60"));
  await check(page, chat, {
    ...verified("Sam", 0.6, "ID · SAM ✓ 0.60"), connections: [closed(GATE), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.60 !", RECONNECTING],
  });
});

heard("a result for someone else starts the count again", async ({ page, chat, hear }) => {
  expect(await hear("Alex", 0.6)).toEqual(UNKNOWN);
  expect(await hear("Sam", 0.6)).toEqual(UNKNOWN);
  expect(await hear("Alex", 0.6)).toEqual(UNKNOWN);
  expect(await hear("Alex", 0.6)).toEqual(verified("Alex", 0.6, "ID · ALEX ✓ 0.60"));
  await check(page, chat, {
    ...verified("Alex", 0.6, "ID · ALEX ✓ 0.60"), connections: [closed(GATE), open(ALEX)],
    log: [STARTED, "GATE · IDENTITY LOCKED · ALEX 0.60 !", RECONNECTING],
  });
});

/* A status after one result for Sam does not count the result again, but may leave no profiles. */
heard("a status does not count the last result again", async ({ page, chat, speaker, hear }) => {
  expect(await hear("Sam", 0.6)).toEqual(UNKNOWN);
  await speaker.setProfiles(["Sam"]);
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
  expect(await hear("Sam", 0.61)).toEqual(verified("Sam", 0.61, "ID · SAM ✓ 0.61"));
});

/* The page does not look at the list of profiles when it counts. These messages are made up: it is
   not known whether the real service can name someone who is not on its list. */
heard("two results verify someone who has no voice profile", async ({ page, chat, speaker, hear }) => {
  await speaker.setProfiles(["Sam"]);
  expect(await hear("Alex", 0.6)).toEqual(UNKNOWN);
  expect(await hear("Alex", 0.61)).toEqual(verified("Alex", 0.61, "ID · ALEX ✓ 0.61"));
  await check(page, chat, {
    ...verified("Alex", 0.61, "ID · ALEX ✓ 0.61"), connections: [closed(GATE), open(ALEX)],
    log: [STARTED, "GATE · IDENTITY LOCKED · ALEX 0.61 !", RECONNECTING],
  });
});

/* repro/b5.spec.ts checks only the identity, and uses a silence. Here a voice is not recognised. */
heard("a result that names nobody clears the count", async ({ page, chat, speaker, hear }) => {
  expect(await hear("Sam", 0.6)).toEqual(UNKNOWN);
  await speaker.send("unrecognised");
  expect(await hear("Sam", 0.61)).toEqual(UNKNOWN);
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
  expect(await hear("Sam", 0.62)).toEqual(verified("Sam", 0.62, "ID · SAM ✓ 0.62"));
  await check(page, chat, {
    ...verified("Sam", 0.62, "ID · SAM ✓ 0.62"), connections: [closed(GATE), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.62 !", RECONNECTING],
  });
});

heard("another conversation starts the count again", async ({ page, chat, speaker, hear }) => {
  expect(await hear("Sam", 0.6)).toEqual(UNKNOWN);
  speaker.startConversation();
  expect(await hear("Sam", 0.61)).toEqual(UNKNOWN);
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
  expect(await hear("Sam", 0.62)).toEqual(verified("Sam", 0.62, "ID · SAM ✓ 0.62"));
});

heard("a status that removes Sam's profile does not count the last result again either", async ({ page, chat, speaker, hear }) => {
  expect(await hear("Sam", 0.6)).toEqual(UNKNOWN);
  await speaker.setProfiles(["Alex"]);
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
});

heard("having no voice profiles is checked before the last result", async ({ page, chat, speaker, hear }) => {
  expect(await hear("Sam", 0.6)).toEqual(UNKNOWN);
  await speaker.setProfiles([]);
  await check(page, chat, {
    ...MADE_GUEST, connections: [closed(GATE), open(GUEST)],
    log: [STARTED, "GATE · NO VOICE PROFILES · GUEST ACCESS", RECONNECTING],
  });
});

heard("once Sam is verified, results naming nobody and having no voice profiles change nothing", async ({ page, chat, speaker, hear }) => {
  expect(await hear("Sam", 0.6)).toEqual(UNKNOWN);
  expect(await hear("Sam", 0.61)).toEqual(verified("Sam", 0.61, "ID · SAM ✓ 0.61"));
  const asSam = {
    ...verified("Sam", 0.61, "ID · SAM ✓ 0.61"), connections: [closed(GATE), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.61 !", RECONNECTING],
  };
  await check(page, chat, asSam);
  for (const sample of ["conversationEnd", "quiet", "unrecognised"] as const) {
    await speaker.send(sample);
    await check(page, chat, asSam);
  }
  await speaker.setProfiles([]);
  await check(page, chat, asSam);
  await speaker.send("noProfiles");
  await check(page, chat, asSam);
});

heard("G does nothing once Sam is verified", async ({ page, chat, hear }) => {
  expect(await hear("Sam", 0.6)).toEqual(UNKNOWN);
  expect(await hear("Sam", 0.61)).toEqual(verified("Sam", 0.61, "ID · SAM ✓ 0.61"));
  const asSam = {
    ...verified("Sam", 0.61, "ID · SAM ✓ 0.61"), connections: [closed(GATE), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.61 !", RECONNECTING],
  };
  await check(page, chat, asSam);
  await page.keyboard.press("g");
  expect((await nexusState(page)).lastCommand, "the key must arrive").toMatchObject({ source: "key", text: "g → GUEST MODE" });
  await check(page, chat, asSam);
});

test.describe("G without voice profiles", () => {
  const pressG = async (page: Page) => {
    await page.keyboard.press("g");
    expect((await nexusState(page)).lastCommand, "the key must arrive").toMatchObject({ source: "key", text: "g → GUEST MODE" });
  };

  test("before START, it still chooses guest", async ({ page, chat }) => {
    const speaker = await MockSpeaker.install(page, { profiles: [] });
    await openHome(page);
    await speaker.delivered();
    await check(page, chat, { ...UNKNOWN, connections: [], log: [] });
    await pressG(page);
    await check(page, chat, { ...CHOSE_GUEST, connections: [], log: ["GATE · GUEST ACCESS !"] });
    await expect(promptBox(page)).toHaveValue(GUEST);
    await start(page);
    await check(page, chat, { ...CHOSE_GUEST, connections: [open(GUEST)], log: ["GATE · GUEST ACCESS !", STARTED] });
  });

  // G is reported, but the page has already made the user a guest
  test("after START, it does nothing", async ({ page, chat }) => {
    const speaker = await MockSpeaker.install(page, { profiles: [] });
    await openHome(page);
    await speaker.delivered();
    await start(page);
    await check(page, chat, AS_GUEST_AT_START);
    await pressG(page);
    await check(page, chat, AS_GUEST_AT_START);
  });
});

heard("results do nothing once the user is a guest", async ({ page, chat, hear }) => {
  await page.keyboard.press("g");
  await check(page, chat, AS_GUEST_AFTER_START);
  expect(await hear("Sam", 0.6)).toEqual(CHOSE_GUEST);
  expect(await hear("Sam", 0.61)).toEqual(CHOSE_GUEST);
  await check(page, chat, AS_GUEST_AFTER_START);
});

test.describe("while the service is still loading", () => {
  const loading = test.extend<{ service: HeldSpeaker }>({
    service: [async ({ page, chat }, use) => {
      const service = await HeldSpeaker.install(page);
      await openHome(page);
      await service.open();
      await service.status({ ready: false, profiles: [] });
      // no profiles yet, but that only counts once the service is ready
      await check(page, chat, { ...UNKNOWN, connections: [], log: [] });
      await use(service);
    }, { auto: true }],
  });

  loading("G before START, also when the service is ready later", async ({ page, chat, service }) => {
    await page.keyboard.press("g");
    await check(page, chat, { ...CHOSE_GUEST, connections: [], log: ["GATE · GUEST ACCESS !"] });
    await start(page);
    const asGuest = { ...CHOSE_GUEST, connections: [open(GUEST)], log: ["GATE · GUEST ACCESS !", STARTED] };
    await check(page, chat, asGuest);
    await service.status({ ready: true, profiles: [] });
    await check(page, chat, asGuest);
  });

  loading("G after START", async ({ page, chat }) => {
    await start(page);
    await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
    await page.keyboard.press("g");
    await check(page, chat, AS_GUEST_AFTER_START);
  });

  // the real service sends no results until it is ready, so this is only the page's own rule
  loading("two results still verify Sam", async ({ page, chat, service }) => {
    await service.status({ ready: false, profiles: ["Sam"] });
    await check(page, chat, { ...UNKNOWN, connections: [], log: [] });
    await start(page);
    await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
    await service.hear("Sam", 0.6);
    await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
    await service.hear("Sam", 0.61);
    await check(page, chat, {
      ...verified("Sam", 0.61, "ID · SAM ✓ 0.61"), connections: [closed(GATE), open(SAM)],
      log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.61 !", RECONNECTING],
    });
  });
});

for (const [field, find] of [
  ["the prompt box", promptBox],
  ["the name field", (page: Page) => page.getByPlaceholder("名字")],
] as const) {
  test(`typing g in ${field} does not choose guest`, async ({ page, chat }) => {
    const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
    await openHome(page);
    await speaker.delivered();
    const box = find(page);
    await box.press("ControlOrMeta+a");
    await page.keyboard.type("gG");
    await expect(box).toHaveValue("gG");
    await expect(box).toBeFocused();
    expect((await nexusState(page)).lastCommand).toBeNull();
    await check(page, chat, { ...UNKNOWN, connections: [], log: [] });

    // the same key does choose guest once the field has lost focus
    await leaveField(page);
    await page.keyboard.press("g");
    await check(page, chat, { ...CHOSE_GUEST, connections: [], log: ["GATE · GUEST ACCESS !"] });
    await expect(box).toHaveValue("gG");
  });
}

/* ---- the wait for the speaker service ---- */

/* The clock is stopped on the home page, where the service has not answered yet. */
const waiting = test.extend<{ service: HeldSpeaker; clock: StoppedClock }>({
  clock: async ({ page, chat }, use) => {
    expect(chat.connections).toEqual([]);
    await use(await StoppedClock.install(page));
  },
  service: [async ({ page, clock }, use) => {
    const service = await HeldSpeaker.install(page);
    await openHome(page);
    await clock.stop();
    await use(service);
  }, { auto: true }],
});

const SAM_READY = { ready: true, profiles: ["Sam"] };

type NexusWindow = typeof window & {
  __nexus: {
    subscribe(listener: (state: NexusState) => void): () => void;
    onIntent(listener: (intent: Intent, source: IntentSource) => void): () => void;
  };
};

/** Change the shared state. The page is already in Embodied, so only the last command changes. */
async function update(page: Page) {
  const listener = await page.evaluateHandle(() => {
    const intents: string[] = [];
    return { intents, stop: (window as NexusWindow).__nexus.onIntent(({ kind }, source) => { intents.push(`${kind} by ${source}`); }) };
  });
  await page.keyboard.press("1");
  expect(await listener.evaluate(({ intents, stop }) => { stop(); return intents; }), "the key must arrive once").toEqual(["home by key"]);
  expect((await nexusState(page)).lastCommand).toMatchObject({ source: "key", text: "1 → HOME" });
}

waiting("START, the microphone and pings still work when the clock is stopped", async ({ page, chat, clock }) => {
  const now = () => page.evaluate(() => [Date.now(), performance.now()]);
  const stopped = await now();
  await start(page);
  await expect.poll(() => chat.connections[0].audioFrames).toBeGreaterThan(0);
  const audioFrames = chat.connections[0].audioFrames;
  await expect.poll(async () => (await socketCounts(page, "/api/chat"))[0].received, "the handshake and two pings").toBeGreaterThan(2);
  expect(chat.connections[0].audioFrames).toBeGreaterThan(audioFrames);
  expect(await now()).toEqual(stopped);

  // by this clock, longer than the page allows a conversation to be silent
  for (let i = 0; i < 3; i++) await clock.pass(6000);
  expect((await now()).map((time, i) => time - stopped[i])).toEqual([18_000, 18_000]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

waiting("without the microphone, START starts neither the session nor the wait", async ({ page, chat, clock }) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("refused by the test", "NotAllowedError"));
  });
  await page.getByRole("button", { name: "START", exact: true }).click();
  await expect(page.getByText("Please enable your microphone before proceeding")).toBeVisible();
  expect((await nexusState(page)).booted).toBe(false);
  expect(await clock.seen()).toEqual(["unknown"]);
  await update(page);
  await clock.pass(6000);
  expect((await nexusState(page)).booted).toBe(false);
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.resume();
  await check(page, chat, { ...UNKNOWN, connections: [], log: [] });
});

waiting("the wait starts at START and ends after exactly 6000 ms, once", async ({ page, chat, clock }) => {
  await clock.pass(7000);
  await update(page);
  await clock.pass(7000);
  expect(await clock.seen()).toEqual(["unknown"]);

  await start(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 14000"]);
  await clock.pass(3000);
  await update(page);
  await clock.pass(2999);
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.pass(1);
  expect(await clock.seen()).toEqual(["guest", "ends at 20000"]);
  await update(page);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

/* As on the normal clock, above, an attempt to connect has failed before START. Here the mock
   refuses it, and leaves the next one unanswered. */
waiting("with a custom prompt, the user stays unknown until the wait ends", async ({ page, chat, service, clock }) => {
  await service.refuse();
  await choosePrompt(page, CUSTOM);
  await start(page);
  await expect.poll(() => chat.connections.length).toBe(1);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
  expect({
    ...(await shown(page)),
    connections: chat.connections.map(({ textPrompt, open: isOpen }) => ({ prompt: textPrompt, open: isOpen })),
    log: relevantLog(await nexusState(page)),
  }).toEqual({ ...UNKNOWN, connections: [open(CUSTOM)], log: [STARTED] });
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["guest", "ends at 6000"]);
  await clock.resume();
  await check(page, chat, {
    ...MADE_GUEST, connections: [open(CUSTOM)], log: [STARTED, "GATE · NO SPEAKER SERVICE · GUEST ACCESS"],
  });
});

/* Both may be saved at once. How many times the state changes is not checked. */
waiting("when the wait ends, the user is never logged as a guest before becoming one", async ({ page, chat, clock }) => {
  await start(page);
  const changes = await page.evaluateHandle(() => {
    const list: string[] = [];
    let last: NexusState | null = null;
    (window as NexusWindow).__nexus.subscribe((now) => {
      const { status, method } = now.identity;
      if (last && last.identity.status !== status) list.push(`identity: ${status}/${method}`);
      for (const entry of now.log) {
        if (last && entry.k === "GATE" && !last.log.includes(entry)) list.push(`log: ${entry.v}`);
      }
      last = { ...now, identity: { ...now.identity } };
    });
    return list;
  });
  await clock.pass(6000);
  expect(await changes.jsonValue()).toEqual(["identity: guest/none", "log: NO SPEAKER SERVICE · GUEST ACCESS"]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

waiting("G does nothing once the wait has made the user a guest", async ({ page, chat, clock }) => {
  await start(page);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["guest", "starts at 0", "ends at 6000"]);
  await page.keyboard.press("g");
  expect((await nexusState(page)).lastCommand, "the key must arrive").toMatchObject({ source: "key", text: "g → GUEST MODE" });
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

waiting("a failed attempt to connect does not change the wait", async ({ page, chat, service, clock }) => {
  await start(page);
  await clock.pass(1000);
  await service.refuse();
  expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
  await clock.pass(4999);
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.pass(1);
  expect(await clock.seen()).toEqual(["guest", "ends at 6000"]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

waiting("G during the wait does not cancel it, and nothing changes when it ends", async ({ page, chat, clock }) => {
  await start(page);
  await clock.pass(3000);
  await page.keyboard.press("g");
  expect(await clock.seen()).toEqual(["guest", "starts at 0"]);
  await clock.pass(2999);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.pass(1);
  expect(await clock.seen()).toEqual(["guest", "ends at 6000"]);
  await clock.resume();
  await check(page, chat, AS_GUEST_AFTER_START);
});

waiting("after G during the wait, a service that opens and sends a status does not cancel it", async ({ page, chat, service, clock }) => {
  await start(page);
  await clock.pass(3000);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
  await page.keyboard.press("g");
  expect(await clock.seen()).toEqual(["guest"]);
  await service.open();
  expect(await clock.seen()).toEqual(["guest"]);
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.pass(2999);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.pass(1);
  expect(await clock.seen()).toEqual(["guest", "ends at 6000"]);
  await clock.resume();
  await check(page, chat, AS_GUEST_AFTER_START);
});

/* The key is reported as a command first, while the identity is still unknown. */
waiting("G itself starts the wait again after the service cancelled it", async ({ page, chat, service, clock }) => {
  await start(page);
  await clock.pass(1000);
  await service.open();
  expect(await clock.seen()).toEqual(["unknown", "starts at 0", "is cancelled at 1000"]);
  await page.keyboard.press("g");
  expect(await clock.seen()).toEqual(["guest", "starts at 1000"]);
  await update(page);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.pass(5999);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.pass(1);
  expect(await clock.seen()).toEqual(["guest", "ends at 7000"]);
  await clock.resume();
  await check(page, chat, AS_GUEST_AFTER_START);
});

waiting("no wait starts when G was pressed before START", async ({ page, chat, clock }) => {
  await page.keyboard.press("g");
  expect(await clock.seen()).toEqual(["guest"]);
  await start(page);
  expect(await clock.seen()).toEqual(["guest"]);
  await update(page);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.resume();
  await check(page, chat, { ...CHOSE_GUEST, connections: [open(GUEST)], log: ["GATE · GUEST ACCESS !", STARTED] });
});

waiting("once the wait has made the user a guest, a service that opens and hears Sam changes nothing", async ({ page, chat, service, clock }) => {
  await start(page);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["guest", "starts at 0", "ends at 6000"]);
  await service.open();
  expect(await clock.seen()).toEqual(["guest"]);
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["guest"]);
  await service.hear("Sam", 0.6);
  expect(await clock.seen()).toEqual(["guest"]);
  await service.hear("Sam", 0.61);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

waiting("a service that opens cancels the wait, and closing it does not start another, but an update does", async ({ page, chat, service, clock }) => {
  await start(page);
  await clock.pass(3000);
  await service.open();   // it sends nothing
  expect(await clock.seen()).toEqual(["unknown", "starts at 0", "is cancelled at 3000"]);
  await clock.pass(500);
  await service.close();
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.pass(8000);
  expect(await clock.seen()).toEqual(["unknown"]);

  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 11500"]);
  await clock.pass(5999);
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.pass(1);
  expect(await clock.seen()).toEqual(["guest", "ends at 17500"]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

waiting("after a wait ends with the service available, no other starts until the service opens again", async ({ page, chat, service, clock }) => {
  await start(page);
  await clock.pass(3000);
  await service.open();
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0", "is cancelled at 3000"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 3000"]);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["unknown", "ends at 9000"]);

  await update(page);
  await service.close();
  await update(page);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["unknown"]);

  await service.open();
  expect(await clock.seen()).toEqual(["unknown"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 15000"]);
  await service.close();
  await clock.pass(5999);
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.pass(1);
  expect(await clock.seen()).toEqual(["guest", "ends at 21000"]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

waiting("after a wait ends with the service available, a status or a result also allows another", async ({ page, chat, service, clock }) => {
  const LOADING = { ready: false, profiles: [] };
  await service.open();
  await service.status(LOADING);
  await start(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["unknown", "ends at 6000"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown"]);

  await service.status(LOADING);
  expect(await clock.seen()).toEqual(["unknown"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 6000"]);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["unknown", "ends at 12000"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown"]);

  await service.quiet();
  expect(await clock.seen()).toEqual(["unknown"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 12000"]);
  // a status from a service that is still loading cancels the wait too
  await service.status({ ready: false, profiles: ["Sam"] });
  expect(await clock.seen()).toEqual(["unknown", "is cancelled at 12000"]);
  await clock.resume();
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
});

waiting("a key, the model, the language menu or a typed command starts the wait again, a status cancels it, and closing does not", async ({ page, chat, service, clock }) => {
  await start(page);
  await clock.pass(1000);
  await service.open();
  expect(await clock.seen()).toEqual(["unknown", "starts at 0", "is cancelled at 1000"]);
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["unknown"]);

  await update(page);   // a key
  expect(await clock.seen()).toEqual(["unknown", "starts at 1000"]);
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["unknown", "is cancelled at 1000"]);

  chat.say("Hello there.");   // a sentence from the model
  await expect.poll(async () => (await nexusState(page)).lastModelLine).toBe("Hello there.");
  expect(await clock.seen()).toEqual(["unknown", "starts at 1000"]);
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["unknown", "is cancelled at 1000"]);

  await page.locator("#ntop select").selectOption("ja-JP");   // the language menu
  expect(await clock.seen()).toEqual(["unknown", "starts at 1000"]);
  await clock.pass(1000);
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["unknown", "is cancelled at 2000"]);

  await page.locator("#ncmd-input").fill("xyzzy");
  expect(await clock.seen()).toEqual(["unknown"]);
  await page.locator("#ncmd-input").press("Enter");   // a typed command that matches nothing
  expect(await clock.seen()).toEqual(["unknown", "starts at 2000"]);
  await clock.pass(1000);
  await service.close();
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.pass(4999);
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.pass(1);
  expect(await clock.seen()).toEqual(["guest", "ends at 8000"]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

waiting.describe("with speech recognition", () => {
  waiting.use({ speech: true });

  waiting("a new log entry alone starts the wait again", async ({ page, chat, service, clock }) => {
    await start(page);
    await clock.pass(100);   // the fake recogniser starts by timer
    await expect.poll(async () => (await nexusState(page)).inputs.speech).toBe("on");
    expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
    chat.say("Hello there my friend.");
    await expect.poll(async () => (await nexusState(page)).lastModelLine).toBe("Hello there my friend.");
    await service.open();
    await service.status(SAM_READY);
    expect(await clock.seen()).toEqual(["unknown", "is cancelled at 100"]);

    // the page takes this for an echo of the model, so it is logged but is not a command
    const { log: logBefore, ...before } = await nexusState(page);
    await say(page, "hello there my friend");
    const { log, ...after } = await nexusState(page);
    expect(after, "only the log may change").toEqual(before);
    expect(after.lastCommand).toBeNull();
    expect(log).toEqual([
      ...logBefore, { t: expect.any(Number), k: "ASR", v: "ECHO DROPPED · hello there my friend", hot: false },
    ]);
    expect(await clock.seen()).toEqual(["unknown", "starts at 100"]);
    await clock.pass(6000);
    expect(await clock.seen()).toEqual(["unknown", "ends at 6100"]);
    await clock.resume();
    await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
  });
});

waiting("the wait also runs, once, when the service was available but still loading before START", async ({ page, chat, service, clock }) => {
  await service.open();
  await service.status({ ready: false, profiles: [] });
  expect(await clock.seen()).toEqual(["unknown"]);
  await start(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["unknown", "ends at 6000"]);
  await service.close();
  await update(page);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.resume();
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
});

waiting("a service that was available before START, but closes during the wait, makes the user a guest", async ({ page, chat, service, clock }) => {
  await service.open();
  await service.status(SAM_READY);
  await start(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
  await clock.pass(3000);
  await service.close();
  await clock.pass(2999);
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.pass(1);
  expect(await clock.seen()).toEqual(["guest", "ends at 6000"]);
  await clock.resume();
  await check(page, chat, NO_SERVICE);
});

/* The service sends nothing after START, and the page's clock stands still. */
waiting("a ready service without profiles at START makes the user a guest at once, without a wait", async ({ page, chat, service, clock }) => {
  await service.open();
  await service.status({ ready: true, profiles: [] });
  await update(page);
  await clock.pass(7000);
  expect(await clock.seen()).toEqual(["unknown"]);
  const { received } = (await socketCounts(page, "/api/speaker"))[0];

  await start(page);
  expect(await clock.seen()).toEqual(["guest"]);
  expect((await socketCounts(page, "/api/speaker"))[0].received).toBe(received);
  await update(page);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.resume();
  await check(page, chat, AS_GUEST_AT_START);
});

waiting("a service without profiles that answers during the wait makes the user a guest", async ({ page, chat, service, clock }) => {
  await start(page);
  await clock.pass(3000);
  await service.open();
  expect(await clock.seen()).toEqual(["unknown", "starts at 0", "is cancelled at 3000"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 3000"]);
  await service.status({ ready: true, profiles: [] });
  expect(await clock.seen()).toEqual(["guest", "is cancelled at 3000"]);
  await update(page);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["guest"]);
  await clock.resume();
  await check(page, chat, {
    ...MADE_GUEST, connections: [closed(GATE), open(GUEST)],
    log: [STARTED, "GATE · NO VOICE PROFILES · GUEST ACCESS", RECONNECTING],
  });
});

waiting("results cancel the wait, and it never starts again once Sam is verified", async ({ page, chat, service, clock }) => {
  await start(page);
  await service.open();
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0", "is cancelled at 0"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
  await clock.pass(1000);
  await service.hear("Sam", 0.6);
  expect(await clock.seen()).toEqual(["unknown", "is cancelled at 1000"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 1000"]);
  await clock.pass(1000);
  await service.hear("Sam", 0.61);
  expect(await clock.seen()).toEqual(["verified", "is cancelled at 2000"]);
  await update(page);
  await service.close();
  await update(page);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["verified"]);
  await clock.resume();
  await check(page, chat, {
    ...verified("Sam", 0.61, "ID · SAM ✓ 0.61"), connections: [closed(GATE), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.61 !", RECONNECTING],
  });
});

waiting("a result naming nobody or someone else also cancels the wait", async ({ page, chat, service, clock }) => {
  await start(page);
  await service.open();
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0", "is cancelled at 0"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
  await clock.pass(1000);
  await service.quiet();
  expect(await clock.seen()).toEqual(["unknown", "is cancelled at 1000"]);
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 1000"]);
  await clock.pass(1000);
  await service.hear("Alex", 0.6);
  expect(await clock.seen()).toEqual(["unknown", "is cancelled at 2000"]);
  // also when the count starts again for another name
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 2000"]);
  await clock.pass(1000);
  await service.hear("Sam", 0.6);
  expect(await clock.seen()).toEqual(["unknown", "is cancelled at 3000"]);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["unknown"]);
  await clock.resume();
  await check(page, chat, { ...UNKNOWN, connections: [open(GATE)], log: [STARTED] });
});

/* The service sends its latest result again when the page connects again. */
waiting("after the service closes and opens again, a repeated result does not count, but the next one does", async ({ page, chat, service, clock }) => {
  const stillUnknown = async (...steps: string[]) => {
    expect(await clock.seen()).toEqual(["unknown", ...steps]);
    expect(await shown(page)).toEqual(UNKNOWN);
    expect(relevantLog(await nexusState(page))).toEqual([STARTED]);
    expect(chat.connections.map((connection) => [connection.textPrompt, connection.open])).toEqual([[GATE, true]]);
  };
  await service.open();
  await service.status(SAM_READY);
  await start(page);
  await stillUnknown("starts at 0");
  await service.hear("Sam", 0.6);
  await stillUnknown("is cancelled at 0");
  await service.close();
  await stillUnknown();
  await clock.pass(2000);   // the page connects again by timer
  await stillUnknown();
  await service.open();
  await stillUnknown();
  await service.status(SAM_READY);
  await stillUnknown();
  for (let i = 0; i < 2; i++) {
    await service.again();
    await stillUnknown();
  }

  await service.hear("Sam", 0.61);
  expect(await clock.seen()).toEqual(["verified"]);
  expect(await shown(page)).toEqual(verified("Sam", 0.61, "ID · SAM ✓ 0.61"));
  await clock.resume();
  await check(page, chat, {
    ...verified("Sam", 0.61, "ID · SAM ✓ 0.61"), connections: [closed(GATE), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.61 !", RECONNECTING],
  });
});

waiting("results missed while the service was closed start the count again", async ({ page, chat, service, clock }) => {
  await service.open();
  await service.status(SAM_READY);
  await start(page);
  await service.hear("Sam", 0.6);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0", "is cancelled at 0"]);
  await service.close();
  service.missed(2);   // they may have named someone else
  await clock.pass(2000);
  await service.open();
  await service.status(SAM_READY);
  await service.hear("Sam", 0.61);
  expect(await clock.seen()).toEqual(["unknown"]);
  expect(await shown(page)).toEqual(UNKNOWN);

  await service.hear("Sam", 0.62);
  expect(await clock.seen()).toEqual(["verified"]);
  await clock.resume();
  await check(page, chat, {
    ...verified("Sam", 0.62, "ID · SAM ✓ 0.62"), connections: [closed(GATE), open(SAM)],
    log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.62 !", RECONNECTING],
  });
});

/* Sam enrolled while the page was not connected, so its last status still says nobody has. */
for (const [name, startFirst] of [["while the service is closed", true], ["before the new status", false]] as const) {
  waiting(`START ${name} does not use the status from before it closed`, async ({ page, chat, service, clock }) => {
    await service.open();
    await service.status({ ready: true, profiles: [] });
    await service.close();
    if (startFirst) await start(page);
    await clock.pass(2000);   // the page connects again by timer
    await service.open();
    if (!startFirst) await start(page);
    expect(await clock.seen()).toEqual(startFirst
      ? ["unknown", "starts at 0", "is cancelled at 2000"] : ["unknown", "starts at 2000"]);
    await service.status(SAM_READY);
    expect(await clock.seen()).toEqual(startFirst ? ["unknown"] : ["unknown", "is cancelled at 2000"]);
    await service.hear("Sam", 0.6);
    expect(await clock.seen()).toEqual(["unknown"]);
    await service.hear("Sam", 0.61);
    expect(await clock.seen()).toEqual(["verified"]);
    await clock.resume();
    await check(page, chat, {
      ...verified("Sam", 0.61, "ID · SAM ✓ 0.61"), connections: [closed(GATE), open(SAM)],
      log: [STARTED, "GATE · IDENTITY LOCKED · SAM 0.61 !", RECONNECTING],
    });
  });
}

/* ---- after the conversation has ended ---- */

/* The page must not start another one, which would send more from the microphone, until the user
   asks for it. These tests use the gate prompt; with any other, nothing would reconnect. */

const newConversation = (page: Page) => page.getByRole("button", { name: "New Conversation" });

const END: [string, (page: Page, chat: MockChat) => Promise<void>][] = [
  ["the user pressed Disconnect", async (page) => { await page.getByRole("button", { name: "Disconnect" }).click(); }],
  ["the server ended it", (_page, chat) => chat.end()],
];

/** The conversation has carried audio before it ends. */
async function end(page: Page, chat: MockChat, how = END[0][1]) {
  await expect.poll(() => chat.connections[0].audioFrames).toBeGreaterThan(0);
  await how(page, chat);
  await expect(newConversation(page)).toBeVisible();
  await expect.poll(() => chat.connections[0].open).toBe(false);
}

/** A connection that is not made has no event to wait for, so watch for as long as
    repro/b3.spec.ts. Another conversation would also replace this button. */
async function staysEnded(page: Page, chat: MockChat, log: string[]) {
  const { audioFrames } = chat.connections[0];
  await page.waitForTimeout(5_000);
  expect({
    ...(await shown(page)),
    connections: chat.connections.map(({ textPrompt, open: isOpen }) => ({ prompt: textPrompt, open: isOpen })),
    log: relevantLog(await nexusState(page)),
  }).toEqual({ ...MADE_GUEST, connections: [closed(GATE)], log });
  expect((await socketCounts(page, "/api/chat")).map((socket) => [socket.opened, socket.closed])).toEqual([[1, 1]]);
  expect(chat.connections[0].audioFrames).toBe(audioFrames);
  await expect(newConversation(page)).toBeVisible();
}

for (const [name, how] of END) {
  waiting(`the wait starts no other conversation after ${name}`, async ({ page, chat, clock }) => {
    await start(page);
    await clock.pass(2000);
    await end(page, chat, how);
    await clock.pass(3999);
    expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
    await clock.pass(1);
    expect(await clock.seen()).toEqual(["guest", "ends at 6000"]);
    await page.clock.resume();   // not clock.resume(), which waits for a ping
    await staysEnded(page, chat, [STARTED, "GATE · NO SPEAKER SERVICE · GUEST ACCESS"]);
  });
}

waiting("a service that closes after Disconnect starts no other conversation, even after another wait", async ({ page, chat, service, clock }) => {
  await service.open();
  await service.status(SAM_READY);
  await start(page);
  await service.status(SAM_READY);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0", "is cancelled at 0"]);
  await end(page, chat);
  await service.close();
  await update(page);
  expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
  await clock.pass(6000);
  expect(await clock.seen()).toEqual(["guest", "ends at 6000"]);
  await page.clock.resume();
  await staysEnded(page, chat, [STARTED, "GATE · NO SPEAKER SERVICE · GUEST ACCESS"]);
});

heard("removing the last voice profile after Disconnect starts no other conversation", async ({ page, chat, speaker }) => {
  await end(page, chat);
  await speaker.setProfiles([]);
  await staysEnded(page, chat, [STARTED, "GATE · NO VOICE PROFILES · GUEST ACCESS"]);
});

/* Every event of the first conversation's socket happens in one task, so React can draw only the
   last one. The relay can cause this: it accepts the page's connection before it connects to the
   remote server, and closes it if that fails. Later sockets reach the mock. */
async function endFirstSocketAtOnce(page: Page, events: ("open" | "handshake")[]) {
  await page.evaluate((before) => {
    let first = true;
    window.WebSocket = new Proxy(window.WebSocket, {
      construct(target, args: ConstructorParameters<typeof WebSocket>) {
        if (!first || !String(args[0]).includes("/api/chat")) return new target(...args);
        first = false;
        const socket = Object.assign(new EventTarget(), { readyState: 0, binaryType: "blob", send() {}, close() {} });
        // not a timer, because the page's clock is stopped
        const task = new MessageChannel();
        task.port1.onmessage = () => {
          for (const event of before) {
            socket.readyState = 1;
            socket.dispatchEvent(event === "open" ? new Event("open")
              : new MessageEvent("message", { data: new Uint8Array([0]).buffer }));
          }
          socket.readyState = 3;
          socket.dispatchEvent(new CloseEvent("close"));
        };
        task.port2.postMessage(null);
        return socket;
      },
    });
  }, events);
}

for (const [name, events] of [
  ["opens and closes at once", ["open"]],
  ["opens, sends the handshake and closes at once", ["open", "handshake"]],
  ["is refused before it opens", []],
] as [string, ("open" | "handshake")[]][]) {
  waiting(`a first conversation that ${name} stays ended`, async ({ page, chat, clock }) => {
    await endFirstSocketAtOnce(page, events);
    await page.getByRole("button", { name: "START", exact: true }).click();
    await expect(newConversation(page)).toBeVisible();
    expect(await clock.seen()).toEqual(["unknown", "starts at 0"]);
    await clock.pass(6000);
    expect(await clock.seen()).toEqual(["guest", "ends at 6000"]);
    await page.clock.resume();
    await page.waitForTimeout(5_000);
    expect({
      ...(await shown(page)),
      connections: chat.connections.map(({ textPrompt, open: isOpen }) => ({ prompt: textPrompt, open: isOpen })),
      log: relevantLog(await nexusState(page)),
    }).toEqual({ ...MADE_GUEST, connections: [], log: [STARTED, "GATE · NO SPEAKER SERVICE · GUEST ACCESS"] });
    expect((await socketCounts(page, "/api/chat")).map((socket) => [socket.opened, socket.closed]))
      .toEqual([[events.length > 0 ? 1 : 0, 1]]);
    await expect(newConversation(page)).toBeVisible();
  });
}

/* A conversation that has not opened yet has the same status as one that has ended. This one must
   reconnect, but only once it opens. */
base("a guest made while the first conversation is still connecting gets the guest prompt once it opens", async ({ page, context }) => {
  const network = await blockExternal(context);
  const chat = await MockChat.install(page, { holdFirst: true });
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await prepareBrowser(page);
  await openHome(page);
  await speaker.delivered();
  await page.getByRole("button", { name: "START", exact: true }).click();
  const opened = async () => (await socketCounts(page, "/api/chat")).map((socket) => socket.opened);
  await expect.poll(opened).toEqual([0]);

  await speaker.setProfiles([]);
  expect(await shown(page)).toEqual(MADE_GUEST);
  await page.waitForTimeout(1_000);   // a reconnect that is not made has no event
  expect(await opened()).toEqual([0]);
  expect(chat.connections).toEqual([]);
  expect(relevantLog(await nexusState(page))).toEqual([STARTED, "GATE · NO VOICE PROFILES · GUEST ACCESS"]);

  chat.release();
  await check(page, chat, {
    ...MADE_GUEST, connections: [closed(GATE), open(GUEST)],
    log: [STARTED, "GATE · NO VOICE PROFILES · GUEST ACCESS", RECONNECTING],
  });
  expect(network.unexpected).toEqual([]);
});
