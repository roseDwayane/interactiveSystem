/* Phase C, after its review: a pinch tap in Assistant. */
import { expect, test } from "vitest";
import { onScreen, tapInAssistant, type Found } from "./gestures";

/** A stand-in for an element that lies inside the given selectors. */
const inside = (within: Record<string, { cell?: string }>): Found => ({ closest: (selector) => (selector in within ? { dataset: within[selector] } : null) });

test("on a cell it opens the cell's page", () => {
  expect(tapInAssistant(inside({ "[data-cell]": { cell: "timeline" } }))).toEqual({ kind: "open", page: "timeline" });
});

test("on the ✕ or the backdrop of an open page it closes the page, as a click does", () => {
  expect(tapInAssistant(inside({ "[data-close]": {} }))).toEqual({ kind: "back" });
  // the backdrop lies over the cells: what is under it does not count
  expect(tapInAssistant(inside({ "[data-close]": {}, "[data-cell]": { cell: "eeg" } }))).toEqual({ kind: "back" });
});

test("anywhere else, or nowhere, it pauses or resumes", () => {
  expect(tapInAssistant(inside({}))).toEqual({ kind: "pause" });
  expect(tapInAssistant(null)).toEqual({ kind: "pause" });
  expect(tapInAssistant(inside({ "[data-cell]": {} }))).toEqual({ kind: "pause" });
});

test("a tracker position becomes the point on the screen", () => {
  expect(onScreen(-1, 1, 800, 600)).toEqual({ x: 0, y: 0 });
  expect(onScreen(0, 0, 800, 600)).toEqual({ x: 400, y: 300 });
  expect(onScreen(1, -1, 800, 600)).toEqual({ x: 800, y: 600 });
});
