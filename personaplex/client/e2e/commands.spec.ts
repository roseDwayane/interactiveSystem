/* Voice commands said to the real shell on the recording page (Stories 2 and 3). Only the
   recogniser is fake: the sentence goes through the shell's own speech handling. */
import { expect, test } from "@playwright/test";
import { onFreshPage, recordSpeech, type Start } from "./support/harness";

test("in Assistant, 下一步 then 上一步 call the dashboard's next() and prev() once each (Story 2)", async ({ browser }) => {
  const recorded = await onFreshPage(browser, { mode: "assistant", identity: "guest" },
    (page) => recordSpeech(page, "下一步", "上一步"), { speech: true });
  expect(recorded.actions.map(({ target, method }) => [target, method])).toEqual([["dashboard", "next"], ["dashboard", "prev"]]);
  expect(recorded.after.mode).toBe("assistant");
  // the HUD's command record shows the last sentence, recognised
  expect(recorded.command).toEqual({ text: "上一步", source: "speech", ok: true });
});

test("a sentence that matches nothing calls nothing, so the recogniser really is listening (Story 2)", async ({ browser }) => {
  const recorded = await onFreshPage(browser, { mode: "assistant", identity: "guest" },
    (page) => recordSpeech(page, "xyzzy"), { speech: true });
  expect(recorded.actions).toEqual([]);
  expect(recorded.command).toEqual({ text: "xyzzy", source: "speech", ok: false });
});

/* Story 3 (UC-3): each rejected sentence is said where the intent it used to give has an effect, so
   "nothing happened" can only mean that it is no longer a command. */
const REJECTED: [string, Start][] = [
  ["我今天工作很忙", { mode: "embodied", identity: "guest" }],            // was enter_world
  ["這個世界真大", { mode: "embodied", identity: "guest" }],              // was enter_world
  ["that's right", { mode: "world", identity: "guest" }],                // was next
  ["I left my keys at the office", { mode: "world", identity: "guest" }], // was prev
  ["今天天氣怎麼樣", { mode: "world", identity: "guest" }],               // was focus_card WEATHER
  ["my brain hurts", { mode: "world", identity: "guest" }],              // was focus_card HYPERSCANNING
  ["what is on your mind, play it cool", { mode: "assistant", identity: "guest", paused: true }], // was resume
  ["hold on a second", { mode: "assistant", identity: "guest" }],        // was pause
];

for (const [sentence, start] of REJECTED) {
  test(`「${sentence}」 is heard, and changes nothing (Story 3)`, async ({ browser }) => {
    const recorded = await onFreshPage(browser, start, (page) => recordSpeech(page, sentence), { speech: true });
    expect(recorded.command).toEqual({ text: sentence, source: "speech", ok: false });
    expect(recorded.actions).toEqual([]);
    expect(recorded.after).toEqual(recorded.before);
  });
}
