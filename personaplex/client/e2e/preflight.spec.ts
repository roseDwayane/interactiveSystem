/* Can this environment run the real page at all? If any step fails, no reproduction test
   says anything about the product. */
import { expect, test } from "@playwright/test";
import { nexusState, openHome, pressStart } from "./support/app";
import { prepareBrowser, socketCounts } from "./support/browser";
import { MockChat } from "./support/mockChat";
import { MockSpeaker } from "./support/mockSpeaker";
import { blockExternal } from "./support/network";

test("START works with fake audio, WebGL and mocked sockets", async ({ page, context }) => {
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(String(e)));

  const network = await blockExternal(context);
  const chat = await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await prepareBrowser(page);
  await openHome(page);

  await test.step("the three WebGL views exist", async () => {
    await expect(page.getByText("這個瀏覽器無法啟用 WebGL")).toHaveCount(0);
    // three.js marks a canvas once its renderer exists. Asking for a context here would create
    // one. The cards join the page only when World is drawn.
    for (const canvas of ["#stage", "#world canvas", "#dash canvas.dgl"]) {
      await expect(page.locator(`${canvas}[data-engine]`)).toHaveCount(1);
    }
    await expect(page.locator("#world .wchips")).toContainText("FOCUSED");
    expect(problems.filter((p) => /webgl/i.test(p))).toEqual([]);
  });

  await test.step("speaker messages are counted on delivery", async () => {
    await speaker.delivered();
    const [first] = await socketCounts(page, "/api/speaker");
    expect(first).toMatchObject({ opened: 1, received: 1, closed: 0 });
    await speaker.send("unrecognised");
    expect((await socketCounts(page, "/api/speaker"))[0].received).toBe(2);
    expect((await nexusState(page)).identity.status).toBe("unknown");
  });

  await test.step("START connects and sends fake microphone audio", async () => {
    await pressStart(page);
    expect(chat.connections).toHaveLength(1);
    await expect.poll(() => chat.connections[0].audioFrames).toBeGreaterThan(0);
    expect(chat.connections[0].otherFrames).toBe(0);
  });

  await test.step("the connection outlives the 10 s silence limit", async () => {
    await page.waitForTimeout(11_000);
    expect(chat.connections).toHaveLength(1);
    expect(chat.connections[0].open).toBe(true);
    await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();
  });

  await test.step("the three modes and back", async () => {
    await page.keyboard.press("g");
    await expect.poll(async () => (await nexusState(page)).identity.status).toBe("guest");
    // becoming a guest reconnects, and the page must see its old connection close
    await expect.poll(() => chat.connections.map((c) => c.open)).toEqual([false, true]);
    await expect.poll(async () => (await socketCounts(page, "/api/chat")).map((c) => c.closed)).toEqual([1, 0]);
    await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();
    await page.keyboard.press("2");
    await expect(page.locator("body")).toHaveAttribute("data-mode", "world");
    await expect(page.locator("#world .card:not(.wghost)")).toHaveCount(9);
    await page.keyboard.press("Enter");
    await expect(page.locator("body")).toHaveAttribute("data-mode", "assistant");
    await page.keyboard.press("Escape");
    await expect(page.locator("body")).toHaveAttribute("data-mode", "world");
    await page.keyboard.press("Escape");
    await expect(page.locator("body")).toHaveAttribute("data-mode", "embodied");
  });

  expect(network.unexpected).toEqual([]);
});
