/* Frame-rate data shared between the camera tracker and the three scenes, bypassing React:
   where the user's head is (for parallax) and a registry of per-mode scene controls. */

export const headPose = {
  present: false,
  x: 0, y: 0,      // -1..1, mirrored, y up
  z: 1,            // 1 ≈ 50 cm from the camera
  yaw: 0, pitch: 0,
  t: 0,
};

export type SceneControls = {
  rotate?: (dx: number, dy: number) => void;   // pinch-drag
  scale?: (s: number) => void;                 // two-hand pinch, relative to gesture start
  setActive?: (on: boolean) => void;
};

export const sceneControls: Partial<Record<"embodied" | "world" | "assistant", SceneControls>> = {};
