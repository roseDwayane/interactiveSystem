/* The NEXUS shell: one voice conversation (PersonaPlex) that never stops, three views on top.
     Embodied  particle head · identity gate · quick questions
     World     holographic card carousel · pick what to work on
     Assistant dashboard for the opened card
   Intents arrive from speech, the model's own confirmations, gestures, keys and the HUD;
   this component decides what each means in the current mode. */
import { FC, useCallback, useEffect, useRef, useState } from "react";
import { Queue } from "../pages/Queue/Queue";
import { WorldView } from "../world/WorldView";
import { DashboardView } from "../dashboard/DashboardView";
import type { WorldScene } from "../world/world";
import type { Dashboard } from "../dashboard/types";
import { CARDS, cardIndex, type CardData } from "../world/cardCatalog";
import { nexusBus } from "./bus";
import { describeIntent, matchIntent } from "./intents";
import { transcript } from "./transcript";
import { speech } from "./speech";
import { voiceSession } from "./voiceSession";
import { inputs } from "./inputs";
import { NEXUS_GUEST_PROMPT, nexusOperatorPrompt } from "./prompts";
import { speakerClient } from "../speaker/speakerClient";
import type { Intent, IntentSource, Mode, NexusState } from "./types";
import { NexusHUD } from "./NexusHUD";
import "./nexus.css";

const VERIFY_SCORE = 0.35;      // same as the relay's --speaker-threshold
const VERIFY_HITS = 2;          // consecutive results naming the same person
const SPEAKER_WAIT_MS = 6000;   // no speaker service after this → guest
const ECHO_DROP = 0.6;          // ASR text that is mostly the model's own words

export const NexusShell: FC = () => {
  const [s, setS] = useState<NexusState>(nexusBus.get());
  useEffect(() => nexusBus.subscribe(setS), []);
  const worldRef = useRef<WorldScene | null>(null);
  const dashRef = useRef<Dashboard | null>(null);
  const [openedCard, setOpenedCard] = useState<CardData | null>(null);
  const [help, setHelp] = useState(false);
  const hits = useRef<{ name: string; n: number }>({ name: "", n: 0 });

  useEffect(() => { document.body.dataset.mode = s.mode; }, [s.mode]);

  /* ---- transitions ---- */
  const go = useCallback((m: Mode) => {
    const prev = nexusBus.get().mode;
    if (prev === m) return;
    nexusBus.setMode(m);
    nexusBus.log("MODE", `${prev.toUpperCase()} → ${m.toUpperCase()}`, true);
  }, []);
  const openCard = useCallback((card: CardData) => {
    setOpenedCard(card);
    nexusBus.setOpenedCard(card.title);
    go("assistant");
  }, [go]);

  const workAllowed = () => nexusBus.get().identity.status !== "unknown";
  const gate = () => { nexusBus.log("GATE", "IDENTITY REQUIRED · 說出你的名字，或按 G 以訪客進入", true); };

  /* ---- intent router ---- */
  const handle = useCallback((intent: Intent, source: IntentSource) => {
    const { mode } = nexusBus.get();
    const world = worldRef.current, dash = dashRef.current;
    switch (intent.kind) {
      case "enter_world":
        if (!workAllowed()) return gate();
        go("world"); break;
      case "open_card": {
        if (!workAllowed()) return gate();
        const i = cardIndex(intent.card); if (i < 0 || !world) return;
        if (mode === "assistant") { openCard(CARDS[i]); world.focus(i, { quiet: true }); break; }
        if (mode !== "world") { go("world"); setTimeout(() => { world.focus(i, { quiet: true }); world.open(); }, 650); }
        else { world.focus(i); setTimeout(() => world.open(), 350); }
        break;
      }
      case "focus_card": {
        const i = cardIndex(intent.card); if (i < 0) return;
        if (mode === "world") world?.focus(i);
        else if (mode === "assistant") { openCard(CARDS[i]); world?.focus(i, { quiet: true }); }
        break;
      }
      case "next": if (mode === "world") world?.next(); else if (mode === "assistant") dash?.next(); break;
      case "prev": if (mode === "world") world?.prev(); else if (mode === "assistant") dash?.prev(); break;
      case "open":
        if (mode === "embodied") { if (!workAllowed()) return gate(); go("world"); }
        else if (mode === "world") world?.open();
        break;
      case "back":
        if (mode === "assistant") go("world");
        else if (mode === "world") go("embodied");
        break;
      case "home": go("embodied"); break;
      case "pause":
        if (mode === "assistant") { if (source === "gesture") dash?.togglePause(); else dash?.pause(); nexusBus.log("DASH", dash?.paused ? "PAUSED" : "RUNNING"); }
        break;
      case "resume": if (mode === "assistant") { dash?.resume(); nexusBus.log("DASH", "RUNNING"); } break;
      case "guest":
        if (nexusBus.get().identity.status === "unknown") {
          nexusBus.setIdentity({ status: "guest", name: null, method: "manual" });
          nexusBus.log("GATE", "GUEST ACCESS", true);
          if (nexusBus.get().booted) { voiceSession.setPrompt(NEXUS_GUEST_PROMPT); voiceSession.reconnect(); }
        }
        break;
      case "show_help": setHelp((h) => !h); break;
    }
  }, [go, openCard]);
  const handleRef = useRef(handle); handleRef.current = handle;
  useEffect(() => nexusBus.onIntent((i, src, text) => {
    if (src !== "speech" && src !== "model") nexusBus.reportCommand(text ?? describeIntent(i), src, true);
    handleRef.current(i, src);
  }), []);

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
      <WorldView active={s.mode === "world"} onOpen={openCard} sceneRef={worldRef} />
      <DashboardView active={s.mode === "assistant"} card={openedCard} dashRef={dashRef} />
      <NexusHUD state={s} help={help} onCloseHelp={() => setHelp(false)} />
    </>
  );
};
