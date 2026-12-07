import { test, expect } from "@playwright/test";
import { holdStage, needsGpu } from "./open-device";

test.skip(!!process.env.CI, needsGpu);

test("all three devices share the home scene and react to the cursor", async ({
  page,
}) => {
  test.setTimeout(60000 * (process.env.CI ? 3 : 1));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await holdStage(page);
  await page.goto("/");
  await expect(page.locator(".device-viewer[data-ready=true]")).toHaveCount(3, {
    timeout: 45000,
  });
  const opacity = (kind: string) =>
    page
      .locator(`[data-persistent-device="${kind}"]`)
      .evaluate((n) => Number(getComputedStyle(n).opacity));
  // All three devices share the scene; none is hidden behind another.
  await expect(page.locator(".choice-headphones")).toHaveClass(/is-current/);
  for (const kind of ["headphones", "mouse", "keyboard"])
    await expect.poll(() => opacity(kind)).toBe(1);
  await expect(page.locator(".persistent-device.is-dormant")).toHaveCount(0);
  const places = await page.evaluate(() =>
    ["headphones", "mouse", "keyboard"].map((k) => {
      const r = document
        .querySelector(`[data-model-slot="${k}"]`)!
        .getBoundingClientRect();
      return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`;
    }),
  );
  expect(new Set(places).size).toBe(3);
  const mouse = page.locator(".choice-mouse");
  // Approaching a model: proximity state, its name lights up, the model lifts.
  const slot = (await page.locator('[data-model-slot="mouse"]').boundingBox())!;
  await page.mouse.move(slot.x + slot.width / 2, slot.y + slot.height / 2, {
    steps: 10,
  });
  await expect(mouse).toHaveClass(/is-active/);
  await expect(
    page.getByRole("heading", { name: "Mouse", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        parseFloat(
          getComputedStyle(
            document.querySelector<HTMLElement>(
              '[data-persistent-device="mouse"] .persistent-hit',
            )!,
          ).translate.split(" ")[1] ?? "0",
        ),
      ),
    )
    .toBeLessThan(-6);
  await page.mouse.move(5, 5, { steps: 6 });
  await expect(mouse).not.toHaveClass(/is-active/);
});
