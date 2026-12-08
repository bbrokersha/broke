import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeA950 } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("a Dareu A950 PRO Mg is read and changed with readback", async ({
  page,
}) => {
  await fakeA950(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "Dareu A950 PRO Mg" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel).toContainText("80%");
  // Opening wrote nothing.
  expect(await page.evaluate(() => (window as any).dareu.writes.length)).toBe(
    0,
  );

  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 4000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 20000 },
  );

  const sens = panel.getByRole("region", { name: "Sensitivity" });
  await sens.getByRole("radio", { name: /^Stage 3:/ }).click();
  await sens.getByLabel("Stage 3 DPI").fill("13000");
  await sens.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Stage 3 DPI applied and read back",
    { timeout: 20000 },
  );
  // 13000 DPI lives on the high page: id 0x4403, as on the vendor software.
  expect(
    await page.evaluate(() => [...(window as any).dareu.mem.slice(20, 23)]),
  ).toEqual([3, 3, 0x44]);
  await panel.screenshot({ path: "outputs/broke-dareu-panel.png" });
});
