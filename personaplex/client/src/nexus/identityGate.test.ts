/* How the user becomes verified or a guest, when the page reconnects, and how it waits for the
   speaker service. This includes behaviour that is thought to be wrong. As on the page, every new identity and every log entry
   updates the shared state, and any update can start the wait. identity.spec.ts checks some of
   these sequences on the real page. */
import { describe, expect, test } from "vitest";
import { createIdentityGate } from "./identityGate";
import type { SpeakerStatus } from "./ports";
import { NEXUS_GATE_PROMPT, NEXUS_GUEST_PROMPT, nexusOperatorPrompt } from "./prompts";
import { fakeIdentity, fakeScheduler, fakeSession, fakeSpeaker, fakeVoice } from "./testing/fakePorts";
import type { Identity, SpeakerEvidence } from "./types";

const UNKNOWN: Identity = { status: "unknown", name: null, score: 0, method: "none" };
const READY = { available: true, ready: true, profiles: ["Sam"] };

/** A started gate, and a list of everything it did, in order. */
function setUp(status: Partial<SpeakerStatus> = {}) {
  const calls: string[] = [];
  const session = fakeSession(), speaker = fakeSpeaker(status), scheduler = fakeScheduler();
  const identity = fakeIdentity(UNKNOWN, () => {
    const { status: now, name, score, method } = identity.get().identity;
    calls.push(`identity: ${now}/${name}/${score}/${method}`);
    session.update();
  });
  // the home page starts with the default prompt
  const voice = fakeVoice((method, ...args) => {
    const [prompt] = args;
    const name = prompt === NEXUS_GUEST_PROMPT ? "guest" : ["Sam", "Alex"].find((who) => prompt === nexusOperatorPrompt(who)) ?? prompt;
    calls.push(args.length > 0 ? `${method}: ${name}` : method);
  }, NEXUS_GATE_PROMPT);
  const gate = createIdentityGate({
    identity, speaker, session, voice,
    log: { write(kind, text, hot) { calls.push(`log: ${kind} · ${text}${hot ? " !" : ""}`); session.update(); } },
    scheduler: {
      schedule(run, ms) { calls.push(`wait ${ms}`); return scheduler.schedule(run, ms); },
      cancel(handle) { calls.push("cancel"); scheduler.cancel(handle); },
    },
  });
  const stop = gate.start();
  // each conversation numbers its results from 1
  const numbers = new Map<string, number>();
  const evidence = (name: string | null, score: number, conversationId = "A"): SpeakerEvidence => {
    const seq = (numbers.get(conversationId) ?? 0) + 1;
    numbers.set(conversationId, seq);
    return { conversationId, seq, speaker: name, score };
  };
  return {
    gate, session, speaker, scheduler, identity, voice, stop,
    /** What has happened since the last call. */
    seen: () => calls.splice(0),
    /** A new result. */
    hear: (name: string | null, score: number, conversationId?: string) => {
      speaker.set({ evidence: evidence(name, score, conversationId) });
    },
    evidence,
    status: () => identity.get().identity.status,
  };
}

/** The same after START, when a message has cancelled the wait. */
function setUpStarted(status: Partial<SpeakerStatus> = READY) {
  const it = setUp(status);
  it.session.start();
  it.speaker.set();
  expect(it.seen()).toEqual(["wait 6000", "cancel"]);
  return it;
}

const verified = (name: string, score: string) => [
  `identity: verified/${name}/${score}/voice`, `log: GATE · IDENTITY LOCKED · ${name.toUpperCase()} ${Number(score).toFixed(2)} !`,
  `setPrompt: ${name}`, "reconnect",
];
const NO_PROFILES = ["identity: guest/null/0/none", "log: GATE · NO VOICE PROFILES · GUEST ACCESS"];
const NO_SERVICE = ["identity: guest/null/0/none", "log: GATE · NO SPEAKER SERVICE · GUEST ACCESS"];
const OTHER_PROMPTS = ["Say good night.", NEXUS_GUEST_PROMPT, null];
const CHOSE_GUEST = ["identity: guest/null/0/manual", "log: GATE · GUEST ACCESS !"];

describe("the speaker service's results", () => {
  test("two for Sam after START save, log, set the prompt and reconnect, once", () => {
    const { session, seen, hear } = setUp(READY);
    session.start();
    expect(seen()).toEqual(["wait 6000"]);
    hear("Sam", 0.6);
    expect(seen()).toEqual(["cancel"]);
    hear("Sam", 0.614);
    expect(seen()).toEqual(verified("Sam", "0.614"));
  });

  test("a status does not count the latest result again, even if it removes Sam's profile", () => {
    const { speaker, seen, hear } = setUpStarted();
    hear("Sam", 0.6);
    for (const profiles of [["Sam", "Alex"], ["Alex"]]) speaker.set({ profiles });
    expect(seen()).toEqual([]);
    hear("Sam", 0.61);
    expect(seen()).toEqual(verified("Sam", "0.61"));
  });

  test("none from before START count, even when the latest one is sent again after START", () => {
    const { session, speaker, seen, hear } = setUp(READY);
    for (const score of [0.6, 0.61, 0.62]) hear("Sam", score);
    speaker.set();
    expect(seen()).toEqual([]);
    session.start();
    for (let i = 0; i < 2; i++) speaker.set();
    hear("Sam", 0.63);
    expect(seen()).toEqual(["wait 6000", "cancel"]);
    hear("Sam", 0.64);
    expect(seen()).toEqual(verified("Sam", "0.64"));
  });

  test("one that was there when the page connected does not count after START", () => {
    const stale = { conversationId: "before", seq: 9, speaker: "Sam", score: 0.6 };
    const { session, speaker, seen } = setUp({ ...READY, evidence: stale });
    speaker.set({ evidence: { ...stale } });
    session.start();
    for (let i = 0; i < 3; i++) speaker.set({ evidence: { ...stale } });
    expect(seen()).toEqual(["wait 6000", "cancel"]);
  });

  test("ones missed while the service was closed start the count again", () => {
    const { speaker, seen, hear, evidence } = setUpStarted();
    hear("Sam", 0.6);
    speaker.set({ available: false, evidence: null });
    for (const name of ["Alex", "Alex"]) evidence(name, 0.6);   // sent, but not to this page
    speaker.set({ available: true });
    hear("Sam", 0.61);
    expect(seen()).toEqual([]);
    hear("Sam", 0.62);
    expect(seen()).toEqual(verified("Sam", "0.62"));
  });

  test("another conversation starts the count again", () => {
    const { seen, hear } = setUpStarted();
    for (const conversation of ["A", "B"]) hear("Sam", 0.6, conversation);
    expect(seen()).toEqual([]);
    hear("Sam", 0.61, "B");
    expect(seen()).toEqual(verified("Sam", "0.61"));
  });

  test("ones from two conversations that take turns verify nobody (B7)", () => {
    const { seen, hear } = setUpStarted();
    for (let i = 0; i < 3; i++) for (const conversation of ["A", "B"]) hear("Sam", 0.6, conversation);
    expect(seen()).toEqual([]);
  });

  test("one without complete evidence is ignored", () => {
    const { speaker, seen, hear, identity } = setUpStarted();
    hear("Sam", 0.6);
    const before = identity.get();
    for (let i = 0; i < 3; i++) speaker.set({ evidence: null });
    expect(seen()).toEqual([]);
    expect(identity.get()).toBe(before);
  });

  test("one that names nobody clears the count, so two more in a row are needed", () => {
    const { seen, hear } = setUpStarted();
    for (const name of ["Sam", null, "Sam"]) hear(name, 0.6);
    expect(seen()).toEqual([]);
    hear("Sam", 0.61);
    expect(seen()).toEqual(verified("Sam", "0.61"));
  });

  test("only the service decides whether a score is high enough", () => {
    const { seen, hear } = setUpStarted();
    for (const score of [0.32, 0.32]) hear("Sam", score);
    expect(seen()).toEqual(verified("Sam", "0.32"));
  });

  test("ones that name nobody verify nobody, however high the score is", () => {
    const { seen, hear } = setUpStarted();
    for (const score of [0.38, 0.9, 0.9]) hear(null, score);
    expect(seen()).toEqual([]);
  });

  test("someone without a profile can be verified", () => {
    const { seen, hear } = setUpStarted();
    for (const score of [0.6, 0.61]) hear("Alex", score);
    expect(seen()).toEqual(verified("Alex", "0.61"));
  });

  test("the count survives the service closing and opening again, but the result it sends again does not count", () => {
    const { speaker, seen, hear, evidence } = setUpStarted();
    const first = evidence("Sam", 0.6);
    speaker.set({ evidence: first });
    speaker.set({ available: false, evidence: null });
    speaker.set({ available: true });
    for (let i = 0; i < 3; i++) speaker.set({ evidence: { ...first } });
    expect(seen()).toEqual([]);
    hear("Sam", 0.61);
    expect(seen()).toEqual(verified("Sam", "0.61"));
  });

  test("nothing counts while the service is not available, but it does while it is loading", () => {
    const { session, speaker, seen, hear } = setUp();
    session.start();
    for (let i = 0; i < 3; i++) hear("Sam", 0.6);
    expect(seen()).toEqual(["wait 6000"]);
    speaker.set({ available: true });   // with the latest result
    expect(seen()).toEqual(["cancel"]);
    hear("Sam", 0.61);
    expect(seen()).toEqual(verified("Sam", "0.61"));
  });

  test("once Sam is verified, only Sam's results change anything, and only the score", () => {
    const { gate, session, speaker, scheduler, seen, hear } = setUp(READY);
    session.start();
    for (const score of [0.6, 0.61]) hear("Sam", score);
    seen();
    hear("Sam", 0.2);
    expect(seen()).toEqual(["identity: verified/Sam/0.2/voice"]);
    for (const name of ["Alex", "Alex", null]) hear(name, 0.9);
    speaker.set({ profiles: [], evidence: null });
    gate.requestGuest();
    session.update();
    speaker.set({ available: false });
    scheduler.pass(60_000);
    expect(seen()).toEqual([]);
    // even while the service is not available
    hear("Sam", 0.7);
    expect(seen()).toEqual(["identity: verified/Sam/0.7/voice"]);
    // and in the conversation that the reconnect started, whose numbers start again at 1
    hear("Sam", 0.8, "B");
    expect(seen()).toEqual(["identity: verified/Sam/0.8/voice"]);
  });
});

describe("no voice profiles", () => {
  const NONE = { ...READY, profiles: [] };
  const AS_GUEST = [...NO_PROFILES, "setPrompt: guest", "reconnect"];

  test("change nothing before START, whatever the service sends", () => {
    const { session, speaker, scheduler, voice, seen, hear } = setUp(NONE);
    speaker.set();
    hear(null, 0.1);
    for (const score of [0.6, 0.61]) hear("Sam", score);
    for (const status of [{ ready: false }, NONE, { available: false }, NONE]) speaker.set(status);
    session.update();
    scheduler.pass(60_000);
    expect(seen()).toEqual([]);
    expect(voice.prompt()).toBe(NEXUS_GATE_PROMPT);
  });

  test("make the user a guest at START, once, without a new message or a wait", () => {
    const { session, speaker, scheduler, seen } = setUp(NONE);
    session.start();
    expect(seen()).toEqual(AS_GUEST);
    expect(scheduler.waiting()).toBe(0);
    session.update();
    speaker.set();
    scheduler.pass(60_000);
    expect(seen()).toEqual([]);
  });

  test("are those at START: someone who enrols before it can be verified", () => {
    const { session, speaker, seen, hear } = setUp(NONE);
    speaker.set({ profiles: ["Sam"] });
    session.start();
    expect(seen()).toEqual(["wait 6000"]);
    hear("Sam", 0.6);
    expect(seen()).toEqual(["cancel"]);
    hear("Sam", 0.61);
    expect(seen()).toEqual(verified("Sam", "0.61"));
  });

  test("are those at START: removing the last one before it makes the user a guest then", () => {
    const { session, speaker, seen } = setUp(READY);
    speaker.set({ profiles: [] });
    expect(seen()).toEqual([]);
    session.start();
    expect(seen()).toEqual(AS_GUEST);
  });

  // closing clears the latest result, so only the gate can still know it when it is sent again
  test("do not make a result from before START count, even when it is sent again after START", () => {
    const { session, speaker, seen, hear, evidence } = setUp(NONE);
    const before = evidence("Sam", 0.6);
    speaker.set({ evidence: before });
    speaker.set({ available: false, evidence: null });
    session.start();
    for (let i = 0; i < 2; i++) speaker.set({ ...READY, evidence: { ...before } });
    hear("Sam", 0.61);
    expect(seen()).toEqual(["wait 6000", "cancel"]);
    hear("Sam", 0.62);
    expect(seen()).toEqual(verified("Sam", "0.62"));
  });

  test.each<[string, Partial<SpeakerStatus>]>([
    ["is still loading", { ready: false }], ["has closed", { available: false }],
  ])("do not count at START if the service %s, so the wait starts", (_name, change) => {
    const { session, speaker, seen } = setUp(NONE);
    speaker.set(change);
    session.start();
    expect(seen()).toEqual(["wait 6000"]);
    speaker.set(NONE);
    expect(seen()).toEqual(["cancel", ...AS_GUEST]);
  });

  test("are checked before the latest result", () => {
    const { speaker, seen, hear, evidence } = setUpStarted();
    hear("Sam", 0.6);
    speaker.set({ profiles: [], evidence: evidence("Sam", 0.61) });
    expect(seen()).toEqual(AS_GUEST);
  });

  test("keep any other prompt and do not reconnect, at START or after it", () => {
    for (const prompt of OTHER_PROMPTS) {
      for (const atStart of [true, false]) {
        const { session, speaker, voice, seen } = setUp(atStart ? NONE : READY);
        voice.type(prompt);
        session.start();
        speaker.set({ profiles: [] });
        expect(seen()).toEqual([...(atStart ? [] : ["wait 6000", "cancel"]), ...NO_PROFILES]);
        expect(voice.prompt()).toBe(prompt);
      }
    }
  });

  test("do not stop the user choosing to be a guest before START, which START does not change", () => {
    const { gate, session, speaker, seen } = setUp(NONE);
    gate.requestGuest();
    expect(seen()).toEqual([...CHOSE_GUEST, "setPrompt: guest"]);
    session.start();
    speaker.set();
    expect(seen()).toEqual([]);
  });

  test("cannot be undone: neither results nor G change such a guest", () => {
    const { gate, session, speaker, seen, hear } = setUp(NONE);
    session.start();
    seen();
    speaker.set({ profiles: ["Sam"] });
    for (const score of [0.6, 0.61]) hear("Sam", score);
    gate.requestGuest();
    expect(seen()).toEqual([]);
  });
});

describe("choosing to be a guest", () => {
  test("before START sets the guest prompt, but does not reconnect", () => {
    const { gate, session, seen } = setUp(READY);
    gate.requestGuest();
    expect(seen()).toEqual([...CHOSE_GUEST, "setPrompt: guest"]);
    session.start();
    gate.requestGuest();
    expect(seen()).toEqual([]);
  });

  test.each<[string, string | null]>([["one the user wrote", "Say good night."], ["the guest prompt", NEXUS_GUEST_PROMPT], ["none", null]])(
    "keeps any other prompt and does not reconnect, before or after START: %s", (_name, prompt) => {
      for (const started of [false, true]) {
        const { gate, session, voice, seen } = setUp(READY);
        voice.type(prompt);   // after the gate was created, as on the home page
        if (started) session.start();
        seen();
        gate.requestGuest();
        expect(seen()).toEqual(CHOSE_GUEST);
        expect(voice.prompt()).toBe(prompt);
      }
    });

  test("replaces the default prompt again if the user went back to it", () => {
    const { gate, voice, seen } = setUp(READY);
    for (const prompt of ["Say good night.", NEXUS_GATE_PROMPT]) voice.type(prompt);
    gate.requestGuest();
    expect(seen()).toEqual([...CHOSE_GUEST, "setPrompt: guest"]);
  });

  test("a verified user's prompt replaces even a custom one", () => {
    const { voice, seen, hear } = setUpStarted();
    voice.type("Say good night.");
    for (const score of [0.6, 0.61]) hear("Sam", score);
    expect(seen()).toEqual(verified("Sam", "0.61"));
  });

  test("after START sets the guest prompt, then reconnects", () => {
    const { gate, session, seen } = setUp(READY);
    session.start();
    expect(seen()).toEqual(["wait 6000"]);
    gate.requestGuest();
    expect(seen()).toEqual([...CHOSE_GUEST, "setPrompt: guest", "reconnect"]);
  });
});

/* Reconnecting would start another conversation and send more from the microphone. */
describe("once the conversation has ended", () => {
  test("having no voice profiles sets the guest prompt, but does not reconnect", () => {
    const { speaker, voice, seen } = setUpStarted();
    voice.end();   // after the gate was created and START
    speaker.set({ profiles: [] });
    expect(seen()).toEqual([...NO_PROFILES, "setPrompt: guest"]);
  });

  test("the end of the wait sets the guest prompt, but does not reconnect", () => {
    const { session, scheduler, voice, seen } = setUp();
    session.start();
    scheduler.pass(5999);
    voice.end();   // after the wait started
    scheduler.pass(1);
    expect(seen()).toEqual(["wait 6000", ...NO_SERVICE, "setPrompt: guest"]);
  });

  test("any other prompt stays", () => {
    const { speaker, voice, seen } = setUpStarted();
    voice.type("Say good night.");
    voice.end();
    speaker.set({ profiles: [] });
    expect(seen()).toEqual(NO_PROFILES);
  });

  // both are older behaviour
  test("choosing guest still starts another conversation", () => {
    const { gate, voice, seen } = setUpStarted();
    voice.end();
    gate.requestGuest();
    expect(seen()).toEqual([...CHOSE_GUEST, "setPrompt: guest", "reconnect"]);
  });

  test("being verified still starts another conversation", () => {
    const { voice, seen, hear } = setUpStarted();
    voice.end();
    for (const score of [0.6, 0.61]) hear("Sam", score);
    expect(seen()).toEqual(verified("Sam", "0.61"));
  });
});

describe("the wait for the speaker service", () => {
  test("starts at START, is not restarted by updates, and ends after 6000 ms, once, with one reconnect to the guest prompt", () => {
    const { session, scheduler, seen } = setUp();
    session.update();
    scheduler.pass(60_000);
    expect(seen()).toEqual([]);
    session.start();
    expect(seen()).toEqual(["wait 6000"]);
    scheduler.pass(3000);
    session.update();
    scheduler.pass(2999);
    expect(seen()).toEqual([]);
    scheduler.pass(1);
    expect(seen()).toEqual([...NO_SERVICE, "setPrompt: guest", "reconnect"]);
    session.update();
    scheduler.pass(60_000);
    expect(seen()).toEqual([]);
  });

  test("keeps any other prompt when it ends, and does not reconnect", () => {
    for (const prompt of OTHER_PROMPTS) {
      const { session, scheduler, voice, seen } = setUp();
      session.start();
      voice.type(prompt);   // the prompt that counts is the one when the wait ends
      scheduler.pass(6000);
      expect(seen()).toEqual(["wait 6000", ...NO_SERVICE]);
      expect(voice.prompt()).toBe(prompt);
    }
  });

  test("is cancelled by a service that answers. Closing does not start another, but the next update does", () => {
    const { session, speaker, scheduler, seen } = setUp();
    session.start();
    scheduler.pass(3000);
    speaker.set({ available: true });
    expect(seen()).toEqual(["wait 6000", "cancel"]);
    speaker.set({ available: false });
    scheduler.pass(60_000);
    expect(seen()).toEqual([]);
    session.update();
    expect(seen()).toEqual(["wait 6000"]);
    scheduler.pass(5999);
    expect(seen()).toEqual([]);
    scheduler.pass(1);
    expect(seen()).toEqual([...NO_SERVICE, "setPrompt: guest", "reconnect"]);
  });

  test("every message cancels it, whatever it says, but none starts another, even when its result counts", () => {
    const { session, speaker, scheduler, seen, hear } = setUp(READY);
    session.start();
    seen();
    const messages = [() => { speaker.set(); }, () => { hear(null, 0.1); }, () => { hear("Alex", 0.6); }, () => { hear("Sam", 0.6); }];
    for (const message of messages) {
      message();
      expect(seen()).toEqual(["cancel"]);
      expect(scheduler.waiting()).toBe(0);
      session.update();
      expect(seen()).toEqual(["wait 6000"]);
    }
  });

  test("can start while the service is available. When it ends nothing happens, and only a message allows another", () => {
    const { session, speaker, scheduler, seen, status } = setUp(READY);
    session.start();
    scheduler.pass(6000);
    session.update();
    speaker.set({ available: false });
    session.update();
    scheduler.pass(60_000);
    expect(seen()).toEqual(["wait 6000"]);
    expect(status()).toBe("unknown");
    speaker.set({ available: true });
    expect(seen()).toEqual(["cancel"]);   // a wait that has already ended
    session.update();
    expect(seen()).toEqual(["wait 6000"]);
  });

  test("changes nothing when it ends with a service that is still loading", () => {
    const { session, scheduler, seen } = setUp({ available: true });
    session.start();
    scheduler.pass(6000);
    session.update();
    expect(seen()).toEqual(["wait 6000"]);
  });

  test("makes the user a guest if the service closes during it, even one that was ready", () => {
    const { session, speaker, scheduler, seen } = setUp(READY);
    session.start();
    scheduler.pass(3000);
    speaker.set({ available: false });
    scheduler.pass(3000);
    expect(seen()).toEqual(["wait 6000", ...NO_SERVICE, "setPrompt: guest", "reconnect"]);
  });

  test("is not cancelled by G or, after that, by the service, and changes nothing when it ends", () => {
    const { gate, session, speaker, scheduler, seen } = setUp();
    session.start();
    scheduler.pass(3000);
    gate.requestGuest();
    expect(seen()).toEqual(["wait 6000", ...CHOSE_GUEST, "setPrompt: guest", "reconnect"]);
    speaker.set(READY);
    expect(scheduler.waiting()).toBe(1);
    speaker.set({ available: false });
    scheduler.pass(3000);
    expect(scheduler.waiting()).toBe(0);
    expect(seen()).toEqual([]);
  });

  test("does not start for someone who is already known, and a later service changes nothing", () => {
    const { gate, session, speaker, seen, hear } = setUp();
    gate.requestGuest();
    expect(seen()).toEqual([...CHOSE_GUEST, "setPrompt: guest"]);
    session.start();
    session.update();
    speaker.set(READY);
    for (const score of [0.6, 0.61]) hear("Sam", score);
    expect(seen()).toEqual([]);
  });

  test("a guest from the wait stays a guest", () => {
    const { gate, session, speaker, scheduler, seen, hear } = setUp();
    session.start();
    scheduler.pass(6000);
    seen();
    speaker.set(READY);
    for (const score of [0.6, 0.61]) hear("Sam", score);
    gate.requestGuest();
    expect(seen()).toEqual([]);
  });
});

test("stopping cancels the wait, and nothing is heard any more", () => {
  const { session, speaker, scheduler, seen, hear, stop } = setUp();
  session.start();
  stop();
  expect(seen()).toEqual(["wait 6000", "cancel"]);
  expect(scheduler.waiting()).toBe(0);
  speaker.set(READY);
  for (const score of [0.6, 0.61]) hear("Sam", score);
  session.update();
  expect(seen()).toEqual([]);
});

/* With a wait, a listener that is still subscribed would do nothing, so stop before there is one. */
test("after stopping without a wait, no wait starts, and starting again can wait each time", () => {
  const { gate, session, seen, stop } = setUp();
  stop();
  session.start();
  session.update();
  expect(seen()).toEqual([]);

  const stopAgain = gate.start();
  expect(seen()).toEqual(["wait 6000"]);
  stopAgain();
  expect(seen()).toEqual(["cancel"]);
  gate.start();
  expect(seen()).toEqual(["wait 6000"]);
});
