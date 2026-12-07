import { test, expect, type Page } from "@playwright/test";
async function installMaya(page: Page) {
  // On GPU-less CI runners software WebGL starves the page's timers and the
  // driver's real-USB time budgets run out. These tests check the mouse
  // protocol, not 3D, so there the models stay as illustrations.
  if (process.env.CI)
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        return /webgl/.test(type)
          ? null
          : (original as any).call(this, type, ...rest);
      } as typeof original;
    });
  await page.addInitScript(() => {
    let available = true;
    let releaseOpen = () => {};
    let releaseReply = () => {};
    const device = {
      vendorId: 0x373e,
      productId: 0x001e,
      productName: "LAMZU MAYA X 8K",
      opened: false,
      pauseOpen: false,
      waitingOpen: false,
      closes: 0,
      pauseWriteReply: false,
      waitingReply: false,
      collections: [
        {
          usagePage: 0xffff,
          usage: 0,
          featureReports: [
            { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
          ],
        },
      ],
      requests: [] as number[][],
      valid: true,
      rate: 64,
      dpiStage: 1,
      buttons: [1, 2, 3, 4, 5],
      ignoreButtonWrite: false,
      dpiValues: [400, 400, 1600, 1800],
      ignoreDpiWrite: false,
      ignoreWrite: false,
      async open() {
        this.waitingOpen = true;
        if (this.pauseOpen)
          await new Promise<void>((resolve) => {
            releaseOpen = resolve;
          });
        this.waitingOpen = false;
        this.opened = true;
      },
      async close() {
        this.closes++;
        this.opened = false;
      },
      async sendFeatureReport(id: number, bytes: Uint8Array) {
        this.requests.push([id, ...bytes]);
        if (bytes[4] === 3 && bytes[5] === 0 && !this.ignoreButtonWrite)
          this.buttons[bytes[7] - 1] = bytes[11];
        if (bytes[4] === 1 && bytes[5] === 0 && !this.ignoreWrite)
          this.rate = bytes[7];
        if (bytes[5] === 2) this.dpiStage = bytes[7];
        if (bytes[4] === 1 && bytes[5] === 1 && !this.ignoreDpiWrite) {
          const view = new DataView(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength,
          );
          this.dpiValues = Array.from({ length: 4 }, (_, i) =>
            view.getUint16(8 + i * 2),
          );
        }
      },
      async receiveFeatureReport() {
        const pending = this.requests.at(-1)!;
        if (this.pauseWriteReply && pending[5] === 1 && pending[6] === 0) {
          this.waitingReply = true;
          await new Promise<void>((resolve) => {
            releaseReply = resolve;
          });
          this.waitingReply = false;
        }
        const bytes = new Uint8Array(64);
        if (this.valid) {
          const query = this.requests.at(-1)!;
          bytes.set([0xa1, 0, 2, query[4], query[5], query[6]]);
          if (query[5] === 3) {
            const button = query[8];
            bytes[3] = 6;
            bytes[6] = 2;
            bytes[7] = button;
            bytes[9] = button === 3 ? 6 : 1;
            bytes[10] = 1;
            bytes[11] = this.buttons[button - 1];
          } else if (query[6] === 0x83) {
            bytes[6] = 1;
            bytes[7] = 68;
          } else if (query[6] === 0x85) bytes[6] = 2;
          else if (query[6] === 0x81) {
            bytes[3] = 2 + 2 * 4; // stated table length, as on real firmware
            bytes[6] = 2;
            bytes[7] = 2;
            const view = new DataView(bytes.buffer);
            this.dpiValues.forEach((value, i) =>
              view.setUint16(8 + i * 2, value),
            );
          } else if (query[6] === 0x82) {
            bytes[6] = 2;
            bytes[7] = this.dpiStage;
          } else {
            bytes[6] = 2;
            bytes[7] = this.rate;
          }
        }
        return new DataView(bytes.buffer);
      },
    };
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => (available ? [device] : []),
      requestDevice: async () => [device],
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
    (window as any).maya = {
      device,
      releaseOpen: () => {
        device.pauseOpen = false;
        releaseOpen();
      },
      releaseReply: () => {
        device.pauseWriteReply = false;
        releaseReply();
      },
      disconnect: () => {
        available = false;
        hid.dispatchEvent(Object.assign(new Event("disconnect"), { device }));
      },
    };
  });
}

/** Open the panel and let its automatic first read finish; forget it. */
async function openRead(page: Page) {
  await page.getByRole("button", { name: /LAMZU MAYA X/ }).click();
  const panel = page.getByRole("region", { name: "MAYA X controls" });
  await expect(panel.getByText("— not read")).toHaveCount(0);
  await expect(panel.getByRole("status")).toHaveCount(0);
  // The first read sends only queries (0x80+), never a write.
  const writes = await page.evaluate(() =>
    (window as any).maya.device.requests.filter(
      (p: number[]) => p[6] !== undefined && p[6] < 0x80,
    ),
  );
  expect(writes).toHaveLength(0);
  await page.evaluate(() => {
    (window as any).maya.device.requests = [];
  });
  return panel;
}
test("MAYA X console reads on opening, applies with readback, stale readings clear on failure and disconnect", async ({
  page,
}) => {
  // Full settings journey includes deliberately paced device reads.
  test.setTimeout(60000 * (process.env.CI ? 3 : 1));
  await installMaya(page);
  await page.goto("/#mouse");
  const panel = await openRead(page);
  await expect(panel).toContainText("68% · Charging");
  await panel.getByRole("button", { name: "Read battery" }).click();
  await expect(panel).toContainText("68% · Charging");
  expect(
    await page.evaluate(() => (window as any).maya.device.requests),
  ).toEqual([[0, 0, 0, 2, 2, 0, 0x83, ...Array(58).fill(0)]]);
  expect(await page.evaluate(() => (window as any).maya.device.opened)).toBe(
    false,
  );
  await panel.getByRole("button", { name: "Read polling rate" }).click();
  const rateModule = panel.getByRole("region", { name: "Polling rate" });
  await expect(rateModule).toContainText("4000Hz · profile 2");
  const rateSelect = panel.getByRole("radiogroup", { name: "Polling rate" });
  await panel.getByRole("radio", { name: "8000 Hz" }).click();
  expect(
    await page.evaluate(() =>
      (window as any).maya.device.requests.some((p: number[]) => p[6] === 0),
    ),
  ).toBe(false);
  await panel.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(
    panel.getByText("Polling rate applied and read back from the mouse."),
  ).toBeVisible();
  await expect(rateModule).toContainText("8000Hz · profile 2");
  await expect(panel.getByRole("radio", { name: "8000 Hz" })).toHaveClass(
    /is-live/,
  );
  expect(await page.evaluate(() => (window as any).maya.device.rate)).toBe(128);
  await page.evaluate(() => {
    (window as any).maya.device.ignoreWrite = true;
  });
  await panel.getByRole("radio", { name: "2000 Hz" }).click();
  await panel.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "could not be confirmed",
  );
  await expect(rateSelect).toHaveCount(0);
  await expect(panel.getByText(/applied and read back/)).toHaveCount(0);
  await panel.getByRole("button", { name: "Read polling rate" }).click();
  await expect(panel.getByRole("radio", { name: "8000 Hz" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await panel.getByRole("button", { name: "Read DPI stages" }).click();
  const dpiModule = panel.getByRole("region", { name: "Sensitivity" });
  await expect(dpiModule).toContainText("400DPI · preset 1");
  await panel
    .getByRole("radio", { name: "Preset 2: X 1600 / Y 1800 DPI" })
    .click();
  expect(await page.evaluate(() => (window as any).maya.device.dpiStage)).toBe(
    1,
  );
  await panel.getByRole("button", { name: "Apply DPI preset" }).click();
  await expect(dpiModule).toContainText("1600 / 1800DPI · preset 2");
  expect(await page.evaluate(() => (window as any).maya.device.dpiStage)).toBe(
    2,
  );
  const xInput = panel.getByRole("spinbutton", { name: "X sensitivity" });
  const yInput = panel.getByRole("spinbutton", { name: "Y sensitivity" });
  const applyValues = panel.getByRole("button", { name: "Apply DPI values" });
  await expect(xInput).toHaveValue("1600");
  await expect(yInput).toHaveValue("1800");
  await xInput.fill("75");
  await expect(applyValues).toBeDisabled();
  await xInput.fill("1250");
  await yInput.fill("2400");
  expect(
    await page.evaluate(() => (window as any).maya.device.dpiValues),
  ).toEqual([400, 400, 1600, 1800]);
  await applyValues.click();
  await expect(dpiModule).toContainText("1250 / 2400DPI · preset 2");
  expect(
    await page.evaluate(() => (window as any).maya.device.dpiValues),
  ).toEqual([400, 400, 1250, 2400]);
  await page.evaluate(() => {
    (window as any).maya.device.ignoreDpiWrite = true;
  });
  await xInput.fill("1500");
  await applyValues.click();
  await expect(panel.getByRole("alert")).toContainText(
    "could not be confirmed",
  );
  await expect(xInput).toHaveCount(0);
  await expect(panel.getByText(/applied and read back/)).toHaveCount(0);
  await panel.getByRole("button", { name: "Read DPI stages" }).click();
  await expect(xInput).toHaveValue("1250");
  await panel.getByRole("button", { name: "Read buttons" }).click();
  const pick = (name: RegExp | string) =>
    panel.getByRole("radio", { name, exact: typeof name === "string" });
  const actionSelect = panel.getByRole("radiogroup", { name: "Button action" });
  await expect(pick(/^Left button/)).toBeDisabled();
  await pick(/^Middle button/).click();
  await expect(actionSelect).toHaveCount(0);
  await expect(panel).toContainText("macro or custom assignment");
  await pick(/^Back side button/).click();
  await pick("Forward").click();
  expect(
    await page.evaluate(() => (window as any).maya.device.buttons),
  ).toEqual([1, 2, 3, 4, 5]);
  await panel.getByRole("button", { name: "Apply button assignment" }).click();
  await expect(
    panel.getByText("Button assignment applied and read back from the mouse."),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as any).maya.device.buttons),
  ).toEqual([1, 2, 3, 5, 5]);
  await page.evaluate(() => {
    (window as any).maya.device.ignoreButtonWrite = true;
  });
  await pick("Back").click();
  await panel.getByRole("button", { name: "Apply button assignment" }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "could not be confirmed",
  );
  await expect(actionSelect).toHaveCount(0);
  await panel.getByRole("button", { name: "Read buttons" }).click();
  await pick(/^Back side button/).click();
  await expect(pick("Forward")).toHaveAttribute("aria-checked", "true");
  await page.setViewportSize({ width: 390, height: 844 });
  // Wait for the opened model (an illustration on CI, see installMaya).
  if (!process.env.CI)
    await expect(page.locator(".is-configuring [data-ready=true]")).toBeVisible(
      {
        timeout: 30000,
      },
    );
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: "outputs/broke-maya-battery-mobile.png",
    fullPage: true,
  });
  await page.evaluate(() => {
    (window as any).maya.device.valid = false;
  });
  await panel.getByRole("button", { name: "Read battery" }).click();
  await expect(panel.getByRole("alert")).toContainText("No valid battery");
  await expect(panel.getByText(/68%/)).toHaveCount(0);
  await panel.getByRole("button", { name: "Read polling rate" }).click();
  await expect(panel.getByRole("alert")).toContainText("No valid device");
  await panel.getByRole("button", { name: "Read DPI stages" }).click();
  await expect(panel.getByRole("alert")).toContainText("No valid device");
  await expect(panel.getByRole("status")).toHaveCount(0);
  await page.evaluate(() => (window as any).maya.disconnect());
  await expect(panel).toHaveCount(0);
});

test("stopping a pending read discards late opens and supports a fresh retry", async ({
  page,
}) => {
  await installMaya(page);
  // The automatic first read waits on a slow open (set before the page
  // loads: a lone device is selected and read straight away).
  await page.addInitScript(() => {
    (window as any).maya.device.pauseOpen = true;
  });
  await page.goto("/#mouse");
  await page.getByRole("button", { name: /LAMZU MAYA X/ }).click();
  const panel = page.getByRole("region", { name: "MAYA X controls" });
  await expect
    .poll(() => page.evaluate(() => (window as any).maya.device.waitingOpen))
    .toBe(true);
  await panel.getByRole("button", { name: "Stop operation" }).click();
  await expect(panel.getByRole("alert")).toContainText("Read cancelled");
  await page.evaluate(() => (window as any).maya.releaseOpen());
  await expect
    .poll(() => page.evaluate(() => (window as any).maya.device.closes))
    .toBe(1);
  await expect
    .poll(() => page.evaluate(() => (window as any).maya.device.opened))
    .toBe(false);
  expect(
    await page.evaluate(() => (window as any).maya.device.requests),
  ).toHaveLength(0);
  await expect(panel.getByRole("status")).toHaveCount(0);
  await panel.getByRole("button", { name: "Read battery" }).click();
  await expect(panel).toContainText("68% · Charging");
});
test("stopping after a write reports uncertainty and never retries or shows late success", async ({
  page,
}) => {
  await installMaya(page);
  await page.goto("/#mouse");
  const panel = await openRead(page);
  await panel.getByRole("radio", { name: "8000 Hz" }).click();
  await page.evaluate(() => {
    (window as any).maya.device.pauseWriteReply = true;
  });
  await panel.getByRole("button", { name: "Apply polling rate" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).maya.device.waitingReply))
    .toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await panel
    .getByRole("button", { name: "Stop operation" })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "outputs/broke-operation-pending-mobile.png",
    fullPage: false,
  });
  await panel.getByRole("button", { name: "Stop operation" }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "may already have changed",
  );
  await expect(panel.getByRole("radiogroup")).toHaveCount(0);
  await page.evaluate(() => (window as any).maya.releaseReply());
  await expect
    .poll(() => page.evaluate(() => (window as any).maya.device.waitingReply))
    .toBe(false);
  expect(
    await page.evaluate(
      () =>
        (window as any).maya.device.requests.filter(
          (p: number[]) => p[5] === 1 && p[6] === 0,
        ).length,
    ),
  ).toBe(1);
  await expect(panel.getByText(/applied and read back/)).toHaveCount(0);
  await panel.getByRole("button", { name: "Read polling rate" }).click();
  await expect(panel.getByRole("radio", { name: "8000 Hz" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "outputs/broke-operation-recovery-mobile.png",
    fullPage: true,
  });
});
test("leaving during a delayed open closes the eventual connection without sending", async ({
  page,
}) => {
  await installMaya(page);
  await page.addInitScript(() => {
    (window as any).maya.device.pauseOpen = true;
  });
  await page.goto("/#mouse");
  await page.getByRole("button", { name: /LAMZU MAYA X/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).maya.device.waitingOpen))
    .toBe(true);
  await page.getByRole("button", { name: /All devices/ }).click();
  await page.evaluate(() => (window as any).maya.releaseOpen());
  await expect
    .poll(() => page.evaluate(() => (window as any).maya.device.closes))
    .toBe(1);
  await expect
    .poll(() => page.evaluate(() => (window as any).maya.device.opened))
    .toBe(false);
  expect(
    await page.evaluate(() => (window as any).maya.device.requests),
  ).toHaveLength(0);
  await expect(
    page.getByRole("region", { name: "MAYA X controls" }),
  ).toHaveCount(0);
});
test("opening reads every module by itself and the panel points at the matching model part", async ({
  page,
}) => {
  test.setTimeout(60000 * (process.env.CI ? 3 : 1));
  await installMaya(page);
  await page.goto("/#mouse");
  const panel = await openRead(page);
  // No manual "read everything" step: the opening read already filled it.
  await expect(
    panel.getByRole("button", { name: /Read all|Try again/ }),
  ).toHaveCount(0);
  await expect(panel.getByText("— not read")).toHaveCount(0);
  await expect(panel).toContainText("68% · Charging");
  await expect(
    panel.getByRole("radiogroup", { name: "Button to change" }),
  ).toBeVisible();
  // Only reads were sent: every request is a 0x80+ query, never a write.
  const writes = await page.evaluate(() =>
    (window as any).maya.device.requests.filter(
      (p: number[]) => p[6] !== undefined && p[6] < 0x80,
    ),
  );
  expect(writes).toHaveLength(0);
  // The model's callouts need WebGL: checked locally, not on CI (above).
  if (!process.env.CI && (page.viewportSize()?.width ?? 0) >= 901) {
    await panel.getByRole("region", { name: "Sensitivity" }).hover();
    await expect(page.locator(".split-callouts").first()).toHaveAttribute(
      "data-focus",
      "B02_GROUP_Sensor",
    );
    await expect(
      page.locator('.callout-tag.is-focus[data-node="B02_GROUP_Sensor"]'),
    ).toHaveCount(1, { timeout: 30000 });
    await page.mouse.move(5, 5);
    await expect(page.locator(".split-callouts").first()).not.toHaveAttribute(
      "data-focus",
      /.+/,
    );
  }
});
