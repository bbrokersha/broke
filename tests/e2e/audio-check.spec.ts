import { test, expect } from "@playwright/test";
test("sound check runs bounded real Web Audio and stops on exit", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const Native = window.AudioContext;
    (window as any).audioContexts = [];
    window.AudioContext = class extends Native {
      constructor(...args: ConstructorParameters<typeof AudioContext>) {
        super(...args);
        (window as any).audioContexts.push(this);
      }
    };
  });
  await page.goto("/#headphones");
  const check = page.getByRole("region", { name: "Headphone sound check" });
  await expect(check).toBeVisible();
  expect(await page.evaluate(() => (window as any).audioContexts.length)).toBe(
    0,
  );
  await check.getByRole("button", { name: "Test left", exact: true }).click();
  await expect(check.getByRole("status")).toHaveText("Playing left");
  await expect
    .poll(() => page.evaluate(() => (window as any).audioContexts.at(-1).state))
    .toBe("running");
  await expect(check.getByRole("status")).toHaveText("Stopped", {
    timeout: 4000,
  });
  await expect
    .poll(() => page.evaluate(() => (window as any).audioContexts.at(-1).state))
    .toBe("closed");
  await check.getByRole("button", { name: "Test right", exact: true }).click();
  await expect(check.getByRole("status")).toHaveText("Playing right");
  await check.getByRole("button", { name: "Stop sound" }).click();
  await expect(check.getByRole("status")).toHaveText("Stopped");
  await check.getByRole("slider", { name: "Test volume" }).fill("35");
  await expect(check).toContainText("35%");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: "outputs/broke-audio-check-mobile.png",
    fullPage: true,
  });
  await check.getByRole("button", { name: "Test left", exact: true }).click();
  await page.getByRole("button", { name: /All devices/ }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).audioContexts.every(
          (c: AudioContext) => c.state === "closed",
        ),
      ),
    )
    .toBe(true);
});
test("the actual buffer has silence in the opposite channel", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).channelEnergies = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const buffer = this.buffer;
      if (buffer)
        (window as any).channelEnergies.push(
          [0, 1].map((i) =>
            buffer.getChannelData(i).reduce((sum, x) => sum + x * x, 0),
          ),
        );
      return start.apply(this, args);
    };
  });
  await page.goto("/#headphones");
  const check = page.getByRole("region", { name: "Headphone sound check" });
  await check.getByRole("button", { name: "Test left", exact: true }).click();
  await expect(check.getByRole("status")).toHaveText("Playing left");
  await check.getByRole("button", { name: "Stop sound" }).click();
  await check.getByRole("button", { name: "Test right", exact: true }).click();
  await expect(check.getByRole("status")).toHaveText("Playing right");
  await check.getByRole("button", { name: "Stop sound" }).click();
  const results = await page.evaluate(() => (window as any).channelEnergies);
  expect(results).toHaveLength(2);
  expect(results[0][0]).toBeGreaterThan(100);
  expect(results[0][1]).toBe(0);
  expect(results[1][1]).toBeGreaterThan(100);
  expect(results[1][0]).toBe(0);
});
