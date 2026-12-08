import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeG600 } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("a Logitech G600 profile is changed and read back", async ({ page }) => {
  await fakeG600(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "Logitech G600" }),
  ).toBeVisible({ timeout: 15000 });
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await expect(rate).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => (window as any).g6.sent.length)).toBe(0);

  await rate.getByRole("radio", { name: "Polling rate 500 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 20000 },
  );
  const sent = await page.evaluate(() => (window as any).g6.sent);
  expect(sent[0][0]).toBe(0xf3);
  expect(sent[0][1]).toHaveLength(153);
  expect(sent[0][1][10]).toBe(1); // 1000 / (1 + 1)

  const sens = panel.getByRole("region", { name: "Sensitivity" });
  await sens.getByRole("radio", { name: /^Stage 3:/ }).click();
  await sens.getByLabel("Stage 3 DPI").fill("4000");
  await sens.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Stage 3 DPI applied and read back",
    { timeout: 20000 },
  );
  expect(await page.evaluate(() => (window as any).g6.profiles[0][16])).toBe(
    80,
  );
  await panel.screenshot({ path: "outputs/broke-g600-panel.png" });
});
