/* Creates the fixtures, once. This is not part of `./nexus.sh e2e`. Run it in personaplex/client:
     ./node_modules/.bin/playwright test -c e2e/record
   It uses the browser settings of the normal tests, but builds the recording page itself, so an
   older build cannot be recorded. Paths are absolute, because this file is in another folder. */
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import normal from "../../playwright.config";
import { HARNESS_HOST, HARNESS_PORT } from "../support/site";

const CLIENT = fileURLToPath(new URL("../..", import.meta.url));
const CACHE = `${CLIENT}node_modules/.cache/nexus-e2e`;
const PAGE = `${CACHE}/record`;

export default defineConfig({
  ...normal,
  testDir: fileURLToPath(new URL(".", import.meta.url)),
  testMatch: "recorder.ts",
  outputDir: `${CACHE}/record-results`,
  reporter: "list",
  webServer: {
    command: `NODE_ENV=production ./node_modules/.bin/vite build --config e2e/harness/vite.config.ts --outDir "${PAGE}" --emptyOutDir --logLevel warn`
      + ` && exec python3 -m http.server ${HARNESS_PORT} --bind 127.0.0.1 --directory "${PAGE}"`,
    cwd: CLIENT,
    url: `http://${HARNESS_HOST}/index.html`,
    reuseExistingServer: false,
    stdout: "ignore",
    stderr: "ignore",
  },
});
