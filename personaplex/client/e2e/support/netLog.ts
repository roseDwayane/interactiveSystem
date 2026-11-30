/* Reads the NetLog Chromium writes with --log-net-log and lists what its sockets did. It covers
   Chromium's own network stack only: the name lookups it starts, but not what the operating
   system then does, and not mocked WebSockets, which never reach a socket. */
import { readFileSync } from "node:fs";

type NetEvent = { type: number; phase: number; source: { id: number }; params?: Record<string, unknown> };

export type SocketActivity = {
  tcpAttempts: string[];   // every address a TCP connection was attempted to
  tcpConnected: string[];  // the ones that connected
  udpSends: string[];      // one entry per datagram, including sends that failed
  lookups: number;         // name lookups that were not answered by the resolver rule
};

const UNKNOWN = "unknown address";

/** Everything except traffic to exactly these addresses. Another port of this machine is not
    allowed either: a proxy or the relay could be listening there and pass the traffic on. */
export function outside(activity: SocketActivity, allowed: string[]) {
  return {
    tcpAttempts: activity.tcpAttempts.filter((a) => !allowed.includes(a)),
    udpSends: activity.udpSends.filter((a) => !allowed.includes(a)),
    lookups: activity.lookups,
  };
}

/** Throws unless the text is a complete log that has every event used below. */
export function parseNetLog(text: string): SocketActivity {
  const log = JSON.parse(text) as {
    constants?: { logEventTypes?: Record<string, number>; logEventPhase?: Record<string, number> };
    events?: NetEvent[];
  };
  const id = (table: "logEventTypes" | "logEventPhase", name: string) => {
    const value = log.constants?.[table]?.[name];
    if (typeof value !== "number") throw new Error(`NetLog has no ${table}.${name}`);
    return value;
  };
  const begin = id("logEventPhase", "PHASE_BEGIN");
  const end = id("logEventPhase", "PHASE_END");
  const tcpConnect = id("logEventTypes", "TCP_CONNECT");
  const tcpAttempt = id("logEventTypes", "TCP_CONNECT_ATTEMPT");
  const udpConnect = id("logEventTypes", "UDP_CONNECT");
  const udpSent = id("logEventTypes", "UDP_BYTES_SENT");
  const udpSendError = id("logEventTypes", "UDP_SEND_ERROR");
  const lookups = [id("logEventTypes", "HOST_RESOLVER_SYSTEM_TASK"), id("logEventTypes", "HOST_RESOLVER_DNS_TASK")];
  if (!Array.isArray(log.events) || log.events.length === 0) throw new Error("NetLog has no events");

  const activity: SocketActivity = { tcpAttempts: [], tcpConnected: [], udpSends: [], lookups: 0 };
  const udpPeers = new Map<number, string>();
  for (const { type, phase, source, params } of log.events) {
    if (typeof type !== "number" || typeof phase !== "number" || typeof source?.id !== "number") {
      throw new Error("NetLog has a malformed event");
    }
    const address = typeof params?.address === "string" ? params.address : undefined;
    if (type === tcpAttempt && phase === begin) {
      activity.tcpAttempts.push(address ?? UNKNOWN);
    } else if (type === tcpConnect && phase === end) {
      if (typeof params?.remote_address === "string") activity.tcpConnected.push(params.remote_address);
    } else if (type === udpConnect && phase === begin) {
      // this only picks a route; nothing is sent
      udpPeers.set(source.id, address ?? UNKNOWN);
    } else if (type === udpSent || type === udpSendError) {
      // a connected socket logs only the byte count, so its destination is where it connected
      activity.udpSends.push(address ?? udpPeers.get(source.id) ?? UNKNOWN);
    } else if (lookups.includes(type) && phase !== end) {
      activity.lookups++;
    }
  }
  return activity;
}

export const readNetLog = (path: string) => parseNetLog(readFileSync(path, "utf8"));
