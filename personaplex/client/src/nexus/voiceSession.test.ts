/* Who the voice session port talks to, in which order, and which conversations it reconnects. */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { visualBus } from "../particles/visualBus";
import { nexusBus } from "./bus";
import { registerVoiceSession, voiceSession } from "./voiceSession";

let calls: string[], remove: () => void, stop: () => void;
let started = false;   // the page keeps one session and shows the conversation later

/** A session that lists its calls under its own name. */
const session = (name: string) => {
  let prompt = `${name}'s prompt`;
  return {
    prompt: () => prompt,
    setPrompt(text: string) { prompt = text; calls.push(`${name}: prompt ${text}`); },
    reconnect() { calls.push(`${name}: reconnect`); },
    started: () => started,
  };
};

beforeEach(() => {
  calls = [];
  started = false;
  remove = () => {};
  let last = nexusBus.get().log;
  stop = nexusBus.subscribe(({ log }) => {
    for (const entry of log) if (!last.includes(entry)) calls.push(`log: ${entry.k} ${entry.v} ${entry.hot}`);
    last = log;
  });
});
afterEach(() => { remove(); stop(); });

test("without a session, there is no prompt, and nothing happens or is logged", () => {
  expect(voiceSession.prompt()).toBeNull();
  voiceSession.setPrompt("Hello.");
  voiceSession.reconnect();
  voiceSession.reconnectWhenOpen();
  expect(calls).toEqual([]);
  expect(voiceSession.prompt()).toBeNull();
});

test("the prompt is set, then the session reconnects, and only then is it logged", () => {
  remove = registerVoiceSession(session("first"));
  expect(voiceSession.prompt()).toBe("first's prompt");
  voiceSession.setPrompt("Hello.");
  expect(voiceSession.prompt()).toBe("Hello.");
  voiceSession.reconnect();
  expect(calls).toEqual(["first: prompt Hello.", "first: reconnect", "log: VOICE RECONNECTING WITH NEW PERSONA false"]);
});

test("START is not checked", () => {
  expect(nexusBus.get().booted).toBe(false);
  remove = registerVoiceSession(session("first"));
  voiceSession.reconnect();
  expect(calls).toEqual(["first: reconnect", "log: VOICE RECONNECTING WITH NEW PERSONA false"]);
});

test("a session that was taken away is no longer used", () => {
  registerVoiceSession(session("first"))();
  expect(voiceSession.prompt()).toBeNull();
  voiceSession.setPrompt("Hello.");
  voiceSession.reconnect();
  expect(calls).toEqual([]);
});

test("the newest session is used, and taking away an older one does not remove it", () => {
  const removeFirst = registerVoiceSession(session("first"));
  remove = registerVoiceSession(session("second"));
  removeFirst();
  expect(voiceSession.prompt()).toBe("second's prompt");
  voiceSession.reconnect();
  expect(calls).toEqual(["second: reconnect", "log: VOICE RECONNECTING WITH NEW PERSONA false"]);
});

/* Each reconnect sends more from the microphone, so it needs proof that a conversation is open. */
describe("a reconnect that waits for an open conversation", () => {
  const RECONNECTED = ["first: reconnect", "log: VOICE RECONNECTING WITH NEW PERSONA false"];
  const status = (...statuses: Parameters<typeof visualBus.setSocketStatus>[0][]) => {
    for (const next of statuses) visualBus.setSocketStatus(next);
  };
  /** The bus also reports changes that are not about the conversation. */
  const otherChange = () => {
    visualBus.setMicAnalyser({} as AnalyserNode);
    visualBus.setMicAnalyser(null);
  };
  beforeEach(() => {
    status("disconnected");
    remove = registerVoiceSession(session("first"));
  });
  afterEach(() => { status("disconnected"); });

  test("happens at once before the first conversation, and not again when it opens", () => {
    voiceSession.reconnectWhenOpen();
    expect(calls).toEqual(RECONNECTED);
    started = true;
    status("connecting", "disconnected", "connected");
    expect(calls).toEqual(RECONNECTED);
  });

  test.each(["connecting", "connected"] as const)("happens at once while the status is %s, and not again", (now) => {
    started = true;
    status(now);
    voiceSession.reconnectWhenOpen();
    expect(calls).toEqual(RECONNECTED);
    status("disconnected", "connecting", "connected");
    expect(calls).toEqual(RECONNECTED);
  });

  // React can draw both changes at once, so connecting may never be reported
  test.each(["connecting", "connected"] as const)("waits for one that is still opening, until its status is %s", (next) => {
    started = true;
    voiceSession.reconnectWhenOpen();
    voiceSession.reconnectWhenOpen();
    otherChange();
    expect(calls).toEqual([]);
    status(next);
    expect(calls).toEqual(RECONNECTED);
    status("disconnected", "connecting", "connected");
    expect(calls).toEqual(RECONNECTED);
  });

  test("also waits if it is asked for between two statuses, when the page reports disconnected for a moment", () => {
    started = true;
    status("connecting", "disconnected");
    voiceSession.reconnectWhenOpen();
    expect(calls).toEqual([]);
    status("connected");
    expect(calls).toEqual(RECONNECTED);
  });

  test.each<[string, Parameters<typeof status>]>([
    ["was open", ["connecting", "disconnected", "connected", "disconnected"]],
    ["was never reported as open", []],
  ])("never happens for a conversation that has ended and %s", (_name, before) => {
    started = true;
    status(...before);
    voiceSession.reconnectWhenOpen();
    otherChange();
    status("disconnected");
    expect(calls).toEqual([]);
  });

  test("is dropped when another reconnect happens first", () => {
    started = true;
    voiceSession.reconnectWhenOpen();
    voiceSession.reconnect();
    expect(calls).toEqual(RECONNECTED);
    status("connecting", "connected");
    expect(calls).toEqual(RECONNECTED);
  });

  test("is dropped with its session", () => {
    started = true;
    voiceSession.reconnectWhenOpen();
    remove();
    remove = registerVoiceSession(session("second"));
    status("connecting");
    expect(calls).toEqual([]);
  });

  test("is kept when an older session is taken away", () => {
    started = true;
    const removeFirst = remove;
    remove = registerVoiceSession(session("second"));
    voiceSession.reconnectWhenOpen();
    removeFirst();
    status("connecting");
    expect(calls).toEqual(["second: reconnect", "log: VOICE RECONNECTING WITH NEW PERSONA false"]);
  });
});

test("a plain reconnect needs no open conversation", () => {
  started = true;
  remove = registerVoiceSession(session("first"));
  visualBus.setSocketStatus("connected");
  visualBus.setSocketStatus("disconnected");
  voiceSession.reconnect();
  expect(calls).toEqual(["first: reconnect", "log: VOICE RECONNECTING WITH NEW PERSONA false"]);
});
