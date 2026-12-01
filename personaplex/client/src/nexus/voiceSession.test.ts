/* Who the voice session port talks to, in which order, and when a conversation has ended. */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { visualBus } from "../particles/visualBus";
import { nexusBus } from "./bus";
import { registerVoiceSession, voiceSession } from "./voiceSession";

let calls: string[], remove: () => void, stop: () => void;

/** A session that lists its calls under its own name. */
const session = (name: string) => {
  let prompt = `${name}'s prompt`;
  return {
    prompt: () => prompt,
    setPrompt(text: string) { prompt = text; calls.push(`${name}: prompt ${text}`); },
    reconnect() { calls.push(`${name}: reconnect`); },
  };
};

beforeEach(() => {
  calls = [];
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

/* The bus remembers its status between these tests, so each starts by asking for a new conversation
   and leaving it as it is before it opens. */
describe("whether the conversation has ended", () => {
  const status = (...statuses: Parameters<typeof visualBus.setSocketStatus>[0][]) => {
    for (const next of statuses) visualBus.setSocketStatus(next);
  };
  beforeEach(() => {
    remove = registerVoiceSession(session("first"));
    status("disconnected");
    voiceSession.reconnect();
  });
  afterEach(() => { status("disconnected"); });

  test("not before it opens", () => {
    expect(voiceSession.ended()).toBe(false);
    visualBus.setMicAnalyser({} as AnalyserNode);   // the bus also reports other changes
    visualBus.setMicAnalyser(null);
    expect(voiceSession.ended()).toBe(false);
  });

  test("not while it is open, but once its status is disconnected again", () => {
    status("connecting");
    expect(voiceSession.ended()).toBe(false);
    // Conversation.tsx reports disconnected for a moment each time its status changes
    status("disconnected", "connected");
    expect(voiceSession.ended()).toBe(false);
    status("disconnected");
    expect(voiceSession.ended()).toBe(true);
  });

  test("also when it ended before the server answered", () => {
    status("connecting", "disconnected");
    expect(voiceSession.ended()).toBe(true);
  });

  test("also when the page never saw it connecting", () => {
    status("connected");   // React can draw both changes at once
    expect(voiceSession.ended()).toBe(false);
    status("disconnected");
    expect(voiceSession.ended()).toBe(true);
  });

  test("not after another one was asked for, even while the old one is still closing", () => {
    status("connecting", "connected");
    voiceSession.reconnect();
    visualBus.setMicAnalyser({} as AnalyserNode);   // the old status is reported again
    visualBus.setMicAnalyser(null);
    status("disconnected");   // the old one closes, and the new one has not opened yet
    expect(voiceSession.ended()).toBe(false);
    status("connecting", "connected", "disconnected");
    expect(voiceSession.ended()).toBe(true);
    voiceSession.reconnect();   // the one that ended
    expect(voiceSession.ended()).toBe(false);
  });

  test("not without a session", () => {
    status("connected", "disconnected");
    remove();
    expect(voiceSession.ended()).toBe(false);
  });
});
