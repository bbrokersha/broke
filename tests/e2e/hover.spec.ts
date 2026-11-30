import { test, expect } from "@playwright/test";
import { holdStage, needsGpu } from "./open-device";

test.skip(!!process.env.CI, needsGpu);

test("the home stage switches devices from the name list and reacts to the cursor", async ({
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
  // Headphones own the stage first; the others are hidden on it.
  await expect(page.locator(".choice-headphones")).toHaveClass(/is-current/);
  await expect.poll(() => opacity("mouse")).toBe(0);
  // Hovering a name puts that device on the same stage.
  await page.locator(".choice-mouse h2").hover();
  const mouse = page.locator(".choice-mouse");
  await expect(mouse).toHaveClass(/is-current/);
  await expect.poll(() => opacity("mouse")).toBe(1);
  await expect.poll(() => opacity("headphones")).toBe(0);
  await expect(
    page.locator('[data-persistent-device="headphones"]'),
  ).toHaveClass(/is-dormant/);
  const shared = await page.evaluate(() =>
    ["headphones", "mouse", "keyboard"].map((k) => {
      const r = document
        .querySelector(`[data-model-slot="${k}"]`)!
        .getBoundingClientRect();
      return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`;
    }),
  );
  expect(new Set(shared).size).toBe(1);
  // Approaching the model: proximity state, lift and stage frame.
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
      page.evaluate(() => {
        const hit = document.querySelector<HTMLElement>(
          '[data-persistent-device="mouse"] .persistent-hit',
        )!;
        return {
          lift: parseFloat(
            getComputedStyle(hit).translate.split(" ")[1] ?? "0",
          ),
          frame: Number(
            getComputedStyle(
              document.querySelector(".choice-mouse .choice-frame i")!,
            ).opacity,
          ),
          title: document.querySelector(".choice-mouse h2 [aria-hidden]")!
            .textContent,
        };
      }),
    )
    .toMatchObject({ title: "Mouse" });
  const settled = await page.evaluate(() => {
    const hit = document.querySelector<HTMLElement>(
      '[data-persistent-device="mouse"] .persistent-hit',
    )!;
    return {
      lift: parseFloat(getComputedStyle(hit).translate.split(" ")[1] ?? "0"),
      frame: Number(
        getComputedStyle(
          document.querySelector(".choice-mouse .choice-frame i")!,
        ).opacity,
      ),
    };
  });
  expect(settled.lift).toBeLessThan(-6);
  expect(settled.frame).toBeGreaterThan(0.3);
  await page.mouse.move(5, 5, { steps: 6 });
  await expect(mouse).not.toHaveClass(/is-active/);
  await expect(mouse).toHaveClass(/is-current/);
});
