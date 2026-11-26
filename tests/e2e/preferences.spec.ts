import { test, expect } from "@playwright/test";
test("test volume persists across reload, reset recovers default, corruption is recoverable", async ({
  page,
}) => {
  await page.goto("/#headphones");
  const slider = page.getByRole("slider", { name: "Test volume" });
  await slider.fill("41");
  await page.reload();
  await expect(slider).toHaveValue("41");
  await page.getByRole("button", { name: "Reset volume" }).click();
  await expect(slider).toHaveValue("20");
  await page.reload();
  await expect(slider).toHaveValue("20");
  await page.evaluate(() =>
    localStorage.setItem("broke.preferences.v1", "bad json"),
  );
  await page.reload();
  await expect(slider).toHaveValue("20");
  await expect(
    page.getByText(/Saved preferences could not be read/),
  ).toBeVisible();
  await slider.fill("32");
  await page.reload();
  await expect(slider).toHaveValue("32");
});
