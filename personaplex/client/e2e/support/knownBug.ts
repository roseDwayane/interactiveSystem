/* Shared by the reproduction tests: the known-bug marker, and reads that fail the test when the
   setup is wrong, separately from the one target assertion each test ends with. */
import { expect, test, type Page } from "@playwright/test";
import type { Identity } from "../../src/nexus/types";
import { nexusState } from "./app";
import { settle, socketCounts } from "./browser";
import type { MockChat } from "./mockChat";

/** Put this right before the target assertion of a reproduced bug. The result must still be
    exactly the recorded wrong one, so a different failure cannot pass as this bug. */
export function knownBug<T>(id: string, observed: T, wrong: T) {
  expect<unknown>(observed, `${id}: not the recorded wrong result`).toEqual(wrong);
  // strictReporter.ts accepts an expected failure only with this proof that the result was compared
  test.info().annotations.push({ type: "known-bug", description: id });
  test.fail(true, id);
}

/** Read the identity once, after messages were delivered, and check that the page shows the same.
    Only the page gets time to catch up: the state is never read again. */
export async function shownIdentity(page: Page): Promise<Identity> {
  const { identity } = await nexusState(page);
  const chip = page.locator("#ntop .chip").filter({ hasText: /^ID · / });
  await expect(chip, "the ID chip must agree with the state").toHaveText(chipText(identity));
  await expect(chip).toBeVisible();
  return identity;
}

function chipText({ status, name, score }: Identity) {
  if (status === "verified") return `ID · ${name?.toUpperCase()} ✓ ${score.toFixed(2)}`;
  return status === "guest" ? "ID · GUEST" : "ID · UNVERIFIED";
}

/** One /api/speaker socket that never reconnected received exactly this many messages. A
    reconnect would replay the stale result and still satisfy the delivery count. */
export async function expectSpeakerMessages(page: Page, received: number) {
  expect(await socketCounts(page, "/api/speaker"))
    .toEqual([{ path: "/api/speaker", opened: 1, received, closed: 0 }]);
}

/** How many reconnects the page asked for, even if none has happened. */
export async function reconnectRequests(page: Page) {
  const { log } = await nexusState(page);
  expect(log.length, "the log keeps 10 entries, so a full one may have lost some").toBeLessThan(10);
  return log.filter((entry) => entry.v === "RECONNECTING WITH NEW PERSONA").length;
}

/** The page creates a socket before the mock sees it. Wait until the mock has seen them all and
    only the newest is open, so the number of connections can be read once. The real server
    answers one conversation at a time: an older one left open would keep the new one waiting. */
export async function chatSettled(page: Page, chat: MockChat) {
  await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();
  await settle(page);
  await expect.poll(async () => (await socketCounts(page, "/api/chat")).length - chat.connections.length,
    { message: "every /api/chat socket must reach the mock" }).toBe(0);
  await expect.poll(() => chat.connections.map((c) => c.open),
    { message: "only the newest connection may be open" })
    .toEqual(chat.connections.map((_, i) => i === chat.connections.length - 1));
}

/** Name the prompt of the newest connection without copying any product text. Give the enrolled
    names to tell an operator prompt, which addresses exactly one of them, from any other. */
export function lastPrompt(chat: MockChat, presets: { gate: string; guest: string }, names: string[] = []): string {
  const prompt = chat.prompts[chat.prompts.length - 1];
  if (prompt === presets.gate) return "gate";
  if (prompt === presets.guest) return "guest";
  const named = names.filter((name) => prompt.includes(name));
  return named.length === 1 ? `names ${named[0]}` : "other";
}
