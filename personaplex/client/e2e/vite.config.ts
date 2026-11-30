/* Builds the pages for the browser tests with the same plugin as ../vite.config.ts, but without
   .env.local or VITE_ variables from the shell: the result depends on the source alone. */
import { defineConfig } from "vite";
import topLevelAwait from "vite-plugin-top-level-await";

export default defineConfig({
  // a folder with no .env files, and a prefix that no variable has
  envDir: "tests",
  envPrefix: "NEXUS_E2E_UNUSED_",
  define: { "import.meta.env.VITE_QUEUE_API_PATH": JSON.stringify("/api") },
  plugins: [
    topLevelAwait({
      promiseExportName: "__tla",
      promiseImportName: (i) => `__tla_${i}`,
    }),
  ],
});
