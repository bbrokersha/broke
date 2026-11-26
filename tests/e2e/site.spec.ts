import { test, expect } from "@playwright/test";
test("minimal device chooser: selection, keyboard access and responsive layout", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("button")).toHaveCount(6);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.locator(".device-viewer[data-ready=true]")).toHaveCount(3, {
    timeout: 45000,
  });
  await page.screenshot({
    path: "outputs/gearflow-minimal-desktop.png",
    fullPage: true,
  });
  for (const kind of ["headphones", "mouse", "keyboard"]) {
    await page
      .getByRole("button", { name: `Choose ${kind}`, exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: new RegExp(`${kind} selection`, "i") }),
    ).toBeVisible();
    await expect(page.getByRole("slider")).toHaveCount(
      kind === "headphones" ? 1 : 0,
    );
    if (kind === "headphones")
      await expect(
        page.getByRole("slider", { name: "Test volume" }),
      ).toBeEnabled();
    await expect(
      page.getByRole("button", { name: "Refresh devices" }),
    ).toBeEnabled();
    if (kind === "mouse")
      await page.screenshot({
        path: "outputs/gearflow-minimal-selection.png",
        fullPage: true,
      });
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: `Choose ${kind}`, exact: true }),
    ).toBeFocused();
  }
  await page.getByRole("heading", { level: 1 }).click();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    if (width === 390)
      await page.screenshot({
        path: "outputs/gearflow-minimal-mobile.png",
        fullPage: true,
      });
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Choose mouse" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Choose mouse" }).hover();
  await expect(page.locator(".choice-mouse")).toHaveClass(/is-active/);
  await page.getByRole("button", { name: "Choose mouse" }).click();
  await expect(
    page.getByRole("region", { name: "Mouse selection" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /All devices/ }).click();
  await expect(
    page.getByRole("button", { name: "Choose mouse" }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Choose keyboard", exact: true })
    .click();
  await expect(page).toHaveURL(/#keyboard$/);
  await page.goBack();
  await expect(
    page.getByRole("button", { name: "Choose keyboard", exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole("region", { name: "Keyboard selection" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
