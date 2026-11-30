/* Unit tests, in plain Node: there is no DOM to lean on. Vitest uses this file instead of
   vite.config.ts and does not merge the two, so the /api proxy in that file never applies. */
import { defineConfig } from "vitest/config";
import type { Reporter } from "vitest/reporters";

/* Vitest exits with 0 when a test was skipped or passed only on a retry. Known bugs are marked
   in the browser and Python tests only, never here. A test that sets its own `fails` flag while
   it is running cannot be seen from here. */
const everyTestMustRun: Reporter = {
  onTestRunEnd(modules) {
    const wrong = modules.flatMap((module) => [...module.children.allTests()])
      .filter((test) => test.result().state === "skipped" || test.options.fails || test.options.retry
        || (test.diagnostic()?.retryCount ?? 0) > 0);
    if (wrong.length === 0) return;
    process.exitCode = 1;
    console.error(`Skipped, unfinished, retried and expected-to-fail tests are not allowed:\n${wrong.map((t) => `  ${t.fullName}`).join("\n")}`);
  },
};

export default defineConfig({
  // a folder with no .env files, so .env.local is never loaded
  envDir: "tests",
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.mjs"],
    globals: false,
    allowOnly: false,
    passWithNoTests: false,
    reporters: ["default", everyTestMustRun],
  },
});
