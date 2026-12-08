import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeMchoseA5 } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("an MCHOSE A5 Pro Max stage and sleep time are changed and read back", async ({
  page,
}) => {
  await fakeMchoseA5(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "MCHOSE A5 Pro Max" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText("Firmware 01.02.03.00.")).toBeVisible({
    timeout: 15000,
  });
  await expect(
    panel.getByText("MCHOSE · 1K receiver · profile 1"),
  ).toBeVisible();
  await expect(panel.getByRole("region", { name: "Battery" })).toContainText(
    "71",
  );
  expect(await page.evaluate(() => (window as any).a5.writes.length)).toBe(0);

  const sens = panel.getByRole("region", { name: "Sensitivity" });
  await sens.getByRole("radio", { name: /^Stage 3:/ }).click();
  await sens.getByLabel("Stage 3 DPI").fill("2050");
  await sens.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Stage 3 DPI applied and read back",
    { timeout: 20000 },
  );
  const a5 = await page.evaluate(() => (window as any).a5);
  expect(a5.table).toEqual([400, 800, 2050, 3200]);
  expect(a5.active).toBe(2);

  const sleep = panel.getByRole("region", { name: "Sleep" });
  await sleep.getByRole("radio", { name: /15 min/ }).click();
  await sleep.getByRole("button", { name: "Apply sleep time" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Sleep time applied and read back",
    { timeout: 20000 },
  );
  expect(await page.evaluate(() => (window as any).a5.sleep)).toBe(900);
  await panel.screenshot({ path: "outputs/broke-mchose-a5-panel.png" });
});
