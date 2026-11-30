/* Stands in for the World view and records what the shell asks World to do. */
import { useEffect, useRef, type MutableRefObject } from "react";
import { hasWorld, mount, record, view } from "./recorder";
import type { Action } from "./types";

type World = { focus(...args: unknown[]): void; open(): void; next(): void; prev(): void };
type Props = { active: boolean; onOpen: NonNullable<typeof view.onOpen>; sceneRef: MutableRefObject<World | null> };

const createWorld = (name: Action["target"]): World => ({
  focus: (...args) => record(name, "focus", ...args),
  open: () => record(name, "open"),
  next: () => record(name, "next"),
  prev: () => record(name, "prev"),
});

export const WorldView = ({ onOpen, sceneRef }: Props) => {
  const latest = useRef(onOpen);
  latest.current = onOpen;
  useEffect(() => {
    view.onOpen = (card) => latest.current(card);
    if (hasWorld) {
      sceneRef.current = createWorld("world");
      view.replaceWorld = (by) => { sceneRef.current = by && createWorld(by); };
    }
    const unmount = mount("WorldView");
    return () => { unmount(); sceneRef.current = null; view.onOpen = null; view.replaceWorld = null; };
  }, [sceneRef]);
  return null;
};
