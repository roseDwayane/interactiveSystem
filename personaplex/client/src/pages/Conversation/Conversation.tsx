import { FC, MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSocket } from "./hooks/useSocket";
import { SocketContext } from "./SocketContext";
import { ServerAudio } from "./components/ServerAudio/ServerAudio";
import { UserAudio } from "./components/UserAudio/UserAudio";
import { ServerAudioStats } from "./components/ServerAudio/ServerAudioStats";
import { AudioStats } from "./hooks/useServerAudio";
import { TextDisplay } from "./components/TextDisplay/TextDisplay";
import { MediaContext } from "./MediaContext";
import { ServerInfo } from "./components/ServerInfo/ServerInfo";
import { ModelParamsValues, useModelParams } from "./hooks/useModelParams";
import fixWebmDuration from "webm-duration-fix";
import { getMimeType, getExtension } from "./getMimeType";
import { visualBus } from "../../particles/visualBus";

type ConversationProps = {
  workerAddr: string;
  workerAuthId?: string;
  sessionAuthId?: string;
  sessionId?: number;
  email?: string;
  apiKey?: string;
  audioContext: MutableRefObject<AudioContext|null>;
  worklet: MutableRefObject<AudioWorkletNode|null>;
  onConversationEnd?: () => void;
  isBypass?: boolean;
  startConnection: () => Promise<void>;
} & Partial<ModelParamsValues>;


/* Resolve the worker address into a websocket URL.
   ""/"same"        → this page's origin (the local server that serves the UI)
   "host:port"      → ws:// or wss:// following the page's own protocol
   "https://…"      → wss://… (a remote PersonaPlex server, e.g. behind Cloudflare)
   A path is kept if given, otherwise /api/chat is appended. */
export const resolveWorkerUrl = (workerAddr: string): URL => {
  const pageWs = window.location.protocol === "https:" ? "wss:" : "ws:";
  let addr = (workerAddr ?? "").trim();
  if (addr === "" || addr === "same") {
    addr = `${pageWs}//${window.location.host}`;
  } else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(addr)) {
    addr = `${pageWs}//${addr}`;
  }
  const url = new URL(addr);
  if (url.protocol === "https:") url.protocol = "wss:";
  else if (url.protocol === "http:") url.protocol = "ws:";
  if (url.pathname === "" || url.pathname === "/") url.pathname = "/api/chat";
  return url;
};

const buildURL = ({
  workerAddr,
  params,
  workerAuthId,
  email,
  apiKey,
  textSeed,
  audioSeed,
}: {
  workerAddr: string;
  params: ModelParamsValues;
  workerAuthId?: string;
  email?: string;
  apiKey?: string;
  textSeed: number;
  audioSeed: number;
}) => {
  const url = useMemo(() => resolveWorkerUrl(workerAddr), [workerAddr]);
  const out = new URL(url.toString());
  if(workerAuthId) {
    out.searchParams.append("worker_auth_id", workerAuthId);
  }
  if(email) {
    out.searchParams.append("email", email);
  }
  if(apiKey) {
    out.searchParams.append("api_key", apiKey);
  }
  out.searchParams.append("text_temperature", params.textTemperature.toString());
  out.searchParams.append("text_topk", params.textTopk.toString());
  out.searchParams.append("audio_temperature", params.audioTemperature.toString());
  out.searchParams.append("audio_topk", params.audioTopk.toString());
  out.searchParams.append("pad_mult", params.padMult.toString());
  out.searchParams.append("text_seed", textSeed.toString());
  out.searchParams.append("audio_seed", audioSeed.toString());
  out.searchParams.append("repetition_penalty_context", params.repetitionPenaltyContext.toString());
  out.searchParams.append("repetition_penalty", params.repetitionPenalty.toString());
  out.searchParams.append("text_prompt", params.textPrompt.toString());
  out.searchParams.append("voice_prompt", params.voicePrompt.toString());
  console.log("worker:", out.origin + out.pathname);
  return out.toString();
};


export const Conversation:FC<ConversationProps> = ({
  workerAddr,
  workerAuthId,
  audioContext,
  worklet,
  sessionAuthId,
  sessionId,
  onConversationEnd,
  startConnection,
  isBypass=false,
  email,
  apiKey,
  ...params
}) => {
  const getAudioStats = useRef<() => AudioStats>(() => ({
    playedAudioDuration: 0,
    missedAudioDuration: 0,
    totalAudioMessages: 0,
    delay: 0,
    minPlaybackDelay: 0,
    maxPlaybackDelay: 0,
  }));
  const isRecording = useRef<boolean>(false);
  const audioChunks = useRef<Blob[]>([]);

  const audioStreamDestination = useRef<MediaStreamAudioDestinationNode>(audioContext.current!.createMediaStreamDestination());
  const stereoMerger = useRef<ChannelMergerNode>(audioContext.current!.createChannelMerger(2));
  const audioRecorder = useRef<MediaRecorder>(new MediaRecorder(audioStreamDestination.current.stream, { mimeType: getMimeType("audio"), audioBitsPerSecond: 128000  }));
  const [audioURL, setAudioURL] = useState<string>("");
  const [isOver, setIsOver] = useState(false);
  const modelParams = useModelParams(params);
  const micDuration = useRef<number>(0);
  const actualAudioPlayed = useRef<number>(0);
  const textContainerRef = useRef<HTMLDivElement>(null);
  const textSeed = useMemo(() => Math.round(1000000 * Math.random()), []);
  const audioSeed = useMemo(() => Math.round(1000000 * Math.random()), []);

  const WSURL = buildURL({
    workerAddr,
    params: modelParams,
    workerAuthId,
    email: email,
    apiKey,
    textSeed: textSeed,
    audioSeed: audioSeed,
  });

  const onDisconnect = useCallback(() => {
    setIsOver(true);
    console.log("on disconnect!");
    stopRecording();
  }, [setIsOver]);

  const { socketStatus, sendMessage, socket, start, stop } = useSocket({
    // onMessage,
    uri: WSURL,
    onDisconnect,
  });
  useEffect(() => {
    audioRecorder.current.ondataavailable = (e) => {
      audioChunks.current.push(e.data);
    };
    audioRecorder.current.onstop = async () => {
      let blob: Blob;
      const mimeType = getMimeType("audio");
      if(mimeType.includes("webm")) {
        blob = await fixWebmDuration(new Blob(audioChunks.current, { type: mimeType }));
        } else {
          blob = new Blob(audioChunks.current, { type: mimeType });
      }
      setAudioURL(URL.createObjectURL(blob));
      audioChunks.current = [];
      console.log("Audio Recording and encoding finished");
    };
  }, [audioRecorder, setAudioURL, audioChunks]);


  useEffect(() => {
    start();
    return () => {
      stop();
    };
  }, [start, workerAuthId]);

  // the particle head morphs on connect / dissolves on disconnect
  useEffect(() => {
    visualBus.setSocketStatus(isOver ? "disconnected" : socketStatus);
    return () => visualBus.setSocketStatus("disconnected");
  }, [socketStatus, isOver]);

  const startRecording = useCallback(() => {
    if(isRecording.current) {
      return;
    }
    console.log(Date.now() % 1000, "Starting recording");
    console.log("Starting recording");
    // Build stereo routing for recording: left = server (worklet), right = user mic (connected in useUserAudio)
    try {
      stereoMerger.current.disconnect();
    } catch {}
    try {
      worklet.current?.disconnect(audioStreamDestination.current);
    } catch {}
    // Route server audio (mono) to left channel of merger
    worklet.current?.connect(stereoMerger.current, 0, 0);
    // Connect merger to the MediaStream destination
    stereoMerger.current.connect(audioStreamDestination.current);

    setAudioURL("");
    audioRecorder.current.start();
    isRecording.current = true;
  }, [isRecording, worklet, audioStreamDestination, audioRecorder, stereoMerger]);

  const stopRecording = useCallback(() => {
    console.log("Stopping recording");
    console.log("isRecording", isRecording)
    if(!isRecording.current) {
      return;
    }
    try {
      worklet.current?.disconnect(stereoMerger.current);
    } catch {}
    try {
      stereoMerger.current.disconnect(audioStreamDestination.current);
    } catch {}
    audioRecorder.current.stop();
    isRecording.current = false;
  }, [isRecording, worklet, audioStreamDestination, audioRecorder, stereoMerger]);

  const onPressConnect = useCallback(async () => {
      if (isOver) {
        window.location.reload();
      } else {
        audioContext.current?.resume();
        if (socketStatus !== "connected") {
          start();
        } else {
          stop();
        }
      }
    }, [socketStatus, isOver, start, stop]);

  const socketColor = useMemo(() => {
    if (socketStatus === "connected") {
      return '#9dffb0';
    } else if (socketStatus === "connecting") {
      return '#ff8a3d';
    } else {
      return '#ff5a5a';
    }
  }, [socketStatus]);

  const socketButtonMsg = useMemo(() => {
    if (isOver) {
      return 'New Conversation';
    }
    if (socketStatus === "connected") {
      return 'Disconnect';
    } else {
      return 'Connecting...';
    }
  }, [isOver, socketStatus]);

  return (
    <SocketContext.Provider
      value={{
        socketStatus,
        sendMessage,
        socket,
      }}
    >
      <div id="convo">
        <div className="topbar glass">
          <button
            className={`primary ${socketStatus === "connected" && !isOver ? "danger" : ""}`}
            onClick={onPressConnect}
            disabled={socketStatus !== "connected" && !isOver}
          >
            {socketButtonMsg}
          </button>
          <span className="dot" style={{ background: socketColor, color: socketColor }} />
        </div>
        {audioContext.current && worklet.current && <MediaContext.Provider value={
          {
            startRecording,
            stopRecording,
            audioContext: audioContext as MutableRefObject<AudioContext>,
            worklet: worklet as MutableRefObject<AudioWorkletNode>,
            audioStreamDestination,
            stereoMerger,
            micDuration,
            actualAudioPlayed,
          }
        }>
          <ServerAudio
            setGetAudioStats={(callback: () => AudioStats) =>
              (getAudioStats.current = callback)
            }
          />
          <UserAudio />
          <section id="transcript" className="glass">
            <h2>Transcript</h2>
            <div className="scroll" ref={textContainerRef}>
              <TextDisplay containerRef={textContainerRef}/>
            </div>
            {audioURL && (
              <div className="links">
                <a href={audioURL} download={`personaplex_audio.${getExtension("audio")}`}>Download audio</a>
              </div>
            )}
            <div className="hidden">
              <ServerAudioStats getAudioStats={getAudioStats} />
              <ServerInfo/>
            </div>
          </section>
        </MediaContext.Provider>}
      </div>
    </SocketContext.Provider>
  );
};
