/* React wrapper for the World carousel. The scene is created once and paused when hidden. */
import { FC, useEffect, useRef, useState } from "react";
import { WorldScene } from "./world";
import type { CardData } from "./cardCatalog";
import { nexusBus } from "../nexus/bus";
import { sceneControls } from "../nexus/pose";
import "./world.css";

type Props = { active: boolean; onOpen: (card: CardData) => void; sceneRef: React.MutableRefObject<WorldScene | null> };

export const WorldView: FC<Props> = ({ active, onOpen, sceneRef }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const cssRef = useRef<HTMLDivElement>(null);
  const [chips, setChips] = useState<string[]>([]);
  const [clock, setClock] = useState({ time: "--:--", date: "" });
  const onOpenRef = useRef(onOpen); onOpenRef.current = onOpen;

  useEffect(() => {
    if (!rootRef.current || !glRef.current || !cssRef.current) return;
    let scene: WorldScene;
    try {
      scene = new WorldScene(rootRef.current, glRef.current, cssRef.current, {
        log: (k, v, hot) => nexusBus.log(k, v, hot),
        chips: (list) => setChips(list),
        onOpen: (card) => onOpenRef.current(card),
      });
    } catch (err) { console.error("World scene failed", err); return; }
    sceneRef.current = scene;
    sceneControls.world = { setActive: (on) => scene.setActive(on) };
    return () => { scene.dispose(); sceneRef.current = null; delete sceneControls.world; };
  }, []);

  useEffect(() => { sceneRef.current?.setActive(active); }, [active]);

  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setClock({
        time: d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
        date: d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" }).toUpperCase(),
      });
    };
    tick(); const id = setInterval(tick, 10000); return () => clearInterval(id);
  }, []);

  return (
    <div id="world" ref={rootRef} className={active ? "active" : ""} aria-hidden={!active}>
      <canvas className="wgl" ref={glRef} />
      <div className="wcss" ref={cssRef} />
      <div className="whud">
        <div className="tl"><b>NEXUS</b> · WORLD<br /><span>DARK LAB · V1.0</span></div>
        <div className="tr"><div className="wclock">{clock.time}</div><span>{clock.date}</span></div>
        <div className="bc">
          <div className="wchips">{chips.map((c, i) => <span key={c + i} className="in" style={{ transitionDelay: `${i * 120}ms` }}>{c}</span>)}</div>
          <div className="whint">揮手 / <kbd>←</kbd> <kbd>→</kbd> 切換 · 捏合點擊 / <kbd>Enter</kbd> 打開 · 說「打開專案」· <kbd>Esc</kbd> 返回</div>
        </div>
      </div>
    </div>
  );
};
