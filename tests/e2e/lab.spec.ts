import { test, expect } from "@playwright/test";
import {
  connectButton,
  openDevice,
  needsGpu,
  waitForTurn,
} from "./open-device";

test.skip(!!process.env.CI, needsGpu);
test("continuous real model selection, automatic reveal and reverse navigation", async ({
  page,
}) => {
  // Three full open/close cycles with software WebGL in headless runs.
  test.setTimeout(300000 * (process.env.CI ? 3 : 1));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator('.device-viewer[data-ready="true"]')).toHaveCount(
    3,
    { timeout: 45000 },
  );
  await expect(
    page.getByRole("button", { name: /Inspect|Disassemble|Assemble/ }),
  ).toHaveCount(0);
  for (const kind of ["mouse", "headphones", "keyboard"]) {
    const visual = page.locator(`[data-persistent-device="${kind}"]`);
    const canvas = visual.locator("canvas");
    await canvas.evaluate((n) => {
      (window as any).originalCanvas = n;
    });
    // The home stage shows one device at a time and changes on its own:
    // wait for this one, then rest the pointer on it, which holds it.
    await waitForTurn(page, kind);
    await visual.locator(".persistent-frame").hover();
    await expect
      .poll(async () => Number(await canvas.getAttribute("data-reveal")))
      .toBeGreaterThan(0.38);
    await page.screenshot({
      path: `outputs/broke-${kind}-hover.png`,
      fullPage: true,
    });
    await openDevice(page, kind);
    await expect(
      page.getByRole("region", { name: new RegExp(`${kind} selection`, "i") }),
    ).toBeVisible();
    await expect(visual).toHaveClass(/is-configuring/);
    expect(
      await canvas.evaluate((n) => n === (window as any).originalCanvas),
    ).toBe(true);
    await page.waitForTimeout(1000);
    await page.screenshot({
      path: `outputs/broke-${kind}-control.png`,
      fullPage: true,
    });
    // No manual rotation: the model turns slowly on its own.
    await expect
      .poll(async () => Number(await canvas.getAttribute("data-stage")), {
        timeout: 20000,
      })
      .toBe(1);
    const spin = async () => Number(await canvas.getAttribute("data-spin"));
    const before = await spin();
    await expect.poll(spin, { timeout: 10000 }).toBeGreaterThan(before + 0.05);
    const camera = await canvas.getAttribute("data-camera");
    await page.mouse.move(300, 400);
    await page.mouse.down();
    await page.mouse.move(500, 420, { steps: 6 });
    await page.mouse.up();
    expect(await canvas.getAttribute("data-camera")).toBe(camera);
    await page.getByRole("button", { name: /All devices/ }).click();
    await expect(connectButton(page)).toBeFocused();
    expect(
      await canvas.evaluate((n) => n === (window as any).originalCanvas),
    ).toBe(true);
    await page.waitForTimeout(850);
    // Back home the pointer would rest on the stage and hold it; move off.
    await page.mouse.move(8, 990);
  }
  await page.goto("/#mouse");
  await expect(
    page.getByRole("region", { name: "Mouse selection" }),
  ).toBeVisible();
  await expect(page.locator(".is-configuring [data-ready=true]")).toBeVisible();
  // The live view keeps its part readout; only the fallback hides it.
  await expect(page.locator(".is-configuring .split-readout p")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1000);
  await page.screenshot({
    path: "outputs/broke-control-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});
