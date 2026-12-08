import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeM690 } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("a Redragon M690 PRO is recognised by its settings block and changed with readback", async ({
  page,
}) => {
  await fakeM690(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "Redragon M690 PRO" }),
  ).toBeVisible({ timeout: 15000 });
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await expect(rate).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => (window as any).m690.writes.length)).toBe(0);

  await rate.getByRole("radio", { name: "Polling rate 1000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 20000 },
  );
  // Settings, then buttons, each whole: [id, cmd, 0, length - 8].
  expect(await page.evaluate(() => (window as any).m690.writes)).toEqual([
    [8, 0x11, 0, 0x92],
    [8, 0x12, 0, 0x50],
  ]);

  const buttons = panel.getByRole("region", { name: "Buttons" });
  await buttons.getByRole("radio", { name: /^Wheel click \(3\):/ }).click();
  await buttons
    .getByLabel("Action for Wheel click (3)")
    .selectOption("Volume up");
  await buttons.getByRole("button", { name: "Apply button" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Wheel click (3) button applied and read back",
    { timeout: 20000 },
  );
  expect(
    await page.evaluate(() => (window as any).m690.banks[0x12].slice(16, 20)),
  ).toEqual([0x22, 0x40, 0, 0]);
  await panel.screenshot({ path: "outputs/broke-redragon-m690-panel.png" });
});
