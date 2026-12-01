/* What each key does. Most keys send an intent. NexusShell passes in the switches for C and M,
   because importing inputs.ts or speech.ts would need a browser. */
import { describeIntent } from "./intents";
import type { NavigationRepository, WorkViews } from "./ports";
import type { Intent, IntentSource } from "./types";

/** The part of a KeyboardEvent that matters here. A held key sends one for each repeat. */
export type KeyPress = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "target" | "preventDefault">;

export type KeyboardOptions = {
  navigation: Pick<NavigationRepository, "get">;
  views: Pick<WorkViews, "dashboard">;
  emit(intent: Intent, source: IntentSource, text: string): void;
  toggleCamera(): void;
  toggleSpeech(): void;
};

const FIELDS = ["INPUT", "TEXTAREA", "SELECT"];

/** Returns a keydown listener. */
export function createKeyboard({ navigation, views, emit, toggleCamera, toggleSpeech }: KeyboardOptions) {
  return (e: KeyPress): void => {
    // these come first, or typing and browser shortcuts would act on the page
    if (FIELDS.includes((e.target as HTMLElement).tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const send = (intent: Intent) => {
      e.preventDefault();
      emit(intent, "key", `${e.key} → ${describeIntent(intent)}`);
    };
    switch (e.key) {
      case "1": return send({ kind: "home" });
      case "2": return send({ kind: "enter_world" });
      case "3": return navigation.get().mode === "world" ? send({ kind: "open" }) : undefined;
      case "ArrowRight": case "d": case "D": return send({ kind: "next" });
      case "ArrowLeft": case "a": case "A": return send({ kind: "prev" });
      case "Enter": return send({ kind: "open" });
      case "Escape": case "Backspace": return send({ kind: "back" });
      case "p": case "P":
        return send({ kind: navigation.get().mode === "assistant" && views.dashboard()?.paused ? "resume" : "pause" });
      case "g": case "G": return send({ kind: "guest" });
      case "h": case "H": case "?": return send({ kind: "show_help" });
      case "c": case "C": e.preventDefault(); return toggleCamera();
      case "m": case "M": e.preventDefault(); return toggleSpeech();
      case "/": e.preventDefault(); return document.getElementById("ncmd-input")?.focus();
    }
  };
}
