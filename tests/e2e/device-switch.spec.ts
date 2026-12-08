import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { fakeA950, fakeM612 } from "./fake-mice";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("switching mice mid-read and straight back opens each mouse's settings", async ({
  page,
}) => {
  // A slow receiver: its first read is still running when the visitor
  // switches away and back, as with a real wireless mouse.
  await page.addInitScript(() => ((window as any).dareuDelay = 120));
  await fakeA950(page);
  await fakeM612(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const list = page.locator(".available-device");
  await expect(list).toHaveCount(2);
  const panel = page.getByRole("region", { name: "Mouse controls" });

  await list.nth(1).click();
  await expect(
    panel.getByRole("heading", { name: "Redragon Predator M612" }),
  ).toBeVisible();
  await list.nth(0).click();
  await expect(
    panel.getByRole("heading", { name: "Dareu A950 PRO Mg" }),
  ).toBeVisible();
  // The new panel waited for the old read to close the receiver.
  await expect(panel.getByRole("region", { name: "Polling rate" })).toBeVisible(
    { timeout: 20000 },
  );
  await expect(panel).not.toContainText("busy");
  await expect(list.nth(0)).toHaveAttribute("aria-pressed", "true");

  await list.nth(1).click();
  await expect(panel.getByRole("region", { name: "Polling rate" })).toBeVisible(
    { timeout: 20000 },
  );
  await expect(
    panel.getByRole("heading", { name: "Redragon Predator M612" }),
  ).toBeVisible();
});
