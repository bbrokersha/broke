import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeMchoseV2 } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("an MCHOSE A7 V2 Ultra+ stage and polling rate are changed and read back", async ({
  page,
}) => {
  await fakeMchoseV2(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "MCHOSE A7 V2 Ultra+" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText("Firmware 5.46.2.4.")).toBeVisible({
    timeout: 15000,
  });
  await expect(panel.getByRole("region", { name: "Battery" })).toContainText(
    "64",
  );
  expect(await page.evaluate(() => (window as any).a7.writes.length)).toBe(0);

  const sens = panel.getByRole("region", { name: "Sensitivity" });
  await sens.getByRole("radio", { name: /^Stage 2:/ }).click();
  await sens.getByLabel("Stage 2 DPI").fill("1850");
  await sens.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Stage 2 DPI applied and read back",
    { timeout: 20000 },
  );
  const config = await page.evaluate(() => (window as any).a7.config);
  expect(config[6] | (config[7] << 8)).toBe(1850);
  expect(config.slice(20)).toEqual(
    Array.from({ length: 43 }, (_, i) => (i * 7 + 3) & 0xff),
  );

  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: /1000 Hz/ }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 20000 },
  );
  expect(await page.evaluate(() => (window as any).a7.config[1])).toBe(0x20);
  await panel.screenshot({ path: "outputs/broke-mchose-v2-panel.png" });
});
