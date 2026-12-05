/* Builds the SYSTEM recording page. Unlike the main recording page, only the home page and World
   are replaced: the shell, DashboardView and the SYSTEM dashboard are the real ones. */
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));
const STANDINS = new Map([
  [path("../../../src/pages/Queue/Queue.tsx"), path("../Queue.tsx")],
  [path("../../../src/world/WorldView.tsx"), path("../WorldView.tsx")],
]);

function standins(): Plugin {
  const used = new Set<string>();
  return {
    name: "nexus-standins",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer) return null;
      const found = await this.resolve(source, importer, { ...options, skipSelf: true });
      const standin = found && STANDINS.get(found.id);
      if (!standin) return null;
      used.add(standin);
      return standin;
    },
    buildEnd(error) {
      if (!error && used.size !== STANDINS.size) this.error(`only ${used.size} of ${STANDINS.size} views were replaced`);
    },
  };
}

export default defineConfig({
  root: path("."),
  publicDir: false,
  envDir: path("../../../tests"),
  envPrefix: "NEXUS_E2E_UNUSED_",
  plugins: [standins()],
});
