/* The SYSTEM card's own dashboard (Story 9, UC-9). S1 runs on the real page; S2 needs a status that
   cannot be read, so it runs on the SYSTEM recording page, which has the real shell and dashboard. */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { nexusState, openHome } from "./support/app";
import { prepareBrowser, settle } from "./support/browser";
import { MockChat } from "./support/mockChat";
import { MockSpeaker } from "./support/mockSpeaker";
import { blockExternal } from "./support/network";
import { SYSTEM_HARNESS_HOST } from "./support/site";
import type { SystemPage } from "./harness/types";

const value = (page: Page, key: string) => page.locator(`#dash [data-value="${key}"]`);
const selected = (page: Page) => page.locator("#dash [data-item][aria-current]");

async function typeCommand(page: Page, text: string) {
  const box = page.locator("#ncmd-input");
  await box.fill(text);
  await box.press("Enter");
  await box.press("Escape");
  await settle(page);
}

test("S1: SYSTEM shows NEXUS's own state, and pause, resume, next and prev each show their result", async ({ page, context }) => {
  const network = await blockExternal(context);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await prepareBrowser(page);
  await openHome(page);
  await speaker.delivered();
  await page.keyboard.press("g");
  await typeCommand(page, "open system");
  await expect(page.locator("body")).toHaveAttribute("data-mode", "assistant");

  const dash = page.locator("#dash");
  await expect(dash).toHaveClass(/active/);
  await expect(dash.locator('[data-h="title"]')).toHaveText("SYSTEM");
  await expect(dash.locator('[data-el="source"]')).toHaveText("資料來源：NEXUS 本機狀態");
  await expect(value(page, "mode")).toHaveText("ASSISTANT");
  await expect(value(page, "camera")).toHaveText("OFF");
  await expect(value(page, "speech")).toHaveText("OFF");
  await expect(value(page, "connection")).toHaveText("DISCONNECTED");
  await expect(dash.locator('[data-el="error"]')).toBeHidden();
  expect(await dash.textContent()).not.toContain("TPI1Δ");
  await expect(selected(page)).toHaveAttribute("data-item", "mode");

  // paused, it stops reading: speech recognition starts, and the value stays as it was
  await typeCommand(page, "暫停");
  await expect(dash.locator('[data-el="rot"]')).toHaveText("PAUSED");
  await expect(dash.locator('[data-el="updates"]')).toHaveText("已暫停更新");
  await page.keyboard.press("m");
  await expect.poll(async () => (await nexusState(page)).inputs.speech).toBe("on");
  await page.waitForTimeout(1500);
  await expect(value(page, "speech")).toHaveText("OFF");

  // resumed, it reads at once
  await typeCommand(page, "繼續");
  await expect(dash.locator('[data-el="rot"]')).toHaveText("ROTATING");
  await expect(dash.locator('[data-el="updates"]')).toHaveText("每秒更新");
  await expect(value(page, "speech")).toHaveText("ON", { timeout: 500 });

  await typeCommand(page, "下一步");
  await expect(selected(page)).toHaveAttribute("data-item", "camera");
  await typeCommand(page, "上一步");
  await expect(selected(page)).toHaveAttribute("data-item", "mode");
  await typeCommand(page, "上一步");
  await expect(selected(page)).toHaveAttribute("data-item", "connection");

  // leaving stops it; another kind of card replaces it
  await page.keyboard.press("Escape");
  await expect(page.locator("body")).toHaveAttribute("data-mode", "world");
  await expect(dash).not.toHaveClass(/active/);
  await typeCommand(page, "open projects");
  await expect(page.locator("body")).toHaveAttribute("data-mode", "assistant");
  await expect(dash.locator(".sys")).toHaveCount(0);
  await expect(dash.locator('[data-h="title"]')).toHaveText("PROJECTS");
  expect(network.unexpected).toEqual([]);
  expect(errors).toEqual([]);
});

/** The SYSTEM recording page, in a context of its own. */
async function onSystemPage(browser: Browser, run: (page: Page, system: <K extends keyof SystemPage>(call: K, ...args: Parameters<SystemPage[K]>) => Promise<ReturnType<SystemPage[K]>>) => Promise<void>) {
  const context = await browser.newContext();
  try {
    const network = await blockExternal(context, SYSTEM_HARNESS_HOST);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // the speaker service stays silent
    await page.routeWebSocket((url) => url.host === SYSTEM_HARNESS_HOST && url.pathname === "/api/speaker", () => {});
    await page.goto(`http://${SYSTEM_HARNESS_HOST}/index.html`);
    await expect.poll(() => page.evaluate(() => "__system" in window)).toBe(true);
    const system = ((call: keyof SystemPage, ...args: unknown[]) => page.evaluate(([name, given]) => {
      const page = (window as unknown as { __system: Record<string, (...a: unknown[]) => unknown> }).__system;
      return page[name as string](...(given as unknown[]));
    }, [call, args] as const)) as Parameters<typeof run>[1];
    await run(page, system);
    await settle(page);
    expect(errors).toEqual([]);
    expect(network.blocked).toEqual([]);
  } finally {
    await context.close();
  }
}

test("S2: when the status cannot be read, SYSTEM says so, and Esc still goes back to World", async ({ browser }) => {
  await onSystemPage(browser, async (page, system) => {
    await system("enterWorldAsGuest");
    await settle(page);
    await system("openSystem");
    await expect.poll(() => system("mode")).toBe("assistant");
    const dash = page.locator("#dash");
    await expect(dash.locator('[data-h="title"]')).toHaveText("SYSTEM");
    await expect(dash.locator('[data-el="error"]')).toBeVisible();
    await expect(dash.locator('[data-el="error"]')).toHaveText("資料無法使用");
    for (const key of ["mode", "camera", "speech", "connection"]) await expect(value(page, key)).toHaveText("—");

    await page.keyboard.press("Escape");
    await expect.poll(() => system("mode")).toBe("world");
  });
});

test("S2: values that were shown disappear when a later read fails", async ({ browser }) => {
  await onSystemPage(browser, async (page, system) => {
    await system("setReadable", true);
    await system("enterWorldAsGuest");
    await settle(page);
    await system("openSystem");
    await expect(value(page, "connection")).toHaveText("CONNECTED");
    await expect(value(page, "speech")).toHaveText("UNSUPPORTED");
    await system("setReadable", false);
    await expect(page.locator('#dash [data-el="error"]')).toBeVisible();
    for (const key of ["mode", "camera", "speech", "connection"]) await expect(value(page, key)).toHaveText("—");
    await system("setReadable", true);
    await expect(page.locator('#dash [data-el="error"]')).toBeHidden();
    await expect(value(page, "connection")).toHaveText("CONNECTED");

    // a result that is not a status, without an error, is unavailable too (UC-9 EF-1)
    await system("setReadable", "wrong");
    await expect(page.locator('#dash [data-el="error"]')).toBeVisible();
    for (const key of ["mode", "camera", "speech", "connection"]) await expect(value(page, key)).toHaveText("—");
  });
});

/* UC-9: back in World, the dashboard stops updating; another kind of card replaces it for good. */
test("SYSTEM reads every second only while it is shown", async ({ browser }) => {
  await onSystemPage(browser, async (page, system) => {
    await system("setReadable", true);
    await system("enterWorldAsGuest");
    await settle(page);
    expect(await system("reads")).toBe(0);
    // it reads at once when shown, then once a second
    await system("openSystem");
    await expect.poll(() => system("reads"), { timeout: 400 }).toBe(1);
    await expect(value(page, "connection")).toHaveText("CONNECTED");
    await page.waitForTimeout(3200);
    expect(await system("reads")).toBeGreaterThanOrEqual(3);
    expect(await system("reads")).toBeLessThanOrEqual(5);

    const stopped = async () => {
      const now = await system("reads");
      await page.waitForTimeout(2500);
      expect(await system("reads")).toBe(now);
    };
    await page.keyboard.press("Escape");
    await expect.poll(() => system("mode")).toBe("world");
    await stopped();

    // shown again, it reads at once, and a card of another kind stops it for good
    const before = await system("reads");
    await system("openSystem");
    await expect.poll(() => system("reads"), { timeout: 400 }).toBe(before + 1);
    await system("openOther");
    await expect(page.locator('#dash [data-h="title"]')).toHaveText("PROJECTS");
    await stopped();
  });
});
