/* No test may reach anything but its own test site. Every other request is recorded and aborted,
   including one to another port of this machine, where a real server or relay may be running.
   Google Fonts is the only one the page is known to make. */
import type { BrowserContext } from "@playwright/test";
import { APP_HOST } from "./site";

const isKnown = (url: URL) => url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
const isNetwork = (url: URL) => ["http:", "https:", "ws:", "wss:"].includes(url.protocol);

export type NetworkLog = { blocked: string[]; unexpected: string[] };

export async function blockExternal(context: BrowserContext, host = APP_HOST): Promise<NetworkLog> {
  const log: NetworkLog = { blocked: [], unexpected: [] };
  const record = (url: URL) => {
    log.blocked.push(url.origin);
    if (!isKnown(url)) log.unexpected.push(url.origin);
  };
  await context.route((url) => isNetwork(url) && url.host !== host, async (route) => {
    record(new URL(route.request().url()));
    await route.abort("blockedbyclient");
  });
  await context.routeWebSocket((url) => url.host !== host, async (ws) => {
    record(new URL(ws.url()));
    await ws.close();
  });
  return log;
}
