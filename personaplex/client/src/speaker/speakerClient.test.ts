/* What the identity gate is told about each message, with a stand-in for the socket. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { SpeakerStatus } from "../nexus/ports";
import messages from "../../../personaplex_mlx/tests/fixtures/speaker_messages.json";
import type { SpeakerResult } from "./speakerClient";

const { recognised, unrecognised, quiet, noProfiles, conversationEnd } = messages.messages;

type Socket = { onopen(): void; onmessage(event: { data: string }): void; onclose(): void };
let sockets: Socket[];
let client: typeof import("./speakerClient");

beforeEach(async () => {
  sockets = [];
  vi.useFakeTimers();
  vi.stubGlobal("window", { location: { protocol: "http:", host: "test" } });
  vi.stubGlobal("WebSocket", class { constructor() { sockets.push(this as unknown as Socket); } });
  vi.resetModules();
  client = await import("./speakerClient");
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const evidenceOf = (result: object | null) => client.toEvidence(result as SpeakerResult | null);

describe("a result", () => {
  test("becomes evidence with only the four fields that decide who it is", () => {
    expect(evidenceOf(recognised)).toStrictEqual({ conversationId: "conversation-1", seq: 1, speaker: "Sam", score: 0.6 });
  });

  test("can also name nobody, whatever the reason", () => {
    for (const message of [unrecognised, quiet, noProfiles, conversationEnd]) {
      expect(evidenceOf(message)).toStrictEqual({ conversationId: "conversation-1", seq: message.seq, speaker: null, score: message.score });
    }
  });

  test("that names nobody never becomes the closest match, however high its score is", () => {
    for (const score of [0.38, 0.9]) {
      const unsure = { ...unrecognised, score, best: "Sam", scores: { Sam: score } };
      expect(evidenceOf(unsure)).toStrictEqual({ conversationId: "conversation-1", seq: unrecognised.seq, speaker: null, score });
    }
  });

  // a speaker service that was not restarted sends neither conversationId nor seq
  test.each(["conversationId", "seq", "speaker", "score"])("is not evidence without %s", (field) => {
    expect(evidenceOf({ ...recognised, [field]: undefined })).toBeNull();
    expect(evidenceOf(Object.fromEntries(Object.entries(recognised).filter(([name]) => name !== field)))).toBeNull();
  });

  test.each<[string, unknown[]]>([
    ["conversationId", ["", 1, null, {}]],
    ["seq", [0, -1, 1.5, NaN, Infinity, 2 ** 53, "1", null]],
    ["speaker", [1, {}, false]],
    ["score", ["0.6", null, NaN, Infinity, {}, true]],
  ])("is not evidence with another kind of %s", (field, values) => {
    for (const value of values) expect(evidenceOf({ ...recognised, [field]: value }), String(value)).toBeNull();
  });

  test("is not there yet", () => { expect(evidenceOf(null)).toBeNull(); });
});

test("the gate is told at once and after every message, until it stops listening, with the state at that time", () => {
  const { speakerClient, speakerSource } = client;
  const told: SpeakerStatus[] = [];
  const stop = speakerSource.subscribe((status) => { told.push(status); });
  const send = (message: object) => { sockets[0].onmessage({ data: JSON.stringify(message) }); };
  const evidence = { conversationId: "conversation-1", seq: 1, speaker: "Sam", score: 0.6 };
  const closed = { available: false, ready: false, profiles: [], evidence: null };
  const ready = { available: true, ready: true, profiles: ["Sam"], evidence: null };

  sockets[0].onopen();
  send(messages.messages.status);
  send(recognised);
  send(messages.messages.status);
  send({ ...recognised, seq: undefined });
  send(recognised);
  sockets[0].onclose();   // which forgets everything the service said
  expect(told).toStrictEqual([
    closed, { ...closed, available: true }, ready, { ...ready, evidence }, { ...ready, evidence }, ready,
    { ...ready, evidence }, closed,
  ]);
  expect(speakerSource.get()).toStrictEqual(closed);
  expect(speakerClient.get().result).toBeNull();

  // everything else still gets the message as it was sent
  vi.advanceTimersByTime(2000);
  sockets[1].onopen();
  expect(speakerSource.get()).toStrictEqual({ ...closed, available: true });   // not what the first one said
  sockets[1].onmessage({ data: JSON.stringify(recognised) });
  expect(speakerClient.get().result).toEqual(recognised);
  expect(speakerSource.get().evidence).toEqual(evidence);

  // every close forgets, not only the first
  sockets[1].onmessage({ data: JSON.stringify({ ...messages.messages.status, profiles: [] }) });
  expect(speakerSource.get()).toStrictEqual({ ...ready, profiles: [], evidence });
  sockets[1].onclose();
  expect(speakerSource.get()).toStrictEqual(closed);

  const count = told.length;
  stop();
  vi.advanceTimersByTime(2000);
  sockets[2].onopen();
  expect(told).toHaveLength(count);
});
