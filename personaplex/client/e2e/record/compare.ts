/* Compares the product with the fixtures. Nothing here can write one. */
import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";

export function readFixture<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8")) as T;
}

/* Both fixtures were recorded from this version, before the shell was refactored. Never replace
   these values with the current commit or files, which the refactor changes. */
const RECORDED_FROM = {
  label: "lint-fixed shell",
  commit: "5986f8cea96855e315e29f58aba92c738d7068fd",
  nexusShellBlob: "156e4138a26a514ff2bfd80dc895ed34d4a2d68c",
  baseline: "34f6322bd8b29d6756b223bb25d407872d1e0a34",
  changedSinceBaseline: [
    { file: "personaplex/client/src/tracking/gestures.ts", blob: "d814a0d4432dd2f2a1f7074e40af593b092a4e52" },
  ],
};

/** The fixture must have exactly these sections and cases, so none can go missing without being
    noticed, and no section can be left out of the comparison. */
export function expectSameCases<S extends string>(
  fixture: Record<S, { id: string }[]>, sections: Record<S, { id: string }[]>,
) {
  const names = Object.keys(sections) as S[];
  expect(Object.keys(fixture)).toEqual(["recordedFrom", ...names]);
  expect(Object.entries(fixture)[0]).toEqual(["recordedFrom", RECORDED_FROM]);
  for (const name of names) {
    expect(sections[name].length, `${name} must have cases`).toBeGreaterThan(0);
    expect(fixture[name].map(({ id }) => id), name).toEqual(sections[name].map(({ id }) => id));
  }
  const ids = names.flatMap((name) => fixture[name].map(({ id }) => id));
  expect(new Set(ids).size, "every id must be unique").toBe(ids.length);
}

/* Small groups, because every case needs a page of its own. */
const SIZE = 40;
/** Every case of every section, in groups. Each group becomes one test. */
export function groupsOf<S extends string, C>(sections: Record<S, C[]>) {
  return (Object.keys(sections) as S[]).flatMap((name) => {
    const all = sections[name], groups: { title: string; name: S; cases: C[] }[] = [];
    for (let i = 0; i < all.length; i += SIZE) {
      const cases = all.slice(i, i + SIZE);
      groups.push({ title: `${name}: cases ${i + 1}–${i + cases.length}`, name, cases });
    }
    return groups;
  });
}

/** Run every case again. One that differs, or cannot run, does not stop the others. */
export async function expectSame<C extends { id: string }, R extends C>(
  recorded: R[], cases: C[], run: (one: C) => Promise<R>,
) {
  expect(cases.length).toBeGreaterThan(0);
  for (const one of cases) {
    const now = await run(one).catch((error: Error) => `could not run: ${error.message}`);
    expect.soft(now, one.id).toEqual(recorded.find(({ id }) => id === one.id));
  }
}
