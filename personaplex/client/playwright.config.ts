/* Browser tests. Run them with `./nexus.sh e2e`, which first builds the current source into
   node_modules/.cache/nexus-e2e. Only static files are served: never `vite dev` or
   `vite preview`, whose proxy would forward /api to whatever .env.local points at. */
import { defineConfig } from "@playwright/test";
import { APP_HOST, APP_PORT, HARNESS_PORT, SYSTEM_HARNESS_PORT } from "./e2e/support/site";

const CACHE = "node_modules/.cache/nexus-e2e";

const serve = (port: number, folder: string) => ({
  command: `python3 -m http.server ${port} --bind 127.0.0.1 --directory ${CACHE}/${folder}`,
  url: `http://127.0.0.1:${port}/index.html`,
  reuseExistingServer: false,
  stdout: "ignore" as const,
  stderr: "ignore" as const,
});

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  outputDir: `${CACHE}/results`,
  reporter: [["list"], ["./e2e/support/strictReporter.ts"]],
  forbidOnly: true,
  retries: 0,
  failOnFlakyTests: true,
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  use: {
    baseURL: `http://${APP_HOST}`,
    browserName: "chromium",
    viewport: { width: 1280, height: 800 },
    locale: "en-US",
    permissions: ["microphone"],
    serviceWorkers: "block",
    trace: "off",
    video: "off",
    screenshot: "only-on-failure",
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        // a system proxy would resolve names itself, out of reach of the rule below
        "--no-proxy-server",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost",
      ],
    },
  },
  webServer: [serve(APP_PORT, "app"), serve(HARNESS_PORT, "harness"), serve(SYSTEM_HARNESS_PORT, "harness-system")],
});
