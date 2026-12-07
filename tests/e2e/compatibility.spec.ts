import { test, expect } from "@playwright/test";
import { connectButton, openDevice } from "./open-device";

test("missing device APIs leave settings notes and navigation usable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "hid", {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(navigator, "mediaDevices", {
      value: undefined,
      configurable: true,
    });
  });
  await page.goto("/#mouse");
  await expect(
    page.getByRole("button", { name: "Choose in browser" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("region", { name: "Mouse settings" }),
  ).toContainText("Browser permission alone does not enable these controls.");
  await expect(
    page.getByRole("region", { name: "MAYA X controls" }),
  ).toHaveCount(0);
  await page.getByText("Using a LAMZU MAYA X?").click();
  await expect(
    page.getByRole("link", { name: "Open LAMZU configuration options" }),
  ).toHaveAttribute("href", "https://lamzu.com/pages/download");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: "outputs/broke-mouse-compatibility-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: /All devices/ }).click();
  await expect(connectButton(page)).toBeDisabled();
  await expect(
    page.getByText("Device access needs desktop Chrome"),
  ).toBeVisible();
});

test("permission cancellation, denial, retry and disconnect preserve accurate selection", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const device = {
      productName: "Test mouse",
      vendorId: 123,
      productId: 456,
      collections: [{ usagePage: 1, usage: 2 }],
    };
    let granted: (typeof device)[] = [];
    const fixture = { calls: 0, mode: "cancel", disconnect: () => {} };
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => {
        fixture.calls++;
        if (fixture.mode === "cancel")
          throw new DOMException("Cancelled", "NotFoundError");
        if (fixture.mode === "deny")
          throw new DOMException("Permission denied", "NotAllowedError");
        granted = [device];
        return granted;
      },
    });
    fixture.disconnect = () => {
      granted = [];
      hid.dispatchEvent(Object.assign(new Event("disconnect"), { device }));
    };
    (window as any).permissionFixture = fixture;
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/#mouse");
  const choose = page.getByRole("button", { name: "Choose in browser" });
  await expect(choose).toBeEnabled();
  expect(
    await page.evaluate(() => (window as any).permissionFixture.calls),
  ).toBe(0);
  await choose.click();
  await expect(choose).toBeEnabled();
  await expect(page.getByText("No available devices yet.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.evaluate(() => {
    (window as any).permissionFixture.mode = "deny";
  });
  await choose.click();
  await expect(page.getByRole("alert")).toContainText("Permission denied");
  await page.evaluate(() => {
    (window as any).permissionFixture.mode = "allow";
  });
  await choose.click();
  await expect(
    page.getByRole("button", { name: /Test mouse/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.evaluate(() => (window as any).permissionFixture.disconnect());
  await expect(page.getByRole("button", { name: /Test mouse/ })).toHaveCount(0);
  await expect(
    page.getByText("Selected in BROKE. Device settings are unchanged."),
  ).toHaveCount(0);
});

test("failed 3D module does not take down device controls", async ({
  page,
}) => {
  await page.route(
    /(?:assets\/DeviceViewer-[^/]+\.js|src\/components\/lab\/DeviceViewer\.tsx)/,
    (route) => route.abort(),
  );
  await page.goto("/#mouse");
  await expect(page.getByRole("alert").first()).toContainText(
    "3D viewer could not load",
  );
  await expect(
    page.locator(
      '[data-persistent-device="mouse"] [data-fallback="mouse"] .mouse-body',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Choose in browser" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /All devices/ }).click();
  await openDevice(page, "headphones");
  await expect(
    page.getByRole("region", { name: "Headphones selection" }),
  ).toBeVisible();
  await expect(page.getByRole("slider")).toHaveCount(0);
});

test("without WebGL each stage keeps a device illustration", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (type.startsWith("webgl") || type === "experimental-webgl")
        return null;
      return (original as any).call(this, type, ...rest);
    } as typeof original;
  });
  await page.goto("/");
  for (const kind of ["headphones", "mouse", "keyboard"]) {
    // The desktop stage shows one device at a time: bring each one on.
    await page.locator(`.choice-${kind} h2`).hover();
    const art = page.locator(
      `[data-persistent-device="${kind}"] [data-fallback="${kind}"] .sculpture`,
    );
    await expect(art).toBeVisible();
    const box = await art.boundingBox();
    expect(box!.width).toBeGreaterThan(60);
  }
  await page.screenshot({ path: "outputs/broke-fallback-home.png" });
  await openDevice(page, "keyboard");
  await expect(
    page.locator('.is-configuring [data-fallback="keyboard"]'),
  ).toContainText(/unavailable/);
  await expect(
    page.getByRole("button", { name: "Choose in browser" }),
  ).toBeVisible();
  // Split view: the illustration and its message stay in the left half and
  // never cover the technical panel.
  const half = page.viewportSize()!.width / 2;
  for (const part of [".sculpture", ".viewer-message"])
    await expect
      .poll(async () => {
        const box = await page
          .locator(`.is-configuring [data-fallback="keyboard"] ${part}`)
          .boundingBox();
        return box!.x + box!.width;
      })
      .toBeLessThanOrEqual(half);
  await expect(page.locator(".is-configuring .split-readout p")).toBeHidden();
  await page.screenshot({ path: "outputs/broke-fallback-keyboard.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.locator(
      '[data-persistent-device="mouse"] [data-fallback="mouse"] .mouse-body',
    ),
  ).toBeVisible();
  await page.screenshot({ path: "outputs/broke-fallback-mobile.png" });
});
