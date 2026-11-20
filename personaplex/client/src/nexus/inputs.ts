/* Switch the two optional input channels on and off (camera tracking, speech commands). */
import { nexusBus } from "./bus";
import { speech } from "./speech";
import { trackingController } from "../tracking/controller";

export const inputs = {
  setCamera(on: boolean) {
    if (on) { void trackingController.start(); }
    else trackingController.stop();
  },
  setSpeech(on: boolean) {
    if (on) { nexusBus.setInputs({ speechRequested: true }); speech.start(); }
    else { nexusBus.setInputs({ speechRequested: false }); speech.stop(); }
  },
  toggleCamera() { this.setCamera(!(nexusBus.get().inputs.camera === "on" || nexusBus.get().inputs.camera === "loading")); },
  toggleSpeech() { this.setSpeech(nexusBus.get().inputs.speech !== "on"); },
};
