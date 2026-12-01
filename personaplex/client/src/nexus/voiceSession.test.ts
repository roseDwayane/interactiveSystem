/* Who the voice session port talks to, and in which order. */
import { afterEach, beforeEach, expect, test } from "vitest";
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
