import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeM65, fakeNightsword } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("a Corsair NIGHTSWORD's live settings are changed and read back", async ({
  page,
}) => {
  await fakeNightsword(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "Corsair NIGHTSWORD RGB" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText("live settings · firmware 3.41")).toBeVisible({
    timeout: 15000,
  });
  const sens = panel.getByRole("region", { name: "Sensitivity" });
  await expect(sens.getByLabel("Stage 1 DPI")).toHaveValue("800");

  await sens.getByRole("radio", { name: /^Stage 2:/ }).click();
  await sens.getByLabel("Stage 2 DPI").fill("1600");
  await sens.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Stage 2 DPI applied and read back",
    { timeout: 20000 },
  );
  const sets = await page.evaluate(() => (window as any).ns.sets);
  expect(sets[0]).toEqual([
    0x07, 0x13, 0xd2, 0, 0, 0x40, 0x06, 0x40, 0x06, 0, 191, 255,
  ]);

  await sens.getByRole("radio", { name: /^Stage 1:/ }).click();
  await sens.getByRole("button", { name: "Switch to this stage" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Current stage applied and read back",
    { timeout: 20000 },
  );
  expect(await page.evaluate(() => (window as any).ns.stage)).toBe(1);

  const lift = panel.getByRole("region", { name: "Lift height" });
  await lift.getByRole("radio", { name: /Lift 3/ }).click();
  await lift.getByRole("button", { name: "Apply lift height" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Lift height applied and read back",
    { timeout: 20000 },
  );
  expect(await page.evaluate(() => (window as any).ns.lift)).toBe(3);
  await panel.screenshot({ path: "outputs/broke-nightsword-panel.png" });
});

test("a Corsair M65 RGB stage is changed and read back", async ({ page }) => {
  await fakeM65(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "Corsair M65 RGB" }),
  ).toBeVisible({ timeout: 15000 });
  const sens = panel.getByRole("region", { name: "Sensitivity" });
  await expect(sens.getByLabel("Stage 1 DPI")).toHaveValue("800", {
    timeout: 15000,
  });
  expect(await page.evaluate(() => (window as any).m65.sets.length)).toBe(0);

  await sens.getByRole("radio", { name: /^Stage 2:/ }).click();
  await sens.getByLabel("Stage 2 DPI").fill("1850");
  await sens.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Stage 2 DPI applied and read back",
    { timeout: 20000 },
  );
  const stage = await page.evaluate(() => (window as any).m65.stages[2]);
  expect(stage).toEqual({ dpi: 1850, y: 1850, color: [255, 255, 255] });

  await sens.getByRole("radio", { name: /^Stage 4:.*off$/ }).click();
  await sens.getByRole("button", { name: "Turn this stage on" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Stage 4 on applied and read back",
    { timeout: 20000 },
  );
  expect(await page.evaluate(() => (window as any).m65.mask)).toBe(0b010111);

  const lift = panel.getByRole("region", { name: "Lift height" });
  await lift.getByRole("radio", { name: /Lift 4/ }).click();
  await lift.getByRole("button", { name: "Apply lift height" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Lift height applied and read back",
    { timeout: 20000 },
  );
  expect(await page.evaluate(() => (window as any).m65.lift)).toBe(4);
  await panel.screenshot({ path: "outputs/broke-m65-panel.png" });
});
