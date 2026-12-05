/* The NEXUS shell: one voice conversation (PersonaPlex) that never stops, three views on top.
     Embodied  particle head · identity gate · quick questions
     World     holographic card carousel · pick what to work on
     Assistant dashboard for the opened card
   Intents arrive from speech, the model's own confirmations, gestures, keys and the HUD.
   This component connects them, the views and the bus to navigation.ts, which carries them out.
   identityGate.ts decides who the user is, from the speaker service. */
import { FC, useEffect, useRef, useState } from "react";
import { Queue } from "../pages/Queue/Queue";
import { WorldView } from "../world/WorldView";
import { DashboardView } from "../dashboard/DashboardView";
import type { WorldScene } from "../world/world";
import type { Dashboard } from "../dashboard/types";
import type { CardData } from "../world/cardCatalog";
import { activityLog, identityRepository, navigationRepository, nexusBus, sessionStatus } from "./bus";
import { createIdentityGate } from "./identityGate";
import { describeIntent, matchIntent } from "./intents";
import { createKeyboard } from "./keyboard";
import { createNavigation } from "./navigation";
import type { Scheduler, SystemStatusReader, TimerHandle } from "./ports";
import { transcript } from "./transcript";
import { speech } from "./speech";
import { voiceSession } from "./voiceSession";
import { inputs } from "./inputs";
import { speakerSource } from "../speaker/speakerClient";
import type { NexusState } from "./types";
import { NexusHUD } from "./NexusHUD";
import "./nexus.css";

const ECHO_DROP = 0.6;          // ASR text that is mostly the model's own words

const scheduler: Scheduler = {
  schedule: (run, ms) => window.setTimeout(run, ms) as TimerHandle,
  cancel: (handle) => { window.clearTimeout(handle); },
};

/** `systemStatus` is what the SYSTEM dashboard reads. It is required, so a page cannot forget it. */
export const NexusShell: FC<{ systemStatus: SystemStatusReader }> = ({ systemStatus }) => {
  const [s, setS] = useState<NexusState>(nexusBus.get());
  useEffect(() => nexusBus.subscribe(setS), []);
  const worldRef = useRef<WorldScene | null>(null);
  const dashRef = useRef<Dashboard | null>(null);
  const [openedCard, setOpenedCard] = useState<CardData | null>(null);
  const [help, setHelp] = useState(false);

  useEffect(() => { document.body.dataset.mode = s.mode; }, [s.mode]);

  /* ---- identity: identityGate.ts decides who the user is ---- */
  const [identityGate] = useState(() => createIdentityGate({
    identity: identityRepository,
    speaker: speakerSource,
    session: sessionStatus,
    voice: voiceSession,
    log: activityLog,
    scheduler,
  }));
  /* ---- intents: modeRules.ts decides what each means, and navigation.ts carries it out ---- */
  const [navigation] = useState(() => createNavigation({
    navigation: navigationRepository,
    identityStatus: () => identityRepository.get().identity.status,
    views: { world: () => worldRef.current, dashboard: () => dashRef.current, showCard: setOpenedCard },
    log: activityLog,
    help: { toggle: () => { setHelp((h) => !h); } },
    scheduler,
    requestGuest: identityGate.requestGuest,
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

  useEffect(() => identityGate.start(), [identityGate]);

  /* ---- keyboard ---- */
  useEffect(() => {
    const onKey = createKeyboard({
      navigation: navigationRepository,
      views: { dashboard: () => dashRef.current },
      emit: (intent, source, text) => { nexusBus.emitIntent(intent, source, text); },
      toggleCamera: () => { inputs.toggleCamera(); },
      toggleSpeech: () => { inputs.toggleSpeech(); },
    });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Queue />
      <WorldView active={s.mode === "world"} onOpen={navigation.openCard} sceneRef={worldRef} />
      <DashboardView active={s.mode === "assistant"} card={openedCard} dashRef={dashRef} systemStatus={systemStatus} />
      <NexusHUD state={s} help={help} onCloseHelp={() => setHelp(false)} />
    </>
  );
};
