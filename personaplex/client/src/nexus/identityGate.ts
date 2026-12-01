/* Decides who the user is, from the speaker service and the wait for it, and reconnects the voice
   session with a prompt for that user. The identity is always saved first, then logged. */
import { becomeGuest, countEvidence, updateScore } from "./identityRules";
import type {
  ActivityLog, IdentityRepository, Scheduler, SessionStatus, SpeakerSource, SpeakerStatus, TimerHandle, VoiceSessionPort,
} from "./ports";
import { promptForGuest } from "./promptPolicy";
import { nexusOperatorPrompt } from "./prompts";

const SPEAKER_WAIT_MS = 6000;   // no speaker service after this → guest

export type IdentityGatePorts = {
  identity: IdentityRepository;
  speaker: SpeakerSource;
  session: SessionStatus;
  voice: VoiceSessionPort;
  log: ActivityLog;
  scheduler: Scheduler;
};

export function createIdentityGate({ identity, speaker, session, voice, log, scheduler }: IdentityGatePorts) {
  const isUnknown = () => identity.get().identity.status === "unknown";

  function reconnectWith(prompt: string) {
    voice.setPrompt(prompt);
    voice.reconnect();
  }

  /** Before START, the first conversation will use the new prompt, so nothing has to reconnect. */
  function giveGuestPrompt() {
    const prompt = promptForGuest(voice.prompt());
    if (prompt === null) return;
    voice.setPrompt(prompt);
    if (session.booted()) voice.reconnect();
  }

  return {
    /** Listen to the speaker service and wait for it. Returns a function that stops both. */
    start(): () => void {
      /* Set while waiting. A service that answers cancels the wait, and then any update can start
         another. It is not cleared when the wait ends, so only a service can allow a new one. */
      let timer: TimerHandle | null = null;

      const stopSpeaker = speaker.subscribe(({ available, ready, profiles, evidence }: SpeakerStatus) => {
        if (evidence) identity.save(updateScore(identity.get(), evidence.speaker, evidence.score));
        if (!isUnknown() || !available) return;
        if (timer !== null) { scheduler.cancel(timer); timer = null; }

        if (ready && profiles.length === 0) {
          identity.save(becomeGuest(identity.get(), "none"));
          log.write("GATE", "NO VOICE PROFILES · GUEST ACCESS", false);
          return;
        }
        // this is the latest result again if the message only had a new status
        if (!evidence) return;
        const next = countEvidence(identity.get(), evidence, session.booted());
        identity.save(next);
        const { status, name, score } = next.identity;
        if (status !== "verified" || name === null) return;
        log.write("GATE", `IDENTITY LOCKED · ${name.toUpperCase()} ${score.toFixed(2)}`, true);
        reconnectWith(nexusOperatorPrompt(name));
      });

      const stopSession = session.onChange(() => {
        if (!session.booted() || timer !== null || !isUnknown()) return;
        timer = scheduler.schedule(() => {
          if (speaker.get().available || !isUnknown()) return;
          identity.save(becomeGuest(identity.get(), "none"));
          log.write("GATE", "NO SPEAKER SERVICE · GUEST ACCESS", false);
        }, SPEAKER_WAIT_MS);
      });

      return () => {
        stopSpeaker();
        stopSession();
        if (timer !== null) scheduler.cancel(timer);
      };
    },

    /** The user chose to be a guest. This does nothing once the user is known. */
    requestGuest() {
      if (!isUnknown()) return;
      identity.save(becomeGuest(identity.get(), "manual"));
      log.write("GATE", "GUEST ACCESS", true);
      giveGuestPrompt();
    },
  };
}
