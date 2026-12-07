/* Which file belongs to which layer, and what each layer may depend on.

     domain       rules and data; imports only other domain modules
     application  carries out the rules through interfaces; imports domain and application only
     adapter      connects the application to the browser and services; never imports React views
     outer        React views, 3D scenes, MediaPipe; may import anything

   Every source file in the six NEXUS folders must be listed here, as exactly `<module>.ts` (or a
   `.tsx` outer file): tests/layout.test.mjs fails for one that is not. Some listed files do not
   exist yet, so they are protected from the day they are added.

   These rules stop mistakes, not someone determined to get around them: reaching a global
   through a computed property name, for example, is not detected. */
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import globals from "globals";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "src");

export const LAYERS = {
  domain: [
    "nexus/types", "nexus/intents", "nexus/prompts", "nexus/modeRules", "nexus/identityRules",
    "nexus/promptPolicy", "world/cardCatalog",
  ],
  application: [
    "nexus/ports", "nexus/navigation", "nexus/identityGate", "dashboard/types",
    "nexus/testing/fakePorts", // stands in for the interfaces, so it may know nothing else
  ],
  adapter: [
    "nexus/bus", "nexus/keyboard", "nexus/speech", "nexus/transcript", "nexus/inputs", "nexus/pose",
    "nexus/voiceSession", "tracking/gestures", "tracking/controller", "speaker/speakerClient", "dashboard/registry", "nexus/systemStatus",
    "world/cards", "particles/visualBus",
  ],
};

/** Outermost files, with their extension. */
export const OUTER = [
  "nexus/NexusShell.tsx", "nexus/NexusHUD.tsx", "world/WorldView.tsx", "world/world.ts",
  "dashboard/DashboardView.tsx", "dashboard/dashboard.ts", "dashboard/scene.ts",
  "dashboard/hyperscan/hyperscan.ts", "dashboard/hyperscan/stage.ts", "dashboard/hyperscan/data.ts",
  "dashboard/hyperscan/cells.ts", "dashboard/hyperscan/details.ts", "dashboard/hyperscan/charts.ts",
  "dashboard/hyperscan/detailViews.ts", "dashboard/hyperscan/detailLayer.ts", "dashboard/hyperscan/pages.ts",
  "dashboard/hyperscan/fusionViews.ts", "dashboard/hyperscan/encoderViews.ts", "dashboard/hyperscan/pseudoViews.ts",
  "dashboard/system/systemDashboard.ts",
  "particles/ParticleHead.tsx", "particles/ParticleScene.ts", "particles/shaders.ts",
  "speaker/SpeakerEnroll.tsx", "tracking/tracker.ts",
];

/* The only outer files an adapter may import: the MediaPipe driver and the protocol's types. */
export const ADAPTER_MAY_USE = ["tracking/tracker", "protocol/types"];

/* Tighter rules for single modules, or for a whole folder when the name ends with "/". `only`
   lists everything they may import. `local` lists the same for relative imports, next to the
   folder itself and domain modules, but allows packages. `never` lists what they may not import. */
export const MODULES = {
  // both touch the browser as soon as they load, which would stop Node from testing the keyboard
  "nexus/keyboard": { never: ["nexus/inputs", "nexus/speech"] },
  // concrete dashboards register themselves; the registry must not know them
  "dashboard/registry": { only: ["dashboard/types", "world/cardCatalog"] },
  // reads its state through an interface
  "dashboard/system/": { local: ["dashboard/types", "nexus/ports"] },
  // takes nothing from the shell but its rules and the head pose, which the 3D stage follows
  "dashboard/hyperscan/": { local: ["dashboard/types", "nexus/pose"] },
};

const layerOf = (module) => Object.keys(LAYERS).find((layer) => LAYERS[layer].includes(module));
const keyOf = (module) =>
  Object.keys(MODULES).find((key) => key === module || (key.endsWith("/") && module?.startsWith(key)));

/** "nexus/bus" for any file under src/, or null for a file outside it. */
function moduleName(path) {
  const inside = relative(SRC, path);
  if (inside.startsWith("..") || resolve(inside) === inside) return null;
  return inside.split(sep).join("/").replace(/\.(d\.ts|[cm]?[jt]sx?)$/, "").replace(/\/index$/, "");
}

/** What is wrong with the module in `file` importing `source`, or null. */
function problem(file, source) {
  const module = moduleName(file);
  const layer = layerOf(module);
  const key = keyOf(module);
  const rule = MODULES[key] ?? {};
  const inner = layer === "domain" || layer === "application";

  // "?worker", "?url" and "?raw" turn a module into something else; "/src/…" hides which one it is
  if (/[?#]/.test(source) || source.startsWith("/")) return `${module} must import by a plain relative path, not "${source}"`;
  if (!source.startsWith(".")) {
    if (inner || rule.only) return `${module} must not import the package "${source}"`;
    if (layer === "adapter" && /^react(-dom|-router|-router-dom)?(\/|$)/.test(source)) return `${module} (adapter) must not import React`;
    return null;
  }

  const imported = moduleName(resolve(dirname(file), source));
  const name = imported ?? source;
  if (rule.only && !rule.only.includes(imported)) return `${module} may only import ${rule.only.join(" and ")}, not ${name}`;
  if (rule.never?.includes(imported)) return `${module} must not import ${name}`;
  if (rule.local && !rule.local.includes(imported) && !imported?.startsWith(key) && layerOf(imported) !== "domain") {
    return `${module} must not import ${name}`;
  }
  if (imported?.startsWith("nexus/testing/") && !module.startsWith("nexus/testing/")) {
    return `${module} must not import the test stand-ins in ${name}`;
  }
  const allowed = {
    domain: ["domain"], application: ["domain", "application"], adapter: ["domain", "application", "adapter"],
  }[layer];
  if (!allowed || allowed.includes(layerOf(imported))) return null;
  if (layer === "adapter" && ADAPTER_MAY_USE.includes(imported)) return null;
  return `${module} (${layer}) must not import ${name}`;
}

/** Calls `check` with every import in a file and its path, which is null if it is computed. */
function visitImports(check) {
  const text = (source) => {
    if (source?.type === "Literal" && typeof source.value === "string") return source.value;
    if (source?.type === "TemplateLiteral" && source.expressions.length === 0) return source.quasis[0].value.cooked;
    return null;
  };
  const visit = (node) => { if (node.source) check(node, text(node.source)); };
  return {
    ImportDeclaration: visit,
    ExportNamedDeclaration: visit,
    ExportAllDeclaration: visit,
    ImportExpression: visit,
    // type-only dependencies count too
    TSImportType: (node) => check(node, text(node.source ?? node.argument?.literal ?? node.argument)),
    TSExternalModuleReference: (node) => check(node, text(node.expression)),
    "CallExpression[callee.name='require']": (node) => check(node, text(node.arguments[0])),
  };
}

const rule = (create) => ({ meta: { type: "problem", schema: [], messages: { layer: "{{ problem }}." } }, create });
const reporter = (context) => (node, text) => context.report({ node, messageId: "layer", data: { problem: text } });

// import.meta.glob loads modules without importing them
const noImportMeta = (report) => ({
  "MetaProperty[meta.name='import']": (node) => report(node, "import.meta must not be used here"),
});

const imports = rule((context) => {
  const report = reporter(context);
  return {
    ...visitImports((node, source) => {
      const found = source === null ? "an import path must be a plain string" : problem(context.filename, source);
      if (found) report(node, found);
    }),
    ...noImportMeta(report),
  };
});

/* Domain rules are tested with plain values: no mocks, and nothing from an outer layer. */
const VITEST = ["afterAll", "afterEach", "beforeAll", "beforeEach", "describe", "expect", "it", "test"];
const FIXTURES = resolve(SRC, "../e2e/fixtures") + sep;
const domainTest = rule((context) => {
  const report = reporter(context);
  const check = (node, source) => {
    if (node.type !== "ImportDeclaration" || source === null) return report(node, "domain tests may only use plain imports");
    if (source === "vitest") {
      const plain = node.specifiers.every((s) => s.type === "ImportSpecifier" && VITEST.includes(s.imported.name));
      return plain ? undefined : report(node, "domain tests must not use mocks");
    }
    const target = resolve(dirname(context.filename), source);
    if (source.startsWith(".") && !/[?#]/.test(source)
      && (layerOf(moduleName(target)) === "domain" || (target.startsWith(FIXTURES) && target.endsWith(".json")))) return undefined;
    return report(node, `domain tests may only import vitest, domain modules and fixtures, not "${source}"`);
  };
  return { ...visitImports(check), ...noImportMeta(report) };
});

/* Timers, storage, network, DOM and Node globals, plus ways to reach them indirectly. */
export const OUTSIDE = [...new Set([
  ...Object.keys(globals.browser), ...Object.keys(globals.node), "globalThis", "eval", "Function", "Reflect",
])];

// A module in any other form (a folder, .tsx, .d.ts, .js) is also covered, until the layout test fails.
const FORMS = "{,/index}{.ts,.tsx,.d.ts,.mts,.cts,.js,.jsx,.mjs,.cjs}";
const files = (modules) => modules.map((m) => (m.endsWith("/") ? `src/${m}**/*.{ts,tsx,js,jsx}` : `src/${m}${FORMS}`));
const inner = files([...LAYERS.domain, ...LAYERS.application]);

export default [
  {
    files: [...inner, ...files(LAYERS.adapter), ...files(Object.keys(MODULES))],
    // a comment must not be able to switch these rules off
    linterOptions: { noInlineConfig: true },
    plugins: { layers: { rules: { imports, "domain-test": domainTest } } },
    rules: {
      "layers/imports": "error",
      // @types/react makes these available without an import
      "no-restricted-globals": ["error", ...["React", "JSX"].map((name) => ({ name, message: "Only React views may use React." }))],
    },
  },
  {
    files: inner,
    rules: {
      // also catches every type that comes from the browser, Node or React
      "no-undef": ["error", { typeof: true }],
      "no-restricted-globals": ["error", ...OUTSIDE.map((name) => ({
        name, message: "Domain and application modules must not use the browser, Node or timers.",
      }))],
      // (() => {}).constructor("return window")() is the Function constructor again
      "no-restricted-properties": ["error", {
        property: "constructor", message: "Domain and application modules must not reach the Function constructor.",
      }],
      "no-restricted-syntax": ["error", {
        // a class field cannot hide a global
        selector: ":not(PropertyDefinition)[declare=true]",
        message: "`declare` could hide a global from the rules above. To brand a type, use a string such as { __brand: \"timer\" }.",
      }],
    },
  },
  {
    // layout.test.mjs allows no other names for these tests
    files: LAYERS.domain.map((module) => `src/${module}{,.*}.test.ts`),
    linterOptions: { noInlineConfig: true },
    plugins: { layers: { rules: { imports, "domain-test": domainTest } } },
    rules: { "layers/domain-test": "error" },
  },
];
