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

/** The service is ready, but has nobody to recognise. */
const hasNoProfiles = ({ available, ready, profiles }: SpeakerStatus) => available && ready && profiles.length === 0;

export function createIdentityGate({ identity, speaker, session, voice, log, scheduler }: IdentityGatePorts) {
  const isUnknown = () => identity.get().identity.status === "unknown";

  function reconnectWith(prompt: string) {
    voice.setPrompt(prompt);
    voice.reconnect();
  }

  /** Every way to become a guest. Before START, only the user can choose it, and nothing has to
      reconnect: the first conversation uses whatever prompt there is at START. Once a conversation
      has ended, becoming a guest automatically never starts another, which would send more from
      the microphone. Choosing guest still does, and so does being verified. */
  function makeGuest(method: "manual" | "none", text: string) {
    identity.save(becomeGuest(identity.get(), method));
    log.write("GATE", text, method === "manual");
    const prompt = promptForGuest(voice.prompt());
    if (prompt === null) return;
    voice.setPrompt(prompt);
    if (!session.booted()) return;
    if (method === "manual") voice.reconnect();
    else voice.reconnectWhenOpen();
  }

  return {
    /** Listen to the speaker service and wait for it. Returns a function that stops both. */
    start(): () => void {
      /* Set while waiting. A service that answers cancels the wait, and then any update can start
         another. It is not cleared when the wait ends, so only a service can allow a new one. */
      let timer: TimerHandle | null = null;

      const stopSpeaker = speaker.subscribe((status: SpeakerStatus) => {
        const { available, evidence } = status;
        if (evidence) identity.save(updateScore(identity.get(), evidence.speaker, evidence.score));
        if (!isUnknown() || !available) return;
        if (timer !== null) { scheduler.cancel(timer); timer = null; }

        // before START, someone may still enrol
        if (session.booted() && hasNoProfiles(status)) {
          makeGuest("none", "NO VOICE PROFILES · GUEST ACCESS");
          return;
        }
        // this is the latest result again if the message only had a new status
        if (!evidence) return;
        const next = countEvidence(identity.get(), evidence, session.booted());
        identity.save(next);
        const { name, score } = next.identity;
        if (next.identity.status !== "verified" || name === null) return;
        log.write("GATE", `IDENTITY LOCKED · ${name.toUpperCase()} ${score.toFixed(2)}`, true);
        reconnectWith(nexusOperatorPrompt(name));
      });

      const stopSession = session.onChange(() => {
        if (!session.booted() || timer !== null || !isUnknown()) return;
        // at START, when the service may send nothing new
        if (hasNoProfiles(speaker.get())) {
          makeGuest("none", "NO VOICE PROFILES · GUEST ACCESS");
          return;
        }
        timer = scheduler.schedule(() => {
          if (speaker.get().available || !isUnknown()) return;
          makeGuest("none", "NO SPEAKER SERVICE · GUEST ACCESS");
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
      makeGuest("manual", "GUEST ACCESS");
    },
  };
}
