/* Voice commands that the help lists, said to the real shell on the recording page (Story 2). Only
   the recogniser is fake: the sentence goes through the shell's own speech handling. */
import { expect, test } from "@playwright/test";
import { onFreshPage, recordSpeech } from "./support/harness";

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
