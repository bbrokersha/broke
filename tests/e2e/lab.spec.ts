import { test, expect } from "@playwright/test";
test("continuous real model selection, automatic reveal and reverse navigation", async ({
  page,
}) => {
  test.setTimeout(120000);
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
    await visual.hover();
    await expect
      .poll(async () => Number(await canvas.getAttribute("data-reveal")))
      .toBeGreaterThan(0.38);
    await page.screenshot({
      path: `outputs/broke-${kind}-hover.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: `Open ${kind} controls`, exact: true })
      .click();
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
    await canvas.focus();
    const before = await canvas.getAttribute("data-camera");
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => canvas.getAttribute("data-camera"))
      .not.toBe(before);
    await page.getByRole("button", { name: /All devices/ }).click();
    await expect(
      page.getByRole("button", { name: `Choose ${kind}`, exact: true }),
    ).toBeFocused();
    expect(
      await canvas.evaluate((n) => n === (window as any).originalCanvas),
    ).toBe(true);
    await page.waitForTimeout(850);
  }
  await page.goto("/#mouse");
  await expect(
    page.getByRole("region", { name: "Mouse selection" }),
  ).toBeVisible();
  await expect(page.locator(".is-configuring [data-ready=true]")).toBeVisible();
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
