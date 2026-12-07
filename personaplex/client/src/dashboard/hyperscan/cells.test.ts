/* Story H2: which cells open a detail page, and when opening and closing one stops and starts
   the replay. */
import { describe, expect, test } from "vitest";
import { CELLS, CLOSED, cellIndex, isCellId, mustPause, mustResume, neighbour, opened, userTookOver } from "./cells";

test("there are fourteen cells, each with its own name, in the order of the page", () => {
  expect(CELLS.map((cell) => cell.id)).toEqual([
    "phases", "accuracy", "calibrate", "entropy", "fuzzify", "rules", "defuzzify", "verdict",
    "gaze", "eeg", "view", "fusion", "events", "timeline",
  ]);
  expect(new Set(CELLS.map((cell) => cell.title)).size).toBe(14);
  expect(CELLS.every((cell) => cell.title.length > 5 && !/[a-z]/.test(cell.title))).toBe(true);
  expect(cellIndex("view")).toBe(10);
  expect([isCellId("view"), isCellId("ticker"), isCellId(""), isCellId(null), isCellId(undefined)]).toEqual([true, false, false, false, false]);
});

describe("opening a page", () => {
  test("stops a running replay, and closing starts it again", () => {
    expect(mustPause(CLOSED, false)).toBe(true);
    const state = opened(CLOSED, "gaze", false);
    expect(state).toEqual({ open: "gaze", resumeOnClose: true });
    expect(mustResume(state, true)).toBe(true);
  });

  test("leaves a paused replay paused, also after closing", () => {
    expect(mustPause(CLOSED, true)).toBe(false);
    const state = opened(CLOSED, "gaze", true);
    expect(state).toEqual({ open: "gaze", resumeOnClose: false });
    expect(mustResume(state, true)).toBe(false);
  });

  test("going on to another page neither pauses again nor forgets what the first one did", () => {
    const first = opened(CLOSED, "gaze", false);
    expect(mustPause(first, true)).toBe(false);
    const second = opened(first, "eeg", true);      // paused by now, because the first page stopped it
    expect(second).toEqual({ open: "eeg", resumeOnClose: true });
    expect(mustResume(second, true)).toBe(true);
  });

  test("once the user pauses or resumes, closing changes nothing", () => {
    const resumed = userTookOver(opened(CLOSED, "gaze", false));
    expect(resumed).toEqual({ open: "gaze", resumeOnClose: false });
    expect(mustResume(resumed, false)).toBe(false);   // running, as the user left it
    expect(mustResume(resumed, true)).toBe(false);    // paused again by the user: stays paused
    expect(userTookOver(opened(resumed, "eeg", false)).resumeOnClose).toBe(false);
  });

  test("a replay that something else started again is not started twice", () => {
    expect(mustResume(opened(CLOSED, "gaze", false), false)).toBe(false);
  });

  test("with no page open there is nothing to resume, and no neighbour", () => {
    expect(mustResume(CLOSED, true)).toBe(false);
    expect(neighbour(CLOSED, 1)).toBeNull();
    expect(userTookOver(CLOSED)).toEqual(CLOSED);
  });
});

test("next and prev go round the fourteen cells", () => {
  const at = (id: Parameters<typeof opened>[1]) => opened(CLOSED, id, true);
  expect(neighbour(at("phases"), 1)).toBe("accuracy");
  expect(neighbour(at("phases"), -1)).toBe("timeline");
  expect(neighbour(at("timeline"), 1)).toBe("phases");
  expect(neighbour(at("verdict"), 1)).toBe("gaze");
  let state = at("phases");
  const seen = [];
  for (let i = 0; i < 14; i++) { seen.push(state.open); state = opened(state, neighbour(state, 1)!, true); }
  expect(seen).toEqual(CELLS.map((cell) => cell.id));
  expect(state.open).toBe("phases");
});
