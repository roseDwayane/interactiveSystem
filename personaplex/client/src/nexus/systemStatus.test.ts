/* The SYSTEM dashboard reads exactly the shell's mode, the two inputs and the voice connection. */
import { afterEach, expect, test } from "vitest";
import { visualBus } from "../particles/visualBus";
import { nexusBus } from "./bus";
import { systemStatus } from "./systemStatus";

afterEach(() => { visualBus.setSocketStatus("disconnected"); });

test("before anything happens", () => {
  expect(systemStatus.read()).toEqual({ mode: nexusBus.get().mode, camera: "off", speech: "off", connection: "disconnected" });
});

test("each value is read when asked, not remembered", () => {
  nexusBus.setInputs({ camera: "on", speech: "unsupported" });
  visualBus.setSocketStatus("connecting");
  expect(systemStatus.read()).toMatchObject({ camera: "on", speech: "unsupported", connection: "connecting" });
  visualBus.setSocketStatus("connected");
  nexusBus.setInputs({ camera: "error", speech: "on" });
  expect(systemStatus.read()).toMatchObject({ camera: "error", speech: "on", connection: "connected" });
  nexusBus.setInputs({ camera: "off", speech: "off" });
});
