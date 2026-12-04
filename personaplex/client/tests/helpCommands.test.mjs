/* Story 2: every voice command in the HUD's own text must be a command, so that one added to the
   text later must match too. 「暫停／繼續」 names two commands. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { matchIntent } from "../src/nexus/intents";

const hud = readFileSync(new URL("../src/nexus/NexusHUD.tsx", import.meta.url), "utf8").split("\n");
const quoted = (line) => [...line.matchAll(/「([^」]+)」/g)].flatMap(([, text]) => text.split("／"));
const hint = quoted(hud.find((line) => line.trimStart().startsWith("assistant:")) ?? "");
const speechRow = quoted(hud.find((line) => line.includes("<th>語音</th>")) ?? "");

describe("the HUD's voice commands", () => {
  test("the HUD names the commands this test expects", () => {
    expect(hint).toEqual(["暫停", "繼續", "下一步", "返回"]);
    expect(speechRow).toEqual(["進入工作模式", "打開專案", "打開超掃描", "下一個", "返回", "待機", "暫停", "繼續", "訪客模式"]);
  });

  test.each([...hint, ...speechRow])("「%s」 is a command", (sentence) => {
    expect(matchIntent(sentence, "speech")).not.toBeNull();
  });
});
