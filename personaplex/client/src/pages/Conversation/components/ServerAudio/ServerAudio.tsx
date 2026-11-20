import { FC, useEffect } from "react";
import { AudioStats, useServerAudio } from "../../hooks/useServerAudio";
import { visualBus } from "../../../../particles/visualBus";

/* Owns the server-audio pipeline (decoder worker → worklet). The old circle visualiser is gone:
   the analyser is handed to the particle head instead. */
type ServerAudioProps = {
  setGetAudioStats: (getAudioStats: () => AudioStats) => void;
};
export const ServerAudio: FC<ServerAudioProps> = ({ setGetAudioStats }) => {
  const { analyser, hasCriticalDelay, setHasCriticalDelay } = useServerAudio({
    setGetAudioStats,
  });
  useEffect(() => {
    visualBus.setServerAnalyser(analyser.current);
    return () => visualBus.setServerAnalyser(null);
  }, [analyser]);
  return (
    <>
      {hasCriticalDelay && (
        <div className="fixed left-0 top-0 z-30 flex w-screen justify-between bg-red-500 p-2 text-center text-white">
          <p>A connection issue has been detected, you've been reconnected</p>
          <button
            onClick={async () => {
              setHasCriticalDelay(false);
            }}
            className="bg-white p-1 text-black"
          >
            Dismiss
          </button>
        </div>
      )}
    </>
  );
};
