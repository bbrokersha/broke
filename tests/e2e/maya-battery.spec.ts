import { test, expect, type Page } from "@playwright/test";
async function installMaya(page: Page) {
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

test("MAYA X battery is requested explicitly, stale readings clear on failure and disconnect", async ({
  page,
}) => {
  // Full settings journey includes deliberately paced device reads.
  test.setTimeout(60000);
  await installMaya(page);
  await page.goto("/#mouse");
  await page.getByRole("button", { name: /LAMZU MAYA X/ }).click();
  const panel = page.getByRole("region", { name: "MAYA X controls" });
  await expect(panel).toBeVisible();
  expect(
    await page.evaluate(() => (window as any).maya.device.requests.length),
  ).toBe(0);
  await panel.getByRole("button", { name: "Read battery" }).click();
  await expect(panel.getByRole("status")).toContainText("68% · Charging");
  expect(
    await page.evaluate(() => (window as any).maya.device.requests),
  ).toEqual([[0, 0, 0, 2, 2, 0, 0x83, ...Array(58).fill(0)]]);
  expect(await page.evaluate(() => (window as any).maya.device.opened)).toBe(
    false,
  );
  await panel.getByRole("button", { name: "Read polling rate" }).click();
  await expect(
    panel.getByText("4000 Hz · Profile 2 · Last requested reading"),
  ).toBeVisible();
  const rateSelect = panel.getByRole("combobox", { name: "Polling rate" });
  await rateSelect.selectOption("8000");
  expect(
    await page.evaluate(() =>
      (window as any).maya.device.requests.some((p: number[]) => p[6] === 0),
    ),
  ).toBe(false);
  await panel.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(
    panel.getByText("Applied and read back from the mouse."),
  ).toBeVisible();
  await expect(
    panel.getByText("8000 Hz · Profile 2 · Last requested reading"),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).maya.device.rate)).toBe(128);
  await page.evaluate(() => {
    (window as any).maya.device.ignoreWrite = true;
  });
  await rateSelect.selectOption("2000");
  await panel.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "could not be confirmed",
  );
  await expect(rateSelect).toHaveCount(0);
  await expect(
    panel.getByText("Applied and read back from the mouse."),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "Read polling rate" }).click();
  await expect(rateSelect).toHaveValue("8000");
  await panel.getByRole("button", { name: "Read DPI stages" }).click();
  await expect(panel.getByText(/Active DPI stage 1 · X 400/)).toBeVisible();
  await panel.getByRole("combobox", { name: "DPI preset" }).selectOption("2");
  expect(await page.evaluate(() => (window as any).maya.device.dpiStage)).toBe(
    1,
  );
  await panel.getByRole("button", { name: "Apply DPI preset" }).click();
  await expect(
    panel.getByText(/Active DPI stage 2 · X 1600 \/ Y 1800/),
  ).toBeVisible();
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
  await expect(
    panel.getByText(/Active DPI stage 2 · X 1250 \/ Y 2400/),
  ).toBeVisible();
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
  await expect(
    panel.getByText("Applied and read back from the mouse."),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "Read DPI stages" }).click();
  await expect(xInput).toHaveValue("1250");
  await panel.getByRole("button", { name: "Read buttons" }).click();
  const buttonSelect = panel.getByRole("combobox", {
    name: "Button to change",
  });
  const actionSelect = panel.getByRole("combobox", { name: "Button action" });
  await buttonSelect.selectOption("3");
  await expect(actionSelect).toBeDisabled();
  await expect(actionSelect).toHaveValue("0");
  await buttonSelect.selectOption("4");
  await actionSelect.selectOption("5");
  expect(
    await page.evaluate(() => (window as any).maya.device.buttons),
  ).toEqual([1, 2, 3, 4, 5]);
  await panel.getByRole("button", { name: "Apply button assignment" }).click();
  await expect(
    panel.getByText("Applied and read back from the mouse."),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as any).maya.device.buttons),
  ).toEqual([1, 2, 3, 5, 5]);
  await page.evaluate(() => {
    (window as any).maya.device.ignoreButtonWrite = true;
  });
  await actionSelect.selectOption("4");
  await panel.getByRole("button", { name: "Apply button assignment" }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "could not be confirmed",
  );
  await expect(actionSelect).toHaveCount(0);
  await panel.getByRole("button", { name: "Read buttons" }).click();
  await buttonSelect.selectOption("4");
  await expect(actionSelect).toHaveValue("5");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".is-configuring [data-ready=true]")).toBeVisible({
    timeout: 30000,
  });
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
  await page.goto("/#mouse");
  await page.getByRole("button", { name: /LAMZU MAYA X/ }).click();
  const panel = page.getByRole("region", { name: "MAYA X controls" });
  await page.evaluate(() => {
    (window as any).maya.device.pauseOpen = true;
  });
  await panel.getByRole("button", { name: "Read battery" }).click();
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
  await expect(panel.getByRole("status")).toContainText("68%");
});
test("stopping after a write reports uncertainty and never retries or shows late success", async ({
  page,
}) => {
  await installMaya(page);
  await page.goto("/#mouse");
  await page.getByRole("button", { name: /LAMZU MAYA X/ }).click();
  const panel = page.getByRole("region", { name: "MAYA X controls" });
  await panel.getByRole("button", { name: "Read polling rate" }).click();
  await panel
    .getByRole("combobox", { name: "Polling rate" })
    .selectOption("8000");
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
  await expect(panel.getByRole("combobox")).toHaveCount(0);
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
  await expect(
    panel.getByText("Applied and read back from the mouse."),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "Read polling rate" }).click();
  await expect(
    panel.getByRole("combobox", { name: "Polling rate" }),
  ).toHaveValue("8000");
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
  await page.goto("/#mouse");
  await page.getByRole("button", { name: /LAMZU MAYA X/ }).click();
  await page.evaluate(() => {
    (window as any).maya.device.pauseOpen = true;
  });
  await page.getByRole("button", { name: "Read battery" }).click();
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
