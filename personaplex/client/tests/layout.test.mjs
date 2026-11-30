/* Files that no rule or test runner would notice. */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { LAYERS, OUTER } from "../eslint-layers.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const list = (folder) => readdirSync(`${root}${folder}`, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() || entry.isSymbolicLink())
  .map((entry) => `${entry.parentPath}/${entry.name}`.slice(root.length));

const isCode = (file) => /\.[cm]?[jt]sx?$/.test(file);

test("every NEXUS source file belongs to exactly one layer, under its exact name", () => {
  const listed = [...Object.values(LAYERS).flat().map((module) => `src/${module}.ts`), ...OUTER.map((file) => `src/${file}`)];
  expect(listed.filter((file, i) => listed.indexOf(file) !== i), "listed twice").toEqual([]);

  const found = ["nexus", "world", "dashboard", "tracking", "speaker", "particles"]
    .flatMap((folder) => list(`src/${folder}`))
    .filter((file) => isCode(file) && !file.endsWith(".test.ts"));
  expect(found.length).toBeGreaterThan(0);
  expect(found.filter((file) => !listed.includes(file)), "add these to eslint-layers.js").toEqual([]);
});

describe("every file that looks like a test is run", () => {
  const runs = {
    src: /^src\/.+\.test\.ts$/,
    tests: /^tests\/.+\.test\.mjs$/,
    e2e: /^e2e\/.+\.spec\.ts$/,
  };

  test.each(Object.keys(runs))("in %s/", (folder) => {
    const tests = list(folder).filter((file) => isCode(file) && /[._-](test|spec)s?\./.test(file));
    expect(tests.length).toBeGreaterThan(0);
    expect(tests.filter((file) => !runs[folder].test(file)), "no test runner picks these up").toEqual([]);
  });

  test("no code in tests/ or e2e/ escapes both the runners and the type check", () => {
    expect(list("tests").filter((file) => isCode(file) && !runs.tests.test(file))).toEqual([]);
    expect(list("e2e").filter((file) => isCode(file) && !/\.tsx?$/.test(file))).toEqual([]);
  });

  // the name decides which lint rules apply, such as the ban on mocks in domain tests
  test("every unit test is named after the module beside it", () => {
    const modules = [...Object.values(LAYERS).flat(), ...OUTER.map((file) => file.replace(/\.tsx?$/, ""))];
    const named = (file) => modules.some((module) => file.startsWith(`src/${module}.`) && /^([\w-]+\.)?test\.ts$/.test(file.slice(`src/${module}.`.length)));
    expect(list("src").filter((file) => runs.src.test(file) && !named(file))).toEqual([]);
  });

  test("the recorded sentences are still there", () => {
    expect(list("src")).toContain("src/nexus/intents.test.ts");
  });
});

/** The first import cycle in a graph of file → imported files, or null. */
function findCycle(graph) {
  const done = new Set(), path = [];
  const visit = (file) => {
    if (path.includes(file)) return [...path.slice(path.indexOf(file)), file];
    if (done.has(file)) return null;
    path.push(file);
    for (const next of graph[file] ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    path.pop();
    done.add(file);
    return null;
  };
  for (const file of Object.keys(graph)) {
    const cycle = visit(file);
    if (cycle) return cycle;
  }
  return null;
}

/** Relative imports between the given files, including type-only ones. */
function importGraph(sources) {
  const files = Object.keys(sources);
  const find = (path) => [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`,
    path.replace(/\.jsx?$/, ".ts"), path.replace(/\.jsx?$/, ".tsx")].find((file) => files.includes(file));
  return Object.fromEntries(files.map((file) => [file, ts.preProcessFile(sources[file], true, true).importedFiles
    .filter(({ fileName }) => fileName.startsWith("."))
    .map(({ fileName }) => find(join(dirname(file), fileName.replace(/[?#].*$/, ""))))
    .filter(Boolean)]));
}

describe("imports never form a cycle", () => {
  test("a cycle is found, however it is written", () => {
    expect(findCycle(importGraph({
      "src/a.ts": 'import "./b";',
      "src/b.ts": 'export type { C } from "./sub/c.js";',
      "src/sub/c.ts": 'export const load = () => import("../a");',
      "src/d.ts": 'import "./a"; import "react";',
    }))).toEqual(["src/a.ts", "src/b.ts", "src/sub/c.ts", "src/a.ts"]);
    expect(findCycle(importGraph({ "src/a.ts": 'import "./b"; import "./c";', "src/b.ts": 'import "./c";', "src/c.ts": "" }))).toBeNull();
  });

  test("in src/", () => {
    const files = list("src").filter((file) => /\.tsx?$/.test(file));
    const graph = importGraph(Object.fromEntries(files.map((file) => [file, readFileSync(root + file, "utf8")])));
    expect(Object.values(graph).flat().length).toBeGreaterThan(100);
    expect(findCycle(graph)).toBeNull();
  });
});
