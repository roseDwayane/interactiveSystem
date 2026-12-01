/* The bus outside a browser, and the ports it provides. Each test loads a new copy of it. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { NexusState } from "./types";

let bus: typeof import("./bus");

/* Node has its own `navigator`, so a bus that read it would still load here. */
beforeEach(async () => {
  expect(typeof window).toBe("undefined");
  vi.stubGlobal("navigator", new Proxy({}, { get() { throw new Error("the bus must not read navigator"); } }));
  vi.resetModules();
  bus = await import("./bus");
});
afterEach(() => { vi.unstubAllGlobals(); });

test("it loads without a browser and leaves nothing behind", () => {
  expect(bus.nexusBus.get()).toEqual({
    mode: "embodied",
    identity: { status: "unknown", name: null, score: 0, method: "none" },
    inputs: { camera: "off", speech: "off", speechLang: "en-US", cameraRequested: false, speechRequested: false },
    openedCard: null, lastCommand: null, lastModelLine: "", log: [], booted: false,
  });
  expect(globalThis).not.toHaveProperty("__nexus");
});

test("a subscriber is called at once and after each change, with a new copy, until it unsubscribes", () => {
  const { nexusBus } = bus;
  const seen: NexusState[] = [];
  const stop = nexusBus.subscribe((state) => { seen.push(state); });
  expect(seen).toEqual([nexusBus.get()]);
  nexusBus.setMode("world");
  nexusBus.log("ASR", "only a log entry");
  expect(seen.map(({ mode, log }) => [mode, log.length])).toEqual([["embodied", 0], ["world", 0], ["world", 1]]);
  expect(new Set([...seen, nexusBus.get()]).size).toBe(4);
  stop();
  nexusBus.setMode("embodied");
  expect(seen).toHaveLength(3);
});

test("the mode and the card are read live and saved together, with one notification", () => {
  const { navigationRepository, nexusBus } = bus;
  const navigation = navigationRepository.get();
  const seen: unknown[] = [];
  nexusBus.subscribe(({ mode, openedCard }) => { seen.push([mode, openedCard]); });
  navigationRepository.save({ mode: "assistant", openedCard: "MARKETS" });
  expect(seen).toEqual([["embodied", null], ["assistant", "MARKETS"]]);
  expect(navigation).toMatchObject({ mode: "assistant", openedCard: "MARKETS" });
  expect(navigationRepository.get()).toBe(navigation);
  nexusBus.setMode("world");
  expect(navigationRepository.get()).toMatchObject({ mode: "world", openedCard: "MARKETS" });
});

test("saving only what navigation knows changes nothing else", () => {
  const { navigationRepository, nexusBus } = bus;
  nexusBus.setBooted(true);
  const before = { ...nexusBus.get() };
  // the whole state also fits the type, and must not be saved as a whole
  const whole: NexusState = { ...before, mode: "world", booted: false };
  navigationRepository.save(whole);
  expect(nexusBus.get()).toEqual({ ...before, mode: "world" });
});

test("the identity can be read and saved", () => {
  const { identityRepository, nexusBus } = bus;
  const seen: string[] = [];
  nexusBus.subscribe(({ identity }) => { seen.push(identity.status); });
  const sam = { status: "verified", name: "Sam", score: 0.61, method: "voice" } as const;
  const saved = { identity: sam, hits: { name: "Sam", n: 2 }, last: { conversationId: "A", seq: 2 } };
  identityRepository.save(saved);
  expect(identityRepository.get()).toBe(saved);
  expect(nexusBus.get().identity).toEqual(sam);
  expect(seen).toEqual(["unknown", "verified"]);
});

test("every new identity object is announced, even with the same values, and old ones never change", () => {
  const { identityRepository, nexusBus } = bus;
  identityRepository.save({ ...identityRepository.get(), identity: { status: "verified", name: "Sam", score: 0.61, method: "voice" } });
  const before = nexusBus.get().identity, scores: number[] = [];
  nexusBus.subscribe(({ identity }) => { scores.push(identity.score); });
  for (let i = 0; i < 2; i++) identityRepository.save({ ...identityRepository.get(), identity: { ...before, score: 0.2 } });
  expect(scores).toEqual([0.61, 0.2, 0.2]);
  expect(before.score).toBe(0.61);
});

/* Otherwise, one result for an unknown user would start the wait it has just cancelled. */
test("saving only a new count tells nobody, and the shared state does not have it", () => {
  const { identityRepository, nexusBus, sessionStatus } = bus;
  const before = { ...nexusBus.get() };
  let updates = 0;
  nexusBus.subscribe(() => { updates++; });
  sessionStatus.onChange(() => { updates++; });
  identityRepository.save({ ...identityRepository.get(), hits: { name: "Sam", n: 1 } });
  expect(identityRepository.get().hits).toEqual({ name: "Sam", n: 1 });
  expect(updates).toBe(2);   // only the first calls, made at once
  expect(nexusBus.get()).toEqual(before);
});

test("log entries are highlighted only when asked", () => {
  bus.activityLog.write("DASH", "PAUSED");
  bus.activityLog.write("DASH", "RUNNING", false);
  bus.activityLog.write("MODE", "EMBODIED → WORLD", true);
  expect(bus.nexusBus.get().log.map(({ k, v, hot }) => [k, v, hot])).toEqual([
    ["DASH", "PAUSED", false], ["DASH", "RUNNING", false], ["MODE", "EMBODIED → WORLD", true],
  ]);
});

/* The wait for the speaker service can start after any of them, and not only when booted changes. */
test("onChange is called at once and after every update, until it is stopped", () => {
  const { nexusBus, sessionStatus } = bus;
  const seen: boolean[] = [];
  const stop = sessionStatus.onChange(() => { seen.push(sessionStatus.booted()); });
  expect(seen).toEqual([false]);
  nexusBus.log("ASR", "only a log entry");
  nexusBus.setBooted(true);
  nexusBus.setLastModelLine("Hello.");
  nexusBus.setInputs({ speech: "on" });
  nexusBus.reportCommand("help", "ui", true);
  expect(seen).toEqual([false, false, true, true, true, true]);
  stop();
  nexusBus.log("ASR", "one more");
  expect(seen).toHaveLength(6);
});
