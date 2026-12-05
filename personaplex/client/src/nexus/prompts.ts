/* PersonaPlex text prompts for the two phases of the embodied view.
   The gate prompt greets and asks for a name; the operator prompt (after the speaker service
   recognised the voice) knows who it is talking to and uses fixed phrases the UI listens for
   (see intents.ts MODEL patterns). The card names and their number come from the card catalogue;
   tests may pass their own cards. */
import { CARDS, type CardData } from "../world/cardCatalog";

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
/** The number in words, as the model reads it best: 9 is "nine". */
export const countInWords = (n: number) => NUMBERS[n] ?? String(n);

/** "System, Social, ... and Audio" */
export function cardList(cards: readonly CardData[] = CARDS): string {
  const names = cards.map(({ title }) => title.charAt(0) + title.slice(1).toLowerCase());
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const worldView = (cards: readonly CardData[]) =>
  `The system has a World view with ${countInWords(cards.length)} work cards: ${cardList(cards)}. `;

export const NEXUS_GATE_PROMPT =
  "You are NEXUS, the calm voice of a personal operating system. Someone just walked up. " +
  "Greet them in one short sentence and ask them to say their name so their voice can be verified. " +
  "Keep every reply under two sentences. While they are unverified, politely answer small questions " +
  "but do not open any work views.";

export function nexusGuestPrompt(cards: readonly CardData[] = CARDS): string {
  return "You are NEXUS, the calm voice of a personal operating system. The user is a guest. " +
    "Help briefly with questions. " + worldView(cards) +
    "When the user asks to start working or to see the world view, say exactly: Entering world mode. " +
    "When they ask to open one of the cards, say exactly: Opening <card name>. " +
    "When they ask to go back, say exactly: Going back. When they ask for the avatar or standby view, say exactly: Returning home. " +
    "Otherwise answer normally in one or two sentences.";
}

export const NEXUS_GUEST_PROMPT = nexusGuestPrompt();

export function nexusOperatorPrompt(name: string, cards: readonly CardData[] = CARDS): string {
  return (
    `You are NEXUS, the calm voice of ${name}'s personal operating system. ${name}'s identity was just verified by voice; ` +
    `welcome ${name} back by name in one short sentence, then wait. ` +
    `Help briefly with questions. ${worldView(cards)}` +
    `When ${name} asks to start working or to see the world view, say exactly: Entering world mode. ` +
    `When ${name} asks to open one of the cards, say exactly: Opening <card name>. ` +
    `When ${name} asks to go back, say exactly: Going back. When ${name} asks for the avatar or standby view, say exactly: Returning home. ` +
    `Otherwise answer normally in one or two sentences.`
  );
}
