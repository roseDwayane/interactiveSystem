/* Proves that lint stops each forbidden dependency. The offending code is only text given a
   file name, so no broken file is ever added to the project. */
import { fileURLToPath } from "node:url";
import { loadESLint } from "eslint";
import { beforeAll, describe, expect, test } from "vitest";
import { ADAPTER_MAY_USE, LAYERS, MODULES } from "../eslint-layers.js";

const root = fileURLToPath(new URL("..", import.meta.url));
let eslint;
beforeAll(async () => {
  const ESLint = await loadESLint({ useFlatConfig: true });
  eslint = new ESLint({ cwd: root });
});

/** The boundary rules that `code` breaks in `file`. Other rules are not counted. */
async function broken(file, code) {
  const [result] = await eslint.lintText(code, { filePath: `${root}src/${file}` });
  const fatal = result.messages.filter((m) => m.fatal);
  expect(fatal, "the example must parse").toEqual([]);
  // a rule lowered to a warning does not stop anything
  return [...new Set(result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId))]
    .filter((id) => /^(layers\/|no-restricted-|no-undef)/.test(id ?? "")).sort();
}

const DOMAIN = ["nexus/types.ts", "nexus/intents.ts", "nexus/prompts.ts", "nexus/modeRules.ts",
  "nexus/identityRules.ts", "nexus/promptPolicy.ts", "world/cardCatalog.ts"];
const APPLICATION = ["nexus/ports.ts", "nexus/navigation.ts", "nexus/identityGate.ts", "dashboard/types.ts",
  "nexus/testing/fakePorts.ts"];
const ADAPTERS = ["nexus/bus.ts", "nexus/keyboard.ts", "nexus/speech.ts", "nexus/transcript.ts",
  "nexus/inputs.ts", "nexus/pose.ts", "nexus/voiceSession.ts", "tracking/gestures.ts", "tracking/controller.ts",
  "speaker/speakerClient.ts", "dashboard/registry.ts", "world/cards.ts", "particles/visualBus.ts",
  "nexus/systemStatus.ts"];
const INNER = [...DOMAIN, ...APPLICATION];

/** The same module written from the file's own folder, however deep that is. */
const from = (file, module) => `${"../".repeat(file.split("/").length - 1)}${module}`;

test("the layers are the ones in the architecture document", () => {
  const modules = (files) => files.map((file) => file.replace(/\.ts$/, "")).sort();
  expect(Object.fromEntries(Object.entries(LAYERS).map(([layer, list]) => [layer, [...list].sort()])))
    .toEqual({ domain: modules(DOMAIN), application: modules(APPLICATION), adapter: modules(ADAPTERS) });
  expect(MODULES).toEqual({
    "nexus/keyboard": { never: ["nexus/inputs", "nexus/speech"] },
    "dashboard/registry": { only: ["dashboard/types", "world/cardCatalog"] },
    "dashboard/system/": { local: ["dashboard/types", "nexus/ports"] },
    "dashboard/hyperscan/": { local: ["dashboard/types", "nexus/pose"] },
  });
  expect(ADAPTER_MAY_USE).toEqual(["tracking/tracker", "protocol/types"]);
});

describe.each(INNER)("%s", (file) => {
  test.each([
    ["React", 'import { useState } from "react"; export { useState };'],
    ["three.js", 'import * as THREE from "three"; export { THREE };'],
    ["a Node module", 'import { readFileSync } from "node:fs"; export { readFileSync };'],
    ["the bus", 'import { nexusBus } from "../nexus/bus"; export { nexusBus };'],
    ["the speaker client", 'import { speakerClient } from "../speaker/speakerClient"; export { speakerClient };'],
    ["a React view", 'import { NexusShell } from "../nexus/NexusShell"; export { NexusShell };'],
    ["only a type", 'import type { SpeakerResult } from "../speaker/speakerClient"; export type { SpeakerResult };'],
    ["a side effect", 'import "../nexus/speech";'],
    ["a file extension", 'import { nexusBus } from "../nexus/bus.ts"; export { nexusBus };'],
    ["a roundabout path", 'import { nexusBus } from "../world/../nexus/./bus"; export { nexusBus };'],
    ["a path from the site root", 'import { nexusBus } from "/src/nexus/bus"; export { nexusBus };'],
    ["a file outside src", 'import config from "../../package.json"; export { config };'],
    ["a named re-export", 'export { nexusBus } from "../nexus/bus";'],
    ["a full re-export", 'export * from "../nexus/bus";'],
    ["import()", 'export const load = () => import("../nexus/bus");'],
    ["import() of a template", "export const load = () => import(`../nexus/bus`);"],
    ["import() of a partly computed path", "export const load = (x: string) => import(`./types${x}`);"],
    ["import() of a variable", "export const load = (path: string) => import(path);"],
    ["an import type", 'export type Bus = typeof import("../nexus/bus");'],
    ["import = require()", 'import bus = require("../nexus/bus"); export { bus };'],
    ["import.meta", "export const url = import.meta.url;"],
    ["import.meta.glob", 'export const all = import.meta.glob("./*.ts", { eager: true });'],
    ["a worker", 'import Worker from "../nexus/types?worker"; export { Worker };'],
    ["a module's URL", 'import url from "../nexus/types.ts?url"; export { url };'],
  ])("may not import or use %s", async (_, code) => {
    expect(await broken(file, code.replaceAll('"../', `"${from(file, "")}`).replaceAll("`../", `\`${from(file, "")}`)))
      .toContain("layers/imports");
  });

  test.each([
    "nexus/bus", "nexus/speech", "nexus/transcript", "nexus/inputs", "nexus/pose", "nexus/keyboard",
    "nexus/voiceSession", "tracking/gestures", "tracking/controller", "speaker/speakerClient", "dashboard/registry", "world/cards",
    "particles/visualBus", "nexus/systemStatus", "nexus/NexusShell", "nexus/NexusHUD", "nexus/NexusHUD.js", "world/world", "world/WorldView",
    "dashboard/dashboard", "dashboard/hyperscan/hyperscan", "particles/ParticleScene", "tracking/tracker",
    "protocol/types", "pages/Queue/Queue", "nexus/notListed", "nexus/Bus",
  ])("may not import %s, even as a type", async (module) => {
    expect(await broken(file, `import { it } from "${from(file, module)}"; export { it };`)).toEqual(["layers/imports"]);
    expect(await broken(file, `export type { It } from "${from(file, module)}";`)).toEqual(["layers/imports"]);
  });

  test.each([
    "window", "document", "navigator", "localStorage", "location", "fetch", "WebSocket", "XMLHttpRequest",
    "setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "performance",
    "self", "globalThis", "console", "process", "Function", "eval", "Reflect",
    "EventSource", "RTCPeerConnection", "Worker", "indexedDB", "sessionStorage", "requestIdleCallback",
    "queueMicrotask", "setImmediate", "AudioContext", "Buffer", "global", "require", "structuredClone",
  ])("may not use %s", async (name) => {
    expect(await broken(file, `export const value = ${name};`)).toContain("no-restricted-globals");
  });

  test("may not ask whether an unknown name exists", async () => {
    expect(await broken(file, 'export const there = typeof __nexus !== "undefined";')).toEqual(["no-undef"]);
  });

  test("may not use the test stand-ins in product code", async () => {
    const expected = file.startsWith("nexus/testing/") ? [] : ["layers/imports"];
    expect(await broken(file, `import { fakes } from "${from(file, "nexus/testing/fakePorts")}"; export { fakes };`)).toEqual(expected);
  });

  test.each(["orientation", "webkitURL", "__nexus", "anythingUnknown"])("may not use the unknown name %s", async (name) => {
    expect(await broken(file, `export const value = ${name};`)).toEqual(["no-undef"]);
  });

  test.each([
    "React.ReactNode", "JSX.Element", "NodeJS.Timeout", "HTMLElement", "Window", "KeyboardEvent", "EventListener",
    "RequestInit", 'WindowEventMap["keydown"]', 'HTMLElementTagNameMap["canvas"]',
  ])("may not use the type %s", async (type) => {
    const rules = await broken(file, `export type Value = ${type};`);
    expect(rules.filter((id) => ["no-undef", "no-restricted-globals"].includes(id))).not.toEqual([]);
  });

  test.each([
    "declare const window: { innerWidth: number }; export const w = window.innerWidth;",
    "declare function setTimeout(run: () => void, ms: number): number; export const t = setTimeout(() => {}, 1);",
    "declare const __nexus: { get(): unknown }; export const s = __nexus.get();",
    "declare global { const bus: unknown } export const b = 1;",
    'declare module "react" { export const x: number } export const b = 1;',
    "declare class Worker { } export const w = Worker;",
    "declare const brand: unique symbol; export type Branded = { [brand]: true };",
  ])("may not declare an outside name: %s", async (code) => {
    expect(await broken(file, code)).toContain("no-restricted-syntax");
  });

  test.each([
    ["globalThis.window", "export const w = (globalThis as { window?: unknown }).window;", "no-restricted-globals"],
    ['globalThis["window"]', 'export const w = (globalThis as Record<string, unknown>)["window"];', "no-restricted-globals"],
    ["typeof window", 'export const browser = typeof window !== "undefined";', "no-restricted-globals"],
    ["the Function constructor", 'export const w = (() => {}).constructor("return window")();', "no-restricted-properties"],
    ["a disabling comment", "/* eslint-disable */\nexport const w = window;", "no-restricted-globals"],
  ])("may not reach the browser through %s", async (_, code, rule) => {
    expect(await broken(file, code)).toContain(rule);
  });

  test.each([".tsx", ".d.ts", ".js", ".mjs", "/index.ts", "/index.tsx"])("has the same rules as %s", async (form) => {
    const other = file.replace(/\.ts$/, form);
    const code = `import { nexusBus } from "${from(other, "nexus/bus")}"; export { nexusBus };`;
    expect(await broken(other, code)).toContain("layers/imports");
  });

  test("may use its own names, even ones a browser global has", async () => {
    expect(await broken(file, `
      export function pick(card: string): string;
      export function pick(card: number): number;
      export function pick(card: string | number) { return card; }
      export type Schedule = { schedule(run: () => void, ms: number): number; cancel(id: number): void };
      export type Parts = Partial<Record<string, readonly number[]>> & { when: Date; seen: Set<string>; match: RegExp };
      export class Count { constructor(readonly n = 0) {} next() { return new Count(this.n + 1); } }
      export class Named { declare readonly title: string; }
      export type TimerHandle = { readonly __brand: "timer" };
      export type Card = { name: string; status: string };
      export const label = (card: Card, name: string, status = card.status) => [name, status, Math.max(1, 2)].join();
      export const limits = new Map<string, number>([["open", 1]]);
      export const wait = new Promise<void>((resolve) => resolve());
    `)).toEqual([]);
  });
});

describe("imports between the layers", () => {
  test.each(DOMAIN)("%s may import the domain but not the application", async (file) => {
    expect(await broken(file, 'import type { Mode } from "../nexus/types"; export type M = Mode;')).toEqual([]);
    expect(await broken(file, 'import type { CardData } from "../world/cardCatalog"; export type C = CardData;')).toEqual([]);
    expect(await broken(file, 'import type { Dashboard } from "../dashboard/types"; export type D = Dashboard;')).toEqual(["layers/imports"]);
    expect(await broken(file, 'import type { P } from "../nexus/ports"; export type Q = P;')).toEqual(["layers/imports"]);
  });

  test.each(APPLICATION)("%s may import the domain and the application", async (file) => {
    for (const module of ["nexus/types", "world/cardCatalog", "dashboard/types", "nexus/ports"]) {
      expect(await broken(file, `import type { It } from "${from(file, module)}"; export type I = It;`), module).toEqual([]);
    }
  });

  test.each(ADAPTERS)("%s may not import React or a React component", async (file) => {
    expect(await broken(file, 'import { useState } from "react"; export { useState };')).toEqual(["layers/imports"]);
    expect(await broken(file, 'import { createRoot } from "react-dom/client"; export { createRoot };')).toEqual(["layers/imports"]);
    expect(await broken(file, 'import { NexusHUD } from "../nexus/NexusHUD"; export { NexusHUD };')).toEqual(["layers/imports"]);
    expect(await broken(file, 'import { WorldView } from "../world/WorldView.tsx"; export { WorldView };')).toEqual(["layers/imports"]);
    for (const path of [
      "react-router", "react-router-dom", "../nexus/NexusHUD.js", "../nexus/NexusHUD.jsx", "/src/nexus/NexusHUD",
      "../pages/Conversation/SocketContext", "../pages/Conversation/hooks/useLocalStorage", "../world/world",
      "../particles/ParticleScene", "../nexus/views", "../nexus/NexusHUD/index", "../nexus/Inputs", "../nexus/types?worker",
    ]) expect(await broken(file, `import { it } from "${path}"; export { it };`), path).toEqual(["layers/imports"]);
    expect(await broken(file, 'import { fakes } from "../nexus/testing/fakePorts"; export { fakes };')).toEqual(["layers/imports"]);
    expect(await broken(file, "export type View = React.ReactNode;")).toEqual(["no-restricted-globals"]);
    expect(await broken(file, "export type View = JSX.Element;")).toEqual(["no-restricted-globals"]);
    expect(await broken(file, 'export const all = import.meta.glob("./*.tsx");')).toEqual(["layers/imports"]);
    for (const comment of ["// eslint-disable-next-line layers/imports", "/* eslint-disable */", '/* eslint layers/imports: "off" */']) {
      expect(await broken(file, `${comment}\nimport { useState } from "react"; export { useState };`), comment).toEqual(["layers/imports"]);
    }
  });

  test.each(["tracking/gestures.ts", "tracking/controller.ts", "particles/visualBus.ts"])(
    "%s may use the tracker and the protocol types", async (file) => {
      expect(await broken(file, 'import type { TrackerState } from "../tracking/tracker"; export type T = TrackerState;')).toEqual([]);
      expect(await broken(file, 'import type { SocketStatus } from "../protocol/types"; export type S = SocketStatus;')).toEqual([]);
    });

  test.each(ADAPTERS.filter((file) => file !== "dashboard/registry.ts"))(
    "%s may import inner layers and use the browser", async (file) => {
      expect(await broken(file, `
        import type { Mode } from "../nexus/types";
        import type { Dashboard } from "../dashboard/types";
        export type Both = [Mode, Dashboard];
        export const later = (run: () => void) => window.setTimeout(run, 1);
      `)).toEqual([]);
    });
});

describe("modules with their own rule", () => {
  test("the keyboard may not load inputs or speech", async () => {
    expect(await broken("nexus/keyboard.ts", 'import { inputs } from "./inputs"; export { inputs };')).toEqual(["layers/imports"]);
    expect(await broken("nexus/keyboard.ts", 'import { speech } from "./speech"; export { speech };')).toEqual(["layers/imports"]);
    expect(await broken("nexus/keyboard.ts", 'import { describeIntent } from "./intents"; export { describeIntent };')).toEqual([]);
  });

  test("the dashboard registry may not know any dashboard", async () => {
    for (const path of ["./dashboard", "./hyperscan/hyperscan", "./system/systemDashboard", "./types?worker",
      "../nexus/bus", "../nexus/speech", "../world/cards", "../nexus/ports", "three"]) {
      expect(await broken("dashboard/registry.ts", `import * as it from "${path}"; export { it };`), path).toEqual(["layers/imports"]);
    }
    expect(await broken("dashboard/registry.ts", 'export const all = import.meta.glob("./*/*.ts", { eager: true });')).toEqual(["layers/imports"]);
    expect(await broken("dashboard/registry.ts", '/* eslint-disable */\nimport { createDashboard } from "./dashboard"; export { createDashboard };'))
      .toEqual(["layers/imports"]);
    expect(await broken("dashboard/registry.ts", `
      import type { Dashboard } from "./types";
      import type { DashKind } from "../world/cardCatalog";
      export type Create = (kind: DashKind) => Dashboard;
    `)).toEqual([]);
  });

  test.each(["systemDashboard.ts", "status.ts", "systemDashboard.tsx", "parts/status.ts"])("dashboard/system/%s may read state only through the port", async (name) => {
    const file = `dashboard/system/${name}`;
    for (const module of ["nexus/bus", "particles/visualBus", "nexus/bus?direct", "nexus/speech", "nexus/systemStatus",
      "tracking/controller", "dashboard/scene", "dashboard/registry", "lib/status", "nexus/testing/fakePorts"]) {
      const code = `import * as it from "${from(file, module)}"; export { it };`;
      expect(await broken(file, code), module).toEqual(["layers/imports"]);
      expect(await broken(file, `/* eslint-disable */\n${code}`), module).toEqual(["layers/imports"]);
    }
    expect(await broken(file, 'export const all = import.meta.glob("../../nexus/bus.ts", { eager: true });')).toEqual(["layers/imports"]);
    expect(await broken(file, "export const load = (x: string) => import(`../../nexus/${x}`);")).toEqual(["layers/imports"]);
    for (const path of [from(file, "dashboard/types"), from(file, "nexus/ports"), from(file, "nexus/types"),
      from(file, "dashboard/system/layout"), "./system.css", "three"]) {
      expect(await broken(file, `import * as it from "${path}"; export { it };`), path).toEqual([]);
    }
  });

  /* The HYPERSCANNING dashboard and its detail pages. The shell reaches them through the Dashboard
     type alone; the only thing they take from it is the head pose, which the 3D stage follows. */
  test.each(["hyperscan.ts", "detailLayer.ts", "detailViews.ts", "stage.ts", "pages/gaze.ts"])("dashboard/hyperscan/%s knows nothing of the shell", async (name) => {
    const file = `dashboard/hyperscan/${name}`;
    for (const module of ["nexus/bus", "nexus/navigation", "nexus/keyboard", "nexus/ports", "nexus/systemStatus", "nexus/speech",
      "particles/visualBus", "tracking/controller", "dashboard/registry", "dashboard/scene", "dashboard/system/systemDashboard", "nexus/testing/fakePorts"]) {
      const code = `import * as it from "${from(file, module)}"; export { it };`;
      expect(await broken(file, code), module).toEqual(["layers/imports"]);
      expect(await broken(file, `/* eslint-disable */\n${code}`), module).toEqual(["layers/imports"]);
    }
    expect(await broken(file, 'export const all = import.meta.glob("../../nexus/*.ts", { eager: true });')).toEqual(["layers/imports"]);
    for (const path of [from(file, "dashboard/types"), from(file, "nexus/pose"), from(file, "nexus/types"), from(file, "world/cardCatalog"),
      from(file, "dashboard/hyperscan/data"), from(file, "dashboard/hyperscan/quoted.json"), "./hyperscan.css", "three"]) {
      expect(await broken(file, `import * as it from "${path}"; export { it };`), path).toEqual([]);
    }
  });

  test.each(DOMAIN.flatMap((file) => [".test.ts", ".aliases.test.ts"].map((end) => file.replace(".ts", end))))("%s may not use mocks or outer layers", async (file) => {
    for (const code of [
      'import { vi } from "vitest"; export { vi };',
      'import { vi as mocks } from "vitest"; export { mocks };',
      'import { vitest } from "vitest"; export { vitest };',
      'import * as all from "vitest"; export { all };',
      '/* eslint-disable */\nimport { vi } from "vitest"; export { vi };',
      'import { expect, test, vi } from "vitest"; export { expect, test, vi };',
      'import { vi as it } from "vitest"; export { it };',
      'const { vi } = await import("vitest"); export { vi };',
      'export const all = import.meta.glob("./keyboard.ts", { eager: true });',
      'export const it = (import.meta as unknown as { vitest?: unknown }).vitest;',
      'import { fake } from "../../e2e/fixtures/mocks"; export { fake };',
      'import config from "../../e2e/tsconfig.json"; export { config };',
      'import data from "../../e2e/fixtures-old/data.json"; export { data };',
      'export * from "vitest";',
      'import { mock } from "node:test"; export { mock };',
      'import { fn } from "@vitest/spy"; export { fn };',
      'import { fakes } from "../nexus/testing/fakePorts"; export { fakes };',
      'import { nexusBus } from "../nexus/bus"; export { nexusBus };',
      'import { useState } from "react"; export { useState };',
    ]) expect(await broken(file, code), code).toEqual(["layers/domain-test"]);
    expect(await broken(file, 'import type { Mode } from "../nexus/types"; import data from "../../e2e/fixtures/modeMatrix.json"; export const m: Mode = data.mode as Mode;')).toEqual([]);
    expect(await broken(file, 'import { expect, test } from "vitest"; test("x", () => expect(1).toBe(1));')).toEqual([]);
    expect(await broken(file, 'import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, test } from "vitest"; export { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, test };')).toEqual([]);
  });
});

describe("tests", () => {
  const lint = async (code, file = "e2e/example.spec.ts") => {
    const [result] = await eslint.lintText(code, { filePath: root + file });
    return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId);
  };

  test.each([
    'test.skip("x", () => {});', 'test.only("x", () => {});', 'test.fixme("x", () => {});', 'test.todo("x");',
    'test.describe.skip("x", () => {});', 'test.describe.only("x", () => {});', "test.skipIf(true);", "test.fail();",
    "/* eslint-disable */ test.only('x', () => {});", "test.info().fail();", "test.concurrent.fails('x', () => {});",
  ])("may not contain %s", async (code) => {
    expect(await lint(`import { test } from "@playwright/test";\n${code}`)).toContain("no-restricted-syntax");
  });

  test.each([
    "e2e/example.spec.ts", "e2e/harness/example.tsx", "e2e/support/example.ts", "e2e/support/knownBug.ts",
    "tests/example.test.mjs", "src/nexus/example.test.ts",
  ])("%s follows the usual rules and may not skip", async (file) => {
    expect(await lint('import { test } from "somewhere";\ntest.skip("x", () => {});', file)).toEqual(["no-restricted-syntax"]);
    expect(await lint('import { test } from "somewhere";\ntest.runIf(true);', file)).toEqual(["no-restricted-syntax"]);
    if (!file.endsWith(".mjs")) {
      expect(await lint("export const x = (p: any) => p;", file)).toEqual(["@typescript-eslint/no-explicit-any"]);
    }
  });

  test("may call expect.fail", async () => {
    expect(await lint('import { expect } from "@playwright/test";\nexpect.fail("x");')).toEqual([]);
  });

  test("may be ordinary", async () => {
    expect(await lint('import { test } from "@playwright/test";\ntest("x", () => {});')).toEqual([]);
  });
});
