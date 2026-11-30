/* No test may reach anything but the test site. Every other request is recorded and aborted,
   including one to another port of this machine, where a real server or relay may be running.
   Google Fonts is the only one the page is known to make. */
import type { BrowserContext } from "@playwright/test";
import { isApp } from "./site";

const isKnown = (url: URL) => url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
const isNetwork = (url: URL) => ["http:", "https:", "ws:", "wss:"].includes(url.protocol);

export type NetworkLog = { blocked: string[]; unexpected: string[] };

export async function blockExternal(context: BrowserContext): Promise<NetworkLog> {
  const log: NetworkLog = { blocked: [], unexpected: [] };
  const record = (url: URL) => {
    log.blocked.push(url.origin);
    if (!isKnown(url)) log.unexpected.push(url.origin);
  };
  await context.route((url) => isNetwork(url) && !isApp(url), async (route) => {
    record(new URL(route.request().url()));
    await route.abort("blockedbyclient");
  });
  await context.routeWebSocket((url) => !isApp(url), async (ws) => {
    record(new URL(ws.url()));
    await ws.close();
  });
  return log;
}
