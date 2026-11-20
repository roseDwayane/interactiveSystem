/* Full-screen particle head behind the UI, with the HUD (top-right) and a small settings panel.
   It lives for the whole page: orb while idle on the homepage, humanoid once the conversation connects. */
import { FC, useEffect, useRef, useState } from "react";
import { DEFAULT_SETTINGS, ParticleScene, SceneSettings, SceneStatus } from "./ParticleScene";
import { visualBus } from "./visualBus";
import { speakerClient, SpeakerState } from "../speaker/speakerClient";
import { nexusBus } from "../nexus/bus";
import { sceneControls } from "../nexus/pose";

const SLIDERS: { key: keyof SceneSettings; zh: string; en: string; min: number; max: number; step: number; fmt?: (v: number) => string }[] = [
  { key: "lines", zh: "等高線數量", en: "LINES", min: 1, max: 4, step: 1, fmt: (v) => String(120 / v) },
  { key: "core", zh: "臉部核心光", en: "CORE", min: 0, max: 1.6, step: 0.05 },
  { key: "nerve", zh: "金色神經", en: "NERVES", min: 0, max: 1.6, step: 0.05 },
  { key: "terrain", zh: "背景地形", en: "TERRAIN", min: 0, max: 1.5, step: 0.05 },
  { key: "bloom", zh: "光暈", en: "BLOOM", min: 0, max: 2, step: 0.05 },
];

export const ParticleHead: FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<ParticleScene | null>(null);
  const [status, setStatus] = useState<SceneStatus | null>(null);
  const [settings, setSettings] = useState<SceneSettings>(DEFAULT_SETTINGS);
  const [open, setOpen] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [spk, setSpk] = useState<SpeakerState>(speakerClient.get());
  useEffect(() => speakerClient.subscribe(setSpk), []);

  useEffect(() => {
    if (!canvasRef.current) return;
    let scene: ParticleScene;
    try {
      scene = new ParticleScene(canvasRef.current, "/data/");
    } catch (err) {
      console.error("WebGL unavailable", err);
      setWebglError(true);
      return;
    }
    sceneRef.current = scene;
    const unsubStatus = scene.subscribe(setStatus);
    const unsubBus = visualBus.subscribe((s) => {
      scene.setServerAnalyser(s.serverAnalyser);
      scene.setMicAnalyser(s.micAnalyser);
      scene.setSocketStatus(s.socketStatus);
    });
    sceneControls.embodied = {
      rotate: (dx, dy) => scene.addRotation(dx, dy),
      scale: (v) => scene.setScale(v),
      setActive: (on) => scene.setActive(on),
    };
    const unsubMode = nexusBus.subscribe((st) => scene.setActive(st.mode === "embodied"));
    const onKey = (e: KeyboardEvent) => {
      // SPACE toggles the morph by hand while offline (handy for previewing the animation)
      if (e.code === "Space" && visualBus.get().socketStatus === "disconnected") {
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON") return;
        e.preventDefault();
        scene.setTarget(scene.getTarget() ? 0 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      unsubStatus(); unsubBus(); unsubMode();
      delete sceneControls.embodied;
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  const update = (key: keyof SceneSettings, v: number) => {
    setSettings((s) => ({ ...s, [key]: v }));
    sceneRef.current?.setSettings({ [key]: v });
  };

  const label = status?.label ?? "BOOTING";
  const tone = label === "SPEAKING" ? "var(--ember)" : label === "LISTENING" ? "#9dffb0" : "var(--cyan)";

  return (
    <>
      <canvas ref={canvasRef} id="stage" aria-label="粒子人頭動畫" />
      {webglError && (
        <div className="fixed inset-0 grid place-items-center p-6 text-center text-sm" style={{ color: "var(--ink)" }}>
          這個瀏覽器無法啟用 WebGL，請改用桌面版 Chrome、Edge 或 Safari 開啟。
        </div>
      )}

      <div id="hud" aria-live="polite">
        <div style={{ color: tone, textShadow: `0 0 10px ${tone}` }}>STATUS: {label}</div>
        <div className="sub">NEXUS · EMBODIED VIEW</div>
        {spk.available && (
          <div className="speaker" style={{ color: spk.result?.speaker ? "#9dffb0" : "var(--dim)" }}>
            {!spk.ready ? "SPEAKER: MODEL LOADING"
              : spk.profiles.length === 0 ? "SPEAKER: NO PROFILES"
              : spk.result?.speaker ? `SPEAKER: ${spk.result.speaker.toUpperCase()} ${spk.result.score.toFixed(2)}`
              : (spk.result?.voiced ?? 0) >= 1.2 ? `SPEAKER: UNKNOWN ${spk.result?.score.toFixed(2) ?? ""}`
              : "SPEAKER: —"}
          </div>
        )}
        <div className="meters" aria-hidden="true">
          <span className="sub">VOICE</span><i style={{ width: `${Math.round((status?.voice ?? 0) * 100)}%`, background: "var(--ember)" }} />
          <span className="sub">MIC</span><i style={{ width: `${Math.round((status?.mic ?? 0) * 100)}%`, background: "#9dffb0" }} />
        </div>
      </div>

      <aside id="fxpanel" className={open ? "open" : ""}>
        <div className="head">
          <h2>Particle FX</h2>
          <button className="ghost" aria-expanded={open} aria-controls="fxbody" onClick={() => setOpen((o) => !o)}>{open ? "收合" : "展開"}</button>
        </div>
        {open && (
          <div id="fxbody">
            {SLIDERS.map((s) => (
              <label className="ctl" key={s.key}>
                {s.zh}<span className="en">{s.en}</span>
                <output>{s.fmt ? s.fmt(settings[s.key]) : settings[s.key].toFixed(2)}</output>
                <input type="range" min={s.min} max={s.max} step={s.step} value={settings[s.key]}
                  onChange={(e) => update(s.key, parseFloat(e.target.value))} />
              </label>
            ))}
            <p className="note">人形：Mixamo 角色網格切片。地形：馬特洪峰一帶真實高程。移動滑鼠會轉動人頭；離線時按 SPACE 可預覽變形。</p>
            <div className="count">{status?.particles ? status.particles.toLocaleString("en-US") + " PARTICLES" : "— PARTICLES"}</div>
          </div>
        )}
      </aside>
    </>
  );
};
