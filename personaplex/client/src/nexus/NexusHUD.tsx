/* Global HUD: mode breadcrumb, identity, input status, last command, typed-command box,
   camera preview, gesture cursor, system log and the help overlay. */
import { FC, useEffect, useRef, useState } from "react";
import type { NexusState } from "./types";
import { nexusBus } from "./bus";
import { matchIntent } from "./intents";
import { inputs } from "./inputs";
import { speech } from "./speech";
import { trackingController } from "../tracking/controller";

const MODES: { key: NexusState["mode"]; label: string }[] = [
  { key: "embodied", label: "EMBODIED" }, { key: "world", label: "WORLD" }, { key: "assistant", label: "ASSISTANT" },
];

const HINTS: Record<NexusState["mode"], string> = {
  embodied: "對著它說話 · 說出你的名字以驗證 · 「進入工作模式」/ 揮手 / 捏合點擊 進入 WORLD · G 訪客 · H 說明",
  world: "",
  assistant: "「暫停」「繼續」「下一步」「返回」· 捏合點擊 暫停/繼續 · 揮手 上/下一步 · Esc 返回 WORLD",
};

export const NexusHUD: FC<{ state: NexusState; help: boolean; onCloseHelp: () => void }> = ({ state: s, help, onCloseHelp }) => {
  const camRef = useRef<HTMLDivElement>(null);
  const [cmd, setCmd] = useState("");

  useEffect(() => {
    const v = trackingController.video;
    if (camRef.current && !camRef.current.contains(v)) camRef.current.appendChild(v);
  }, []);

  const id = s.identity;
  const idText = id.status === "verified" ? `ID · ${id.name?.toUpperCase()} ✓ ${id.score.toFixed(2)}`
    : id.status === "guest" ? "ID · GUEST" : "ID · UNVERIFIED";
  const idTone = id.status === "verified" ? "#9dffb0" : id.status === "guest" ? "var(--ember)" : "var(--dim)";
  const cam = s.inputs.camera, asr = s.inputs.speech;
  const dot = (on: boolean, warn = false) => <i className={`dot ${on ? "on" : warn ? "warn" : ""}`} />;

  const submit = () => {
    const text = cmd.trim(); if (!text) return;
    const intent = matchIntent(text, "speech");
    nexusBus.reportCommand(text, "ui", !!intent);
    if (intent) nexusBus.emitIntent(intent, "ui", text); else nexusBus.log("CMD", `NO MATCH · ${text}`);
    setCmd("");
  };

  return (
    <>
      <div id="ntop" className="glass">
        <b className="brand">NEXUS</b>
        <span className="crumbs">
          {MODES.map((m) => <span key={m.key} className={m.key === s.mode ? "on" : ""}>{m.label}</span>)}
        </span>
        <span className="chip" style={{ color: idTone }}>{idText}</span>
        <span className="chip">{dot(s.booted)}VOICE</span>
        <button className="chip btn" title="M · 語音指令（瀏覽器語音辨識）" onClick={() => inputs.toggleSpeech()}>
          {dot(asr === "on", asr === "error" || asr === "unsupported")}ASR {asr === "on" ? s.inputs.speechLang : asr.toUpperCase()}
        </button>
        <select className="chip sel" value={s.inputs.speechLang} onChange={(e) => speech.setLang(e.target.value)} title="語音指令語言">
          <option value="zh-TW">zh-TW</option><option value="en-US">en-US</option><option value="ja-JP">ja-JP</option>
        </select>
        <button className="chip btn" title="C · 鏡頭追蹤（頭部視差 + 手勢）" onClick={() => inputs.toggleCamera()}>
          {dot(cam === "on", cam === "error")}CAM {cam === "on" ? `${trackingController.fps}FPS` : cam.toUpperCase()}
        </button>
        {s.lastCommand && (
          <span className={`chip cmd ${s.lastCommand.ok ? "ok" : "no"}`} title={s.lastCommand.source}>
            {s.lastCommand.source.toUpperCase()} · {s.lastCommand.text.slice(0, 48)}{s.lastCommand.ok ? " ✓" : " ✕"}
          </span>
        )}
      </div>
      {s.mode !== "embodied" && s.lastModelLine && <div id="nsay" className="glass">NEXUS · {s.lastModelLine}</div>}

      <div id="ncmd" className="glass">
        <input id="ncmd-input" value={cmd} onChange={(e) => setCmd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); if (e.key === "Escape") (e.target as HTMLInputElement).blur(); }}
          placeholder="/ 輸入指令：進入工作模式 · open projects · 返回" spellCheck={false} />
      </div>

      {HINTS[s.mode] && s.booted && <div id="nhint">{HINTS[s.mode]}</div>}

      <div id="nlog" aria-live="polite">
        {s.log.slice(-7).map((e, i) => (
          <div key={e.t + i}><span className="t">{new Date(e.t).toLocaleTimeString("en-GB", { minute: "2-digit", second: "2-digit" })}</span><span className="k">{e.k}</span><span className={`v${e.hot ? " hot" : ""}`}>{e.v}</span></div>
        ))}
      </div>

      <div id="campip" ref={camRef} className={cam === "on" ? "on" : ""} />
      <div id="gcursor" />

      {help && (
        <div id="nhelp" className="glass" onClick={onCloseHelp}>
          <h2>NEXUS · 操作說明</h2>
          <table>
            <tbody>
              <tr><th>語音</th><td>「進入工作模式」「打開專案」「打開超掃描」「下一個」「返回」「待機」「暫停／繼續」「訪客模式」。英文同樣可用：open markets, next, go back, home. 整句說出指令才會觸發，前面可以加 請、幫我 或 please。</td></tr>
              <tr><th>模型</th><td>它說 “Entering world mode.” / “Opening Projects.” / “Going back.” 時畫面會跟著切換。</td></tr>
              <tr><th>頭部</th><td>移動頭部 → 視差；人形會轉向你。</td></tr>
              <tr><th>單手捏合拖曳</th><td>Embodied 轉動人形 · World 拖動卡片輪播</td></tr>
              <tr><th>揮手（張開手掌左右掃）</th><td>Embodied 進入 World · World 上/下一張 · Assistant 上/下一步</td></tr>
              <tr><th>捏一下放開</th><td>Embodied 進入 World · World 打開卡片 · Assistant 游標在有詳細頁的格子上就打開它；在開著的詳細頁的 ✕ 或頁面外就關閉它；其他地方暫停/繼續</td></tr>
              <tr><th>雙手捏合拉開 / 靠近</th><td>往下鑽（打開）/ 退回上一層</td></tr>
              <tr><th>鍵盤</th><td>1 待機 · 2 World · 3 打開聚焦的卡（World） · ← → 切換 · Enter 打開 · Esc 返回 · P 暫停 · G 訪客 · C 鏡頭 · M 語音指令 · / 輸入指令 · H 本說明</td></tr>
              <tr><th>HYPERSCANNING 詳細頁</th><td>點任一格，或用 Tab 選取後按 Enter，打開該格的詳細頁（重播暫停）· 也可以說格子的名稱：「時間軸」「第三步」「面板二」「準確率」「這個視窗」，或 open the timeline、step 3、panel 2 · 開著時 ← → 換到相鄰那一格 · Esc 或「返回」先關閉詳細頁，再按一次才回 World · 每個區塊下方標明資料是 SYNTH（重播）還是 REAL（實驗結果）</td></tr>
            </tbody>
          </table>
          <div className="note">身份驗證：按 START 後說幾句話，聲紋辨識在同一次對話中連續兩次認出同一人即鎖定身份（分數門檻由聲紋服務決定）並以該人設重新連線；中間有一次沒認出人就重新計算，重送的結果不算；START 後，聲紋服務已就緒但沒有登錄任何聲紋時，立刻以訪客進入；沒有聲紋服務時，等 6 秒後以訪客進入。START 前不會自動成為訪客，但可以按 G。</div>
        </div>
      )}
    </>
  );
};
