import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeG500s } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("a HID++ 1.0 G500s gets its own panel and a DPI change is read back", async ({
  page,
}) => {
  await fakeG500s(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "Logitech G500s" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(page.getByText("No HID++ 2.0 device answered")).toHaveCount(0);
  const sens = panel.getByRole("region", { name: "Sensitivity" });
  await expect(sens.getByLabel("Current DPI")).toHaveValue("800", {
    timeout: 15000,
  });
  await expect(
    panel.getByRole("region", { name: "Polling rate" }),
  ).toContainText("500");

  await sens.getByLabel("Current DPI").fill("1610");
  await sens.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "DPI applied and read back",
    { timeout: 20000 },
  );
  expect(await page.evaluate(() => (window as any).g5.raw)).toBe(32);
  await expect(sens.getByLabel("Current DPI")).toHaveValue("1600");
  await panel.screenshot({ path: "outputs/broke-g500s-panel.png" });
});
