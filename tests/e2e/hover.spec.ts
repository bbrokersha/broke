import { test, expect } from "@playwright/test";
import { needsGpu, waitForTurn } from "./open-device";

test.skip(!!process.env.CI, needsGpu);

test("the home stage shows one device at a time, changes on its own and holds under the pointer", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator(".device-viewer[data-ready=true]")).toHaveCount(3, {
    timeout: 45000,
  });
  const device = (kind: string) =>
    page.locator(`[data-persistent-device="${kind}"]`);
  const opacity = (kind: string) =>
    device(kind).evaluate((n) => Number(getComputedStyle(n).opacity));
  // One device on stage; the other two wait out of sight, on either side.
  await expect(device("headphones")).toHaveAttribute("data-turn", "on");
  await expect(device("mouse")).toHaveAttribute("data-turn", "next");
  await expect(device("keyboard")).toHaveAttribute("data-turn", "past");
  await expect.poll(() => opacity("headphones")).toBe(1);
  await expect.poll(() => opacity("mouse")).toBe(0);
  // All three share the same stage.
  const places = await page.evaluate(() =>
    ["headphones", "mouse", "keyboard"].map((k) => {
      const r = document
        .querySelector(`[data-model-slot="${k}"]`)!
        .getBoundingClientRect();
      return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`;
    }),
  );
  expect(new Set(places).size).toBe(1);
  // Nothing on the page picks the device: no names to point at.
  await expect(page.locator(".choice-caption").first()).toBeHidden();
  // Three bars show the turns; the current one fills.
  await expect(page.locator(".stage-progress i")).toHaveCount(3);
  await expect(page.locator(".stage-progress .is-current")).toHaveCount(1);
  // The next device comes on by itself.
  await waitForTurn(page, "mouse");
  await expect.poll(() => opacity("mouse")).toBe(1);
  await expect.poll(() => opacity("headphones")).toBe(0);
  // Resting the pointer on it holds the stage past its turn.
  await page.getByRole("button", { name: "Open mouse controls" }).hover();
  await expect(page.locator(".stage-progress")).toHaveAttribute(
    "data-held",
    "",
  );
  await page.waitForTimeout(11000);
  await expect(device("mouse")).toHaveAttribute("data-turn", "on");
  // Clicking it opens the device page.
  await page.getByRole("button", { name: "Open mouse controls" }).click();
  await expect(page).toHaveURL(/#mouse$/);
});
