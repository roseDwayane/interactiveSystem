/* Runs only the drills in this folder, with the same pages and servers as the browser tests. The
   servers start in the client folder, as they do for the main configuration. */
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import base from "../../playwright.config";

const client = fileURLToPath(new URL("../..", import.meta.url));
const servers = Array.isArray(base.webServer) ? base.webServer : base.webServer ? [base.webServer] : [];

export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: /\.drill\.ts$/,
  webServer: servers.map((server) => ({ ...server, cwd: client })),
  outputDir: `${client}node_modules/.cache/nexus-e2e/drill-results`,
  reporter: [["list"]],
});
