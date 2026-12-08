import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeXsSpeed } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("an Amkette XS Flow 2 Speed is changed and confirmed by its status", async ({
  page,
}) => {
  await fakeXsSpeed(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "Amkette XS Flow 2 Speed" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel).toContainText("100% full");
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await expect(rate).toBeVisible();
  expect(await page.evaluate(() => (window as any).xs.frames.length)).toBe(0);

  await rate.getByRole("radio", { name: "Polling rate 500 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 20000 },
  );
  expect(await page.evaluate(() => (window as any).xs.status[2])).toBe(0x02);

  const light = panel.getByRole("region", { name: "Lighting" });
  await light.getByRole("radio", { name: "Lighting: Breathe" }).click();
  await light.getByRole("radio", { name: "Speed 2" }).click();
  await light.getByRole("button", { name: "Apply lighting" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Lighting applied and read back",
    { timeout: 20000 },
  );
  // [cmd 6, seq, 1, sum, 0xff, Breathe, speed, 0]
  const last = await page.evaluate(() => (window as any).xs.frames.at(-1));
  expect([last[0], last[4], last[5], last[6], last[7]]).toEqual([
    6, 0xff, 2, 2, 0,
  ]);
  expect(await page.evaluate(() => (window as any).xs.status[5])).toBe(2);
  await panel.screenshot({ path: "outputs/broke-amkette-panel.png" });
});
