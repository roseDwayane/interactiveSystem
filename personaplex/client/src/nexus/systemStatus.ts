/* The SYSTEM dashboard's status, read from the shell's state and the voice connection's. app.tsx
   gives it to NexusShell, which passes it to the dashboard. */
import { nexusBus } from "./bus";
import { visualBus } from "../particles/visualBus";
import type { SystemStatusReader } from "./ports";

export const systemStatus: SystemStatusReader = {
  read() {
    const { mode, inputs } = nexusBus.get();
    return { mode, camera: inputs.camera, speech: inputs.speech, connection: visualBus.get().socketStatus };
  },
};
