/* The cells of the HYPERSCANNING page that open a detail page, in the order they stand on the
   page, and the rules for opening and closing one. Nothing here touches the page. */

export type CellId =
  | "phases" | "accuracy"
  | "calibrate" | "entropy" | "fuzzify" | "rules" | "defuzzify" | "verdict"
  | "gaze" | "eeg" | "view" | "fusion" | "events" | "timeline";

export type Cell = { id: CellId; title: string };

/** Tab and the arrow keys follow this order, which is the order of the elements on the page. */
export const CELLS: Cell[] = [
  { id: "phases", title: "INTERACTION PHASES" },
  { id: "accuracy", title: "ACCURACY · GAZE, EEG AND FUSED" },
  { id: "calibrate", title: "STEP 1 · CALIBRATE" },
  { id: "entropy", title: "STEP 2 · ENTROPY" },
  { id: "fuzzify", title: "STEP 3 · FUZZIFY" },
  { id: "rules", title: "STEP 4 · RULES" },
  { id: "defuzzify", title: "STEP 5 · DEFUZZIFY" },
  { id: "verdict", title: "STEP 6 · VERDICT" },
  { id: "gaze", title: "I · GAZE ENCODER" },
  { id: "eeg", title: "II · EEG ENCODER" },
  { id: "view", title: "DYADIC SESSION · THIS WINDOW" },
  { id: "fusion", title: "III · FUZZY FUSION" },
  { id: "events", title: "IV · EVENT LOG" },
  { id: "timeline", title: "α · FUSION WEIGHT OVER TIME" },
];

export const cellIndex = (id: CellId) => CELLS.findIndex((cell) => cell.id === id);
export const isCellId = (text: string | null | undefined): text is CellId => CELLS.some((cell) => cell.id === text);

/** Which page is open, and whether closing it must start the replay again. */
export type DetailState = { open: CellId | null; resumeOnClose: boolean };
export const CLOSED: DetailState = { open: null, resumeOnClose: false };

/** Opening the first page stops a running replay and remembers that. Going from one page to
    another keeps what was remembered. */
export function opened(state: DetailState, id: CellId, paused: boolean): DetailState {
  return { open: id, resumeOnClose: state.open === null ? !paused : state.resumeOnClose };
}

/** Whether opening `id` from this state must pause the replay now. */
export const mustPause = (state: DetailState, paused: boolean) => state.open === null && !paused;

/** The user paused or resumed while a page was open: the replay stays as they left it. */
export const userTookOver = (state: DetailState): DetailState => ({ ...state, resumeOnClose: false });

/** Whether closing must start the replay again: only if opening stopped it and it is still stopped. */
export const mustResume = (state: DetailState, paused: boolean) => state.open !== null && state.resumeOnClose && paused;

/** The cell `by` places after the open one, going round at both ends; null when none is open. */
export function neighbour(state: DetailState, by: number): CellId | null {
  if (state.open === null) return null;
  const n = CELLS.length;
  return CELLS[((cellIndex(state.open) + by) % n + n) % n].id;
}
