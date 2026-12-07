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
  // Rest the pointer on it first so the stage holds while it is checked.
  const kinds = ["headphones", "mouse", "keyboard"];
  await page.locator('[data-turn="on"] .persistent-frame').hover();
  const on = (await page
    .locator('[data-turn="on"]')
    .getAttribute("data-persistent-device"))!;
  const next = kinds[(kinds.indexOf(on) + 1) % 3],
    past = kinds[(kinds.indexOf(on) + 2) % 3];
  await expect(device(next)).toHaveAttribute("data-turn", "next");
  await expect(device(past)).toHaveAttribute("data-turn", "past");
  await expect.poll(() => opacity(on)).toBe(1);
  await expect.poll(() => opacity(next)).toBe(0);
  await page.mouse.move(10, 980);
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
  // No bars counting down a turn; only the two arrows.
  await expect(page.locator(".stage-progress")).toHaveCount(0);
  // The next device comes on by itself.
  await waitForTurn(page, "mouse");
  // (held under the pointer while it is checked)
  await device("mouse").locator(".persistent-frame").hover();
  await expect.poll(() => opacity("mouse")).toBe(1);
  await expect.poll(() => opacity("headphones")).toBe(0);
  // The arrows and ←/→ move the showreel by hand.
  await page.getByRole("button", { name: "Next device" }).click();
  await expect(device("keyboard")).toHaveAttribute("data-turn", "on");
  await page.keyboard.press("ArrowLeft");
  await expect(device("mouse")).toHaveAttribute("data-turn", "on");
  // The canvas reaches past the stage, under the text, so a device that
  // swings in close is never cut off; the text and buttons stay on top.
  const canvas = await device("mouse").boundingBox();
  const stage = await device("mouse")
    .locator(".persistent-frame")
    .boundingBox();
  expect(canvas!.height).toBeGreaterThan(stage!.height * 1.4);
  const addDevice = await page
    .getByRole("button", { name: "Add device" })
    .boundingBox();
  expect(
    await page.evaluate(
      ([x, y]) => !!document.elementFromPoint(x, y)?.closest(".connect-hero"),
      [
        addDevice!.x + addDevice!.width / 2,
        addDevice!.y + addDevice!.height / 2,
      ],
    ),
  ).toBe(true);
  // Resting the pointer on it holds the stage past its turn.
  const model = device("mouse").locator(".persistent-frame");
  await model.hover();
  await page.waitForTimeout(8000);
  await expect(device("mouse")).toHaveAttribute("data-turn", "on");
  // The model is not a way in: clicking it opens nothing. A device page
  // opens when a connected device is recognised.
  await expect(
    page.getByRole("button", { name: /Open .* controls/ }),
  ).toHaveCount(0);
  await model.click();
  await page.waitForTimeout(500);
  await expect(page).not.toHaveURL(/#mouse$/);
  await expect(page.locator(".chooser")).toBeVisible();
});
