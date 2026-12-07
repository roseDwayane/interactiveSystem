/* Phase B: HYPERSCANNING plays a real trace when hyperscan_real.{json,bin} are there, and the
   synthetic one otherwise. ./nexus.sh e2e removes any real file from the build, so a test that wants
   one serves the invented fixture (tools/fake_hyperscan_trace.py: 12 windows, 32 channels). */
import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { openHome, pressStart } from "./support/app";
import { prepareBrowser, settle } from "./support/browser";
import { MockChat } from "./support/mockChat";
import { MockSpeaker } from "./support/mockSpeaker";
import { blockExternal } from "./support/network";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const REAL = { json: fixture("hyperscan_real.json"), bin: fixture("hyperscan_real.bin") };
const DETAILS = fixture("hyperscan_details.json");

type Serve = "real" | "none" | "broken";

async function open(page: Page, context: BrowserContext, serve: Serve) {
  const network = await blockExternal(context);
  const errors: string[] = [];
  const asked: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { const name = new URL(request.url()).pathname; if (name.startsWith("/data/hyperscan")) asked.push(name); });
  if (serve !== "none") {
    await page.route("**/data/hyperscan_real.json", (route) => route.fulfill({ status: 200, body: REAL.json, contentType: "application/json" }));
    await page.route("**/data/hyperscan_real.bin", (route) => route.fulfill({
      status: 200, body: serve === "broken" ? REAL.bin.subarray(0, 4096) : REAL.bin, contentType: "application/octet-stream",
    }));
  }
  await page.route("**/data/hyperscan_details.json", (route) => route.fulfill({ status: 200, body: DETAILS, contentType: "application/json" }));
  await MockChat.install(page);
  const speaker = await MockSpeaker.install(page, { profiles: ["Sam"] });
  await prepareBrowser(page);
  await openHome(page);
  await speaker.delivered();
  await pressStart(page);
  await page.keyboard.press("g");
  const box = page.locator("#ncmd-input");
  await box.fill("open hyperscanning");
  await box.press("Enter");
  await box.press("Escape");
  await expect(page.locator("body")).toHaveAttribute("data-mode", "assistant");
  await expect(page.locator('#dash [data-el="loading"]')).toHaveClass("loading off");
  await settle(page);
  return { network, errors, asked };
}

const text = (page: Page, selector: string) => page.locator(`#dash ${selector}`);

test("a real trace is played with its dyad, its 32 channels and the model's input images", async ({ page, context }) => {
  const { errors, network } = await open(page, context, "real");
  await expect(text(page, '[data-el="source"]')).toHaveText("REAL · PAIR 99 · N 12");
  await expect(text(page, '[data-h="run"]')).toHaveText("PAIR 99");
  await expect(text(page, '[data-el="of"]')).toHaveText("/ 12");
  await expect(text(page, '[data-el="bustCh"]')).toHaveText("bust · 32 ch · 10-20");
  await expect(text(page, ".ibs > div")).toHaveCount(32);
  await expect(text(page, ".ibs > div").first()).toHaveText("FP1");
  await expect(text(page, '[data-el="tracksLbl"]')).toHaveText("INTER-BRAIN r · STRONGEST 8 OF 32");
  await expect(text(page, ".tracks li")).toHaveCount(8);
  // the input images replace the heat maps, at their own size
  await expect(page.locator("#dash .hs")).toHaveClass(/gaze-image/);
  await expect(text(page, '[data-el="tagA"]')).toHaveText("PLAYER A · INPUT");
  await expect(text(page, '[data-el="gazeSub"]')).toHaveText("the model's two input images · early-fusion ViT");
  expect(await text(page, '[data-el="hmA"]').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([16, 9]);
  await expect(page.locator("#dash .ticker")).toContainText("PAIR 99 · 3 VALIDATION TRIALS · ACCURACIES ON THESE 12 WINDOWS");
  // the card's own run name does not come back when the header is set again
  const box = page.locator("#ncmd-input");
  await box.fill("open hyperscanning"); await box.press("Enter"); await box.press("Escape");
  await settle(page);
  await expect(text(page, '[data-h="run"]')).toHaveText("PAIR 99");
  expect(errors).toEqual([]);
  expect(network.unexpected).toEqual([]);
});

test("the input image is the one of the window's trial", async ({ page, context }) => {
  await open(page, context, "real");
  await page.keyboard.press("p");
  await settle(page);
  const shown = Number(await text(page, '[data-el="win"]').textContent()) - 1;
  const trial = Math.floor(shown / 4);
  // trial t: player A is red 60 + 60·t, player B blue 60 + 60·t
  const pixel = (el: string) => text(page, `[data-el="${el}"]`).evaluate((c: HTMLCanvasElement) => [...c.getContext("2d")!.getImageData(0, 0, 1, 1).data]);
  expect(await pixel("hmA")).toEqual([60 + 60 * trial, 0, 0, 255]);
  expect(await pixel("hmB")).toEqual([0, 0, 60 + 60 * trial, 255]);
});

test("the detail pages say that the replay is the real dyad", async ({ page, context }) => {
  const { errors } = await open(page, context, "real");
  await page.keyboard.press("p");
  await settle(page);
  const w = Number(await text(page, '[data-el="win"]').textContent()) - 1;
  await text(page, '[data-cell="view"]').click();
  await expect(text(page, '[data-el="detail"]')).toBeVisible();
  await expect(text(page, '.d-src[data-kind="real"] b').first()).toHaveText(`REAL · REPLAYED TRACE · PAIR 99 · WINDOW ${w + 1} OF 12 · SAMPLE-LEVEL SPLIT`);
  await expect(text(page, '.d-src[data-kind="synth"]')).toHaveCount(0);
  await expect(text(page, ".d-block").first()).toContainText(`${100 + w}`);
  await expect(text(page, ".d-block").first()).toContainText("VALIDATION SAMPLE");
  await expect(page.locator("#dash .d-block", { hasText: "INTER-BRAIN r" }).locator(".d-bars > span")).toHaveCount(32);
  await page.keyboard.press("Escape");
  await text(page, '[data-cell="timeline"]').click();
  await expect(text(page, ".d-timeline rect.hit")).toHaveCount(12);
  await expect(text(page, ".d-src b").first()).toHaveText("REAL · REPLAYED TRACE · PAIR 99 · 12 WINDOWS · SAMPLE-LEVEL SPLIT");
  expect(errors).toEqual([]);
});

for (const [name, serve] of [["absent", "none"], ["cut short", "broken"]] as const) {
  test(`without a whole real trace (${name}) the synthetic one is played, as before`, async ({ page, context }) => {
    const { errors, asked } = await open(page, context, serve);
    expect(asked).toEqual(expect.arrayContaining(["/data/hyperscan_real.json", "/data/hyperscan.json", "/data/hyperscan.bin"]));
    await expect(text(page, '[data-el="source"]')).toHaveText("SYNTH");
    await expect(text(page, '[data-h="run"]')).toHaveText("SYNTH-01");
    await expect(text(page, '[data-el="of"]')).toHaveText("/ 240");
    await expect(text(page, '[data-el="bustCh"]')).toHaveText("bust · 8 ch · 10-20");
    await expect(text(page, ".ibs > div")).toHaveCount(8);
    await expect(text(page, '[data-el="tracksLbl"]')).toHaveText("INTER-BRAIN r");
    await expect(page.locator("#dash .hs")).not.toHaveClass(/gaze-image/);
    expect(errors).toEqual([]);
  });
}
