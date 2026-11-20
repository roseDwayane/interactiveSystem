/* Homepage panel: enrol voices on the relay and list who is known. */
import { FC, useCallback, useEffect, useState } from "react";
import { Profile, deleteProfile, listProfiles, recordAndEnroll } from "./speakerClient";

const SECONDS = 12;

export const SpeakerEnroll: FC = () => {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [ready, setReady] = useState(false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [name, setName] = useState("");
  const [recording, setRecording] = useState<{ elapsed: number; level: number } | null>(null);
  const [msg, setMsg] = useState<string>("");

  const refresh = useCallback(async () => {
    const r = await listProfiles();
    setAvailable(r !== null);
    if (r) { setReady(r.ready); setProfiles(r.profiles); }
  }, []);
  useEffect(() => { refresh(); const id = setInterval(refresh, 5000); return () => clearInterval(id); }, [refresh]);

  const enroll = async () => {
    const n = name.trim();
    if (!n) { setMsg("先輸入名字"); return; }
    setMsg(""); setRecording({ elapsed: 0, level: 0 });
    try {
      const res = await recordAndEnroll(n, SECONDS, (elapsed, level) => setRecording({ elapsed, level }));
      if (res.ok) {
        const other = res.closest_other ? `，和 ${res.closest_other[0]} 的相似度 ${res.closest_other[1].toFixed(2)}` : "";
        setMsg(`已登錄 ${n}：抓到 ${res.seconds}s 語音${other}`);
        setName("");
      } else {
        setMsg(`登錄失敗：${res.error}`);
      }
    } catch (e) {
      setMsg(`無法使用麥克風：${String(e)}`);
    } finally {
      setRecording(null);
      refresh();
    }
  };

  if (available === false) {
    return <div className="note">聲紋辨識需要用 remote_proxy.py 啟動（relay 模式）。</div>;
  }
  return (
    <div className="flex flex-col gap-2 pt-2">
      <div className="note">{ready ? "模型已就緒。" : "模型載入中…"}
        {profiles.length === 0 ? " 還沒有登錄任何人。" : ""}
      </div>
      {profiles.length > 0 && (
        <ul className="roster">
          {profiles.map((p) => (
            <li key={p.name}>
              <span>{p.name}</span>
              <span className="count">{p.seconds ? `${p.seconds}s` : ""} {p.enrolled_at ?? ""}</span>
              <button className="ghost" onClick={async () => { await deleteProfile(p.name); refresh(); }}>刪除</button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2 items-center">
        <input type="text" placeholder="名字" value={name} onChange={(e) => setName(e.target.value)}
          disabled={!!recording} style={{ flex: 1 }} />
        <button className="primary" onClick={enroll} disabled={!ready || !!recording}>
          {recording ? `錄音中 ${recording.elapsed.toFixed(0)}/${SECONDS}s` : `錄 ${SECONDS} 秒登錄`}
        </button>
      </div>
      {recording && (
        <div className="meter"><i style={{ width: `${Math.min(100, recording.level * 600)}%` }} /></div>
      )}
      <div className="note">對著麥克風隨便講 {SECONDS} 秒（念一段文章也行）。環境越接近之後對話時的環境越準。</div>
      {msg && <div className="note" style={{ color: msg.startsWith("已登錄") ? "#9dffb0" : "var(--ember)" }}>{msg}</div>}
    </div>
  );
};
