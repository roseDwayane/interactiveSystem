/* Records how the product behaves now, as two fixtures. Each case runs twice, and nothing is
   saved unless every case gives the same result both times. An existing fixture is never replaced. */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { checkEmitted, runKey, SECTIONS as KEYS } from "./keyCases";
import { checkSources, runMode, SECTIONS as MODES, type ModeCase, type RecordedMode, type Section } from "./modeCases";
import { checkProduct } from "./product";

const FOLDER = fileURLToPath(new URL("../fixtures/", import.meta.url));
const FILES = ["modeMatrix.json", "keyMap.json"];

/** One case on each line, so a change is easy to see. */
function format(fixture: object) {
  const list = (value: unknown) => (Array.isArray(value)
    ? `[\n${value.map((one) => JSON.stringify(one)).join(",\n")}\n]` : JSON.stringify(value));
  return `{\n${Object.entries(fixture).map(([name, value]) => `${JSON.stringify(name)}: ${list(value)}`).join(",\n")}\n}\n`;
}

async function recordTwice<C extends { id: string }, R extends C>(cases: C[], run: (one: C) => Promise<R>): Promise<R[]> {
  const recorded: R[] = [];
  for (const one of cases) {
    const first = await run(one), second = await run(one);
    expect.soft<unknown>(second, `${one.id} was different the second time`).toStrictEqual(first);
    recorded.push(first);
  }
  return recorded;
}

/** The specs require the same sections in the same order. */
async function recordAll<S extends string, C extends { id: string }, R extends C>(
  sections: Record<S, C[]>, run: (one: C) => Promise<R>,
): Promise<Record<S, R[]>> {
  const recorded = {} as Record<S, R[]>;
  for (const name of Object.keys(sections) as S[]) recorded[name] = await recordTwice(sections[name], run);
  return recorded;
}

test("record both fixtures", async ({ browser }) => {
  test.setTimeout(30 * 60_000);
  const existing = FILES.filter((name) => existsSync(FOLDER + name));
  if (existing.length > 0) throw new Error(`Not recorded: ${existing.join(" and ")} already exists and is never replaced`);
  const recordedFrom = checkProduct();

  const modes = await recordAll<Section, ModeCase, RecordedMode>(MODES, (one) => runMode(browser, one));
  const modeMatrix = { recordedFrom, ...modes };
  const keyMap = { recordedFrom, ...await recordAll(KEYS, (one) => runKey(browser, one)) };

  checkSources(modeMatrix.matrix);
  checkEmitted(keyMap);
  expect(checkProduct(), "the product must not change while it is recorded").toEqual(recordedFrom);
  expect(test.info().errors, "every case must give the same result twice").toEqual([]);

  mkdirSync(FOLDER, { recursive: true });
  // "wx" also refuses a file that was created after the check above
  [modeMatrix, keyMap].forEach((fixture, i) => writeFileSync(FOLDER + FILES[i], format(fixture), { flag: "wx" }));
  for (const fixture of [modeMatrix, keyMap]) {
    console.log(Object.entries(fixture).filter(([, cases]) => Array.isArray(cases))
      .map(([name, cases]) => `${name}: ${cases.length}`).join(", "));
  }
});
