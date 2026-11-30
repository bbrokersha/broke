import type { Page } from "@playwright/test";

/**
 * Open one device's page by hand, as a visitor without a connected device
 * would: headphones from the link under the connect button, the others by
 * bringing the device onto the stage and clicking its model.
 */
export async function openDevice(page: Page, kind: string) {
  if (kind === "headphones") {
    await page
      .getByRole("button", { name: "Headphones? See audio outputs" })
      .click();
    return;
  }
  await page.locator(`.choice-${kind} h2`).hover();
  await page
    .getByRole("button", { name: `Open ${kind} controls`, exact: true })
    .click();
}

export const connectButton = (page: Page) =>
  page.getByRole("button", { name: "Connect your device" });

/**
 * Keep the home stage on the device under test: the idle showcase moves on
 * after 6 s without pointer activity, which slow software-WebGL steps exceed.
 */
export const holdStage = (page: Page) =>
  page.addInitScript(() => {
    setInterval(
      // A key, not a pointer move: the stage would read a synthetic pointer
      // at (0, 0) as the cursor leaving the model.
      () =>
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" })),
      1000,
    );
  });

/**
 * GitHub runners have no GPU; software WebGL there starves the page and
 * makes protocol tests time out. Tests that check device protocols, not
 * 3D, keep the models as illustrations on CI. Locally nothing changes.
 */
export const noWebGlOnCI = (page: Page) =>
  process.env.CI
    ? page.addInitScript(() => {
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
      })
    : Promise.resolve();
/** 3D animation tests need a GPU: they run locally, not on CI. */
export const needsGpu = "needs a GPU: 3D is checked in local runs";
