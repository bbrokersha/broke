import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeM612 } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("a Redragon M612 is read and changed with readback inside a session", async ({
  page,
}) => {
  await fakeM612(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(panel.getByRole("heading", { name: /Redragon/ })).toBeVisible({
    timeout: 15000,
  });
  await expect(
    panel.getByRole("region", { name: "Sensitivity" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as any).redragon.writes.length),
  ).toBe(0);

  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 1000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 20000 },
  );
  // Profile 2's rate byte only; the others stay at 500 Hz.
  expect(
    await page.evaluate(() => [
      ...(window as any).redragon.mem.slice(0x32, 0x38),
    ]),
  ).toEqual([2, 0, 1, 0, 2, 0]);

  const profile = panel.getByRole("region", { name: "Onboard profile" });
  await profile
    .getByRole("radio", { name: "Onboard profile Profile 1" })
    .click();
  await profile.getByRole("button", { name: "Switch profile" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Profile applied and read back",
    { timeout: 20000 },
  );
  // Only the profile byte is written outside the F5 session.
  const r = await page.evaluate(() => (window as any).redragon);
  expect(r.mem[0x2c]).toBe(0);
  expect([...new Set(r.outside)]).toEqual([0x2c]);
  await panel.screenshot({ path: "outputs/broke-redragon-panel.png" });
});
