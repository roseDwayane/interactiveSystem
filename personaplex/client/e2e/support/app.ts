/* Drives the real page the way a user would, and reads its state without changing it. */
import { expect, type Page } from "@playwright/test";
import type { NexusState } from "../../src/nexus/types";

export function nexusState(page: Page): Promise<NexusState> {
  return page.evaluate(() => (window as unknown as { __nexus: { get(): NexusState } }).__nexus.get());
}

export async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "START", exact: true })).toBeVisible();
}

/** Read a preset prompt from the home page instead of importing it, then restore the gate. */
export async function presetPrompts(page: Page) {
  const box = page.locator("#text-prompt");
  await page.getByRole("button", { name: "NEXUS guest" }).click();
  const guest = await box.inputValue();
  await page.getByRole("button", { name: "NEXUS gate (default)" }).click();
  const gate = await box.inputValue();
  return { gate, guest };
}

export async function pressStart(page: Page) {
  await page.getByRole("button", { name: "START", exact: true }).click();
  await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();
}
