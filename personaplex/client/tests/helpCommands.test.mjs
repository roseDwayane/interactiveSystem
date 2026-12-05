/* Story 2: every voice command in the HUD's own text must be a command, so that one added to the
   text later must match too. 「暫停／繼續」 names two commands. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { matchIntent } from "../src/nexus/intents";

const hud = readFileSync(new URL("../src/nexus/NexusHUD.tsx", import.meta.url), "utf8").split("\n");
const quoted = (line) => [...line.matchAll(/「([^」]+)」/g)].flatMap(([, text]) => text.split("／"));
const hint = quoted(hud.find((line) => line.trimStart().startsWith("assistant:")) ?? "");
const speechRowLine = hud.find((line) => line.includes("<th>語音</th>")) ?? "";
const speechRow = quoted(speechRowLine);
// the English examples after 英文同樣可用：, the box's placeholder, and World's own hint
const english = (speechRowLine.match(/英文同樣可用：([^.]*)\./)?.[1] ?? "").split(",").map((text) => text.trim());
const placeholder = (hud.find((line) => line.includes("placeholder=")) ?? "").match(/輸入指令：([^"]*)"/)?.[1].split(" · ") ?? [];
const worldHint = quoted(readFileSync(new URL("../src/world/WorldView.tsx", import.meta.url), "utf8").split("\n").find((line) => line.includes('className="whint"')) ?? "");

describe("the HUD's voice commands", () => {
  test("the HUD names the commands this test expects", () => {
    expect(hint).toEqual(["暫停", "繼續", "下一步", "返回"]);
    expect(speechRow).toEqual(["進入工作模式", "打開專案", "打開超掃描", "下一個", "返回", "待機", "暫停", "繼續", "訪客模式"]);
    expect(english).toEqual(["open markets", "next", "go back", "home"]);
    expect(placeholder).toEqual(["進入工作模式", "open projects", "返回"]);
    expect(worldHint).toEqual(["打開專案"]);
  });

  test.each([...hint, ...speechRow, ...english, ...placeholder, ...worldHint])("「%s」 is a command", (sentence) => {
    expect(matchIntent(sentence, "speech")).not.toBeNull();
  });
});
