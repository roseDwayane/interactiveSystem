/* The NEXUS shell: one voice conversation (PersonaPlex) that never stops, three views on top.
     Embodied  particle head · identity gate · quick questions
     World     holographic card carousel · pick what to work on
     Assistant dashboard for the opened card
   Intents arrive from speech, the model's own confirmations, gestures, keys and the HUD.
   This component connects them, the views and the bus to navigation.ts, which carries them out. */
import { FC, useEffect, useRef, useState } from "react";
import { Queue } from "../pages/Queue/Queue";
import { WorldView } from "../world/WorldView";
import { DashboardView } from "../dashboard/DashboardView";
import type { WorldScene } from "../world/world";
import type { Dashboard } from "../dashboard/types";
import type { CardData } from "../world/cardCatalog";
import { activityLog, identityRepository, navigationRepository, nexusBus } from "./bus";
import { describeIntent, matchIntent } from "./intents";
import { createNavigation } from "./navigation";
import type { Scheduler, TimerHandle } from "./ports";
import { transcript } from "./transcript";
import { speech } from "./speech";
import { voiceSession } from "./voiceSession";
import { inputs } from "./inputs";
import { NEXUS_GUEST_PROMPT, nexusOperatorPrompt } from "./prompts";
import { speakerClient } from "../speaker/speakerClient";
import type { Intent, NexusState } from "./types";
import { NexusHUD } from "./NexusHUD";
import "./nexus.css";

const VERIFY_SCORE = 0.35;      // same as the relay's --speaker-threshold
const VERIFY_HITS = 2;          // consecutive results naming the same person
const SPEAKER_WAIT_MS = 6000;   // no speaker service after this → guest
const ECHO_DROP = 0.6;          // ASR text that is mostly the model's own words

const scheduler: Scheduler = {
  schedule: (run, ms) => window.setTimeout(run, ms) as TimerHandle,
  cancel: (handle) => { window.clearTimeout(handle); },
};

export const NexusShell: FC = () => {
  const [s, setS] = useState<NexusState>(nexusBus.get());
  useEffect(() => nexusBus.subscribe(setS), []);
  const worldRef = useRef<WorldScene | null>(null);
  const dashRef = useRef<Dashboard | null>(null);
  const [openedCard, setOpenedCard] = useState<CardData | null>(null);
  const [help, setHelp] = useState(false);
  const hits = useRef<{ name: string; n: number }>({ name: "", n: 0 });

  useEffect(() => { document.body.dataset.mode = s.mode; }, [s.mode]);

  /* ---- intents: modeRules.ts decides what each means, and navigation.ts carries it out ---- */
  const [navigation] = useState(() => createNavigation({
    navigation: navigationRepository,
    identity: identityRepository,
    views: { world: () => worldRef.current, dashboard: () => dashRef.current, showCard: setOpenedCard },
    log: activityLog,
    help: { toggle: () => { setHelp((h) => !h); } },
    scheduler,
    requestGuest() {
      nexusBus.setIdentity({ status: "guest", name: null, method: "manual" });
      nexusBus.log("GATE", "GUEST ACCESS", true);
      if (nexusBus.get().booted) { voiceSession.setPrompt(NEXUS_GUEST_PROMPT); voiceSession.reconnect(); }
    },
  }));
  useEffect(() => nexusBus.onIntent((i, src, text) => {
    if (src !== "speech" && src !== "model") nexusBus.reportCommand(text ?? describeIntent(i), src, true);
    navigation.handle(i, src);
  }), [navigation]);

  /* ---- speech commands (Web Speech API) ---- */
  useEffect(() => speech.onText((text, isFinal) => {
    if (!isFinal) return;
    const echo = transcript.echoScore(text);
    if (echo >= ECHO_DROP) { nexusBus.log("ASR", `ECHO DROPPED · ${text.slice(0, 40)}`); return; }
    const intent = matchIntent(text, "speech");
    nexusBus.reportCommand(text, "speech", !!intent);
    if (intent) nexusBus.emitIntent(intent, "speech", text);
    else nexusBus.log("ASR", text.slice(0, 60));
  }), []);

  /* ---- the model's scripted confirmations ---- */
  useEffect(() => transcript.onSentence((sentence) => {
    nexusBus.setLastModelLine(sentence);
    const intent = matchIntent(sentence, "model");
    if (intent) { nexusBus.reportCommand(sentence, "model", true); nexusBus.emitIntent(intent, "model", sentence); }
  }), []);

  /* ---- identity gate: the relay / server names the speaker ---- */
  useEffect(() => {
    let timer: number | null = null;
    const unsub = speakerClient.subscribe((spk) => {
      const id = nexusBus.get().identity;
      if (spk.result && id.status === "verified" && spk.result.speaker === id.name) nexusBus.setIdentity({ score: spk.result.score });
      if (id.status !== "unknown") return;
      if (!spk.available) return;
      if (timer) { clearTimeout(timer); timer = null; }
      if (spk.ready && spk.profiles.length === 0) {
        nexusBus.setIdentity({ status: "guest", name: null, method: "none" });
        nexusBus.log("GATE", "NO VOICE PROFILES · GUEST ACCESS");
        return;
      }
      const r = spk.result;
      if (!r?.speaker) return;
      hits.current = hits.current.name === r.speaker ? { name: r.speaker, n: hits.current.n + 1 } : { name: r.speaker, n: 1 };
      if (hits.current.n >= VERIFY_HITS && r.score >= VERIFY_SCORE) {
        nexusBus.setIdentity({ status: "verified", name: r.speaker, score: r.score, method: "voice" });
        nexusBus.log("GATE", `IDENTITY LOCKED · ${r.speaker.toUpperCase()} ${r.score.toFixed(2)}`, true);
        voiceSession.setPrompt(nexusOperatorPrompt(r.speaker));
        voiceSession.reconnect();
      }
    });
    // no speaker service answering → cannot verify anyone → guest
    const unsubBoot = nexusBus.subscribe((st) => {
      if (st.booted && !timer && st.identity.status === "unknown") {
        timer = window.setTimeout(() => {
          if (!speakerClient.get().available && nexusBus.get().identity.status === "unknown") {
            nexusBus.setIdentity({ status: "guest", name: null, method: "none" });
            nexusBus.log("GATE", "NO SPEAKER SERVICE · GUEST ACCESS");
          }
        }, SPEAKER_WAIT_MS);
      }
    });
    return () => { unsub(); unsubBoot(); if (timer) clearTimeout(timer); };
  }, []);

  /* ---- keyboard ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const emit = (i: Intent) => { e.preventDefault(); nexusBus.emitIntent(i, "key", `${e.key} → ${describeIntent(i)}`); };
      switch (e.key) {
        case "1": return emit({ kind: "home" });
        case "2": return emit({ kind: "enter_world" });
        case "3": return nexusBus.get().mode === "world" ? emit({ kind: "open" }) : undefined;
        case "ArrowRight": case "d": case "D": return emit({ kind: "next" });
        case "ArrowLeft": case "a": case "A": return emit({ kind: "prev" });
        case "Enter": return emit({ kind: "open" });
        case "Escape": case "Backspace": return emit({ kind: "back" });
        case "p": case "P": return emit({ kind: nexusBus.get().mode === "assistant" && dashRef.current?.paused ? "resume" : "pause" });
        case "g": case "G": return emit({ kind: "guest" });
        case "h": case "H": case "?": return emit({ kind: "show_help" });
        case "c": case "C": e.preventDefault(); inputs.toggleCamera(); return;
        case "m": case "M": e.preventDefault(); inputs.toggleSpeech(); return;
        case "/": e.preventDefault(); (document.getElementById("ncmd-input") as HTMLInputElement | null)?.focus(); return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Queue />
      <WorldView active={s.mode === "world"} onOpen={navigation.openCard} sceneRef={worldRef} />
      <DashboardView active={s.mode === "assistant"} card={openedCard} dashRef={dashRef} />
      <NexusHUD state={s} help={help} onCloseHelp={() => setHelp(false)} />
    </>
  );
};
