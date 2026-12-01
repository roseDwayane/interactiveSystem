/* Which prompt a guest talks with. */
import { NEXUS_GATE_PROMPT, NEXUS_GUEST_PROMPT } from "./prompts";

/** Only the default gate prompt, which asks for the user's name, is replaced. Returns null when the
    prompt must stay: the user chose another one, or there is no voice session. */
export function promptForGuest(current: string | null): string | null {
  return current === NEXUS_GATE_PROMPT ? NEXUS_GUEST_PROMPT : null;
}
