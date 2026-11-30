/* Lint for the NEXUS code and its tests. Upstream-derived code (pages, protocol, decoder,
   audio-processor.ts) is deliberately left out. Run through `./nexus.sh check`. */
import tseslint from "typescript-eslint";
import layers from "./eslint-layers.js";

const NEXUS = ["nexus", "world", "dashboard", "tracking", "speaker", "particles"].map((d) => `src/${d}/**/*.{ts,tsx}`);
const TESTS = ["e2e/**/*.{ts,tsx}", "tests/**/*.mjs", "src/**/*.test.ts"];
const TOOLS = ["playwright.config.ts", "vitest.config.ts", "eslint.config.js", "eslint-layers.js"];

/* Quick feedback while writing. The test reporters check what really happened in a run. */
const UNFINISHED = {
  selector: "MemberExpression[property.name=/^(skip|skipIf|runIf|todo|only|fixme)$/]",
  message: "Skipped, focused or unfinished tests are not allowed.",
};
const EXPECTED_FAILURE = {
  selector: "MemberExpression[property.name=/^(fail|fails)$/]:not([object.name='expect'])",
  message: "Mark a known bug with knownBug(), which also checks the recorded wrong result.",
};

export default tseslint.config(
  { files: [...NEXUS, ...TESTS, ...TOOLS], extends: [tseslint.configs.recommended] },
  ...layers,
  {
    files: TESTS,
    linterOptions: { noInlineConfig: true },
    rules: { "no-restricted-syntax": ["error", UNFINISHED, EXPECTED_FAILURE] },
  },
  {
    files: ["e2e/support/knownBug.ts"],
    rules: { "no-restricted-syntax": ["error", UNFINISHED] },
  },
);
