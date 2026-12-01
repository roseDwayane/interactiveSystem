import moshiProcessorUrl from "../../audio-processor.ts?worker&url";
import { FC, useEffect, useState, useCallback, useRef, MutableRefObject } from "react";
import eruda from "eruda";
import { useSearchParams } from "react-router-dom";
import { Conversation } from "../Conversation/Conversation";
import { useModelParams } from "../Conversation/hooks/useModelParams";
import { env } from "../../env";
import { prewarmDecoderWorker } from "../../decoder/decoderWorker";
import { ParticleHead } from "../../particles/ParticleHead";
import { useLocalStorage } from "../Conversation/hooks/useLocalStorage";
import { SpeakerEnroll } from "../../speaker/SpeakerEnroll";
import { nexusBus } from "../../nexus/bus";
import { inputs } from "../../nexus/inputs";
import { speech } from "../../nexus/speech";
import { registerVoiceSession } from "../../nexus/voiceSession";
import { NEXUS_GATE_PROMPT, NEXUS_GUEST_PROMPT } from "../../nexus/prompts";

const VOICE_OPTIONS = [
  "NATF0.pt", "NATF1.pt", "NATF2.pt", "NATF3.pt",
  "NATM0.pt", "NATM1.pt", "NATM2.pt", "NATM3.pt",
  "VARF0.pt", "VARF1.pt", "VARF2.pt", "VARF3.pt", "VARF4.pt",
  "VARM0.pt", "VARM1.pt", "VARM2.pt", "VARM3.pt", "VARM4.pt",
];

const TEXT_PROMPT_PRESETS = [
  { label: "NEXUS gate (default)", text: NEXUS_GATE_PROMPT },
  { label: "NEXUS guest", text: NEXUS_GUEST_PROMPT },
  {
    label: "Assistant",
    text: "You are a wise and friendly teacher. Answer questions or provide advice in a clear and engaging way.",
  },
  {
    label: "Medical office (service)",
    text: "You work for Dr. Jones's medical office, and you are receiving calls to record information for new patients. Information: Record full name, date of birth, any medication allergies, tobacco smoking history, alcohol consumption history, and any prior medical conditions. Assure the patient that this information will be confidential, if they ask.",
  },
  {
    label: "Bank (service)",
    text: "You work for First Neuron Bank which is a bank and your name is Alexis Kim. Information: The customer's transaction for $1,200 at Home Depot was declined. Verify customer identity. The transaction was flagged due to unusual location (transaction attempted in Miami, FL; customer normally transacts in Seattle, WA).",
  },
  {
    label: "Astronaut (fun)",
    text: "You enjoy having a good conversation. Have a technical discussion about fixing a reactor core on a spaceship to Mars. You are an astronaut on a Mars mission. Your name is Alex. You are already dealing with a reactor core meltdown on a Mars mission. Several ship systems are failing, and continued instability will lead to catastrophic failure. You explain what is happening and you urgently ask for help thinking through how to stabilize the reactor.",
  },
];

interface HomepageProps {
  showMicrophoneAccessMessage: boolean;
  startConnection: () => Promise<void>;
  serverUrl: string;
  setServerUrl: (value: string) => void;
  apiKey: string;
  setApiKey: (value: string) => void;
  textPrompt: string;
  setTextPrompt: (value: string) => void;
  voicePrompt: string;
  setVoicePrompt: (value: string) => void;
  useCamera: boolean;
  setUseCamera: (v: boolean) => void;
  useSpeech: boolean;
  setUseSpeech: (v: boolean) => void;
}

const Homepage = ({
  startConnection,
  showMicrophoneAccessMessage,
  textPrompt,
  setTextPrompt,
  voicePrompt,
  setVoicePrompt,
  serverUrl,
  setServerUrl,
  apiKey,
  setApiKey,
  useCamera,
  setUseCamera,
  useSpeech,
  setUseSpeech,
}: HomepageProps) => {
  return (
    <div id="home">
      <div className="card glass">
        <div>
          <h1>NEXUS</h1>
          <div className="tag">Embodied → World → Assistant · 全程語音（PersonaPlex 全雙工）+ 頭部／手勢（MediaPipe）· 按 START 後對它說話，說出名字即驗證身份</div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="text-prompt">Text prompt</label>
          <div className="presets">
            {TEXT_PROMPT_PRESETS.map((preset) => (
              <button key={preset.label} type="button" onClick={() => setTextPrompt(preset.text)}>
                {preset.label}
              </button>
            ))}
          </div>
          <textarea
            id="text-prompt"
            name="text-prompt"
            value={textPrompt}
            onChange={(e) => setTextPrompt(e.target.value)}
            placeholder="Enter your text prompt..."
            maxLength={1000}
          />
          <div className="count text-right">{textPrompt.length}/1000</div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="voice-prompt">Voice</label>
          <select
            id="voice-prompt"
            name="voice-prompt"
            value={voicePrompt}
            onChange={(e) => setVoicePrompt(e.target.value)}
          >
            {VOICE_OPTIONS.map((voice) => (
              <option key={voice} value={voice}>
                {voice
                  .replace('.pt', '')
                  .replace(/^NAT/, 'NATURAL_')
                  .replace(/^VAR/, 'VARIETY_')}
              </option>
            ))}
          </select>
        </div>

        <details className="server">
          <summary>
            <label>Server</label>
            <span className="count">{serverUrl.trim() ? "REMOTE · " + serverUrl.trim().replace(/^https?:\/\//, "") : "LOCAL · this page's origin"}</span>
          </summary>
          <div className="flex flex-col gap-1 pt-2">
            <input
              id="server-url" type="url" placeholder="留空 = 本機伺服器，或填 https://personaplex.example.com"
              value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} autoComplete="off" spellCheck={false}
            />
            <input
              id="api-key" type="password" placeholder="API key（遠端伺服器需要時才填）"
              value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off"
            />
            <div className="note">設定存在這個瀏覽器的 localStorage。也可以用網址參數 ?worker_addr=…&api_key=… 帶入。</div>
          </div>
        </details>

        <details className="server" open>
          <summary>
            <label>Speakers</label>
            <span className="count">聲紋登錄 · 誰在跟它講話</span>
          </summary>
          <SpeakerEnroll />
        </details>

        {showMicrophoneAccessMessage && (
          <p className="text-sm" style={{ color: "var(--ember)" }}>Please enable your microphone before proceeding</p>
        )}

        <div className="start">
          <label title="MediaPipe：頭部視差與手勢（捏合 / 揮手）"><input type="checkbox" checked={useCamera} onChange={(e) => setUseCamera(e.target.checked)} />鏡頭追蹤</label>
          <label title={speech.supported ? "瀏覽器語音辨識，聽取「進入工作模式」這類指令" : "這個瀏覽器沒有 Web Speech API（請用 Chrome / Safari）"}>
            <input type="checkbox" checked={useSpeech && speech.supported} disabled={!speech.supported} onChange={(e) => setUseSpeech(e.target.checked)} />語音指令
          </label>
          <button className="primary" onClick={async () => await startConnection()}>START</button>
        </div>
      </div>
    </div>
  );
}

export const Queue:FC = () => {
  const [searchParams] = useSearchParams();
  const overrideWorkerAddr = searchParams.get("worker_addr");
  const overrideApiKey = searchParams.get("api_key");
  const [serverUrl, setServerUrl] = useLocalStorage<string>("pp_server_url", "");
  const [apiKey, setApiKey] = useLocalStorage<string>("pp_api_key", "");
  // URL parameters win over what was saved, and get saved for next time
  useEffect(() => {
    if (overrideWorkerAddr !== null) setServerUrl(overrideWorkerAddr);
    if (overrideApiKey !== null) setApiKey(overrideApiKey);
  }, [overrideWorkerAddr, overrideApiKey]);
  const [hasMicrophoneAccess, setHasMicrophoneAccess] = useState<boolean>(false);
  const [showMicrophoneAccessMessage, setShowMicrophoneAccessMessage] = useState<boolean>(false);
  const modelParams = useModelParams({ textPrompt: NEXUS_GATE_PROMPT });
  const [useCamera, setUseCamera] = useLocalStorage<boolean>("nx_camera", true);
  const [useSpeech, setUseSpeech] = useLocalStorage<boolean>("nx_speech", true);
  // bumping the key remounts <Conversation/>: a fresh PersonaPlex session with the current prompt
  const [sessionKey, setSessionKey] = useState(0);
  const { textPrompt, setTextPrompt } = modelParams;
  const currentPrompt = useRef(textPrompt);
  currentPrompt.current = textPrompt;
  const conversationShown = useRef(false);
  useEffect(() => registerVoiceSession({
    prompt: () => currentPrompt.current,
    setPrompt: setTextPrompt,
    reconnect: () => { setSessionKey((k) => k + 1); },
    started: () => conversationShown.current,
  }), [setTextPrompt]);

  const audioContext = useRef<AudioContext | null>(null);
  const worklet = useRef<AudioWorkletNode | null>(null);
  
  // enable eruda in development
  useEffect(() => {
    if(env.VITE_ENV === "development") {
      eruda.init();
    }
    () => {
      if(env.VITE_ENV === "development") {
        eruda.destroy();
      }
    };
  }, []);

  const getMicrophoneAccess = useCallback(async () => {
    try {
      await window.navigator.mediaDevices.getUserMedia({ audio: true });
      setHasMicrophoneAccess(true);
      return true;
    } catch(e) {
      console.error(e);
      setShowMicrophoneAccessMessage(true);
      setHasMicrophoneAccess(false);
    }
    return false;
}, [setHasMicrophoneAccess, setShowMicrophoneAccessMessage]);

  const startProcessor = useCallback(async () => {
    if(!audioContext.current) {
      audioContext.current = new AudioContext();
      // Prewarm decoder worker as soon as we have audio context
      // This gives WASM time to load while user grants mic access
      prewarmDecoderWorker(audioContext.current.sampleRate);
    }
    if(worklet.current) {
      return;
    }
    let ctx = audioContext.current;
    ctx.resume();
    try {
      worklet.current = new AudioWorkletNode(ctx, 'moshi-processor');
    } catch (err) {
      await ctx.audioWorklet.addModule(moshiProcessorUrl);
      worklet.current = new AudioWorkletNode(ctx, 'moshi-processor');
    }
    worklet.current.connect(ctx.destination);
  }, [audioContext, worklet]);

  const startConnection = useCallback(async() => {
      await startProcessor();
      const hasAccess = await getMicrophoneAccess();
      if (hasAccess) {
        nexusBus.setBooted(true);
        nexusBus.log("NEXUS", "SESSION START", true);
        if (useCamera) inputs.setCamera(true);
        if (useSpeech) inputs.setSpeech(true);
      }
  }, [startProcessor, getMicrophoneAccess, useCamera, useSpeech]);

  const showConversation = hasMicrophoneAccess && audioContext.current !== null && worklet.current !== null;
  conversationShown.current = showConversation;

  return (
    <>
      <ParticleHead />
      {showConversation ? (
        <Conversation
        key={sessionKey}
        workerAddr={serverUrl}
        apiKey={apiKey || undefined}
        audioContext={audioContext as MutableRefObject<AudioContext|null>}
        worklet={worklet as MutableRefObject<AudioWorkletNode|null>}
        startConnection={startConnection}
        {...modelParams}
        />
      ) : (
        <Homepage
          startConnection={startConnection}
          showMicrophoneAccessMessage={showMicrophoneAccessMessage}
          textPrompt={modelParams.textPrompt}
          setTextPrompt={modelParams.setTextPrompt}
          voicePrompt={modelParams.voicePrompt}
          setVoicePrompt={modelParams.setVoicePrompt}
          serverUrl={serverUrl}
          setServerUrl={setServerUrl}
          apiKey={apiKey}
          setApiKey={setApiKey}
          useCamera={useCamera}
          setUseCamera={setUseCamera}
          useSpeech={useSpeech}
          setUseSpeech={setUseSpeech}
        />
      )}
    </>
  );
};
