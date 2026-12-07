import { expect, type Page } from "@playwright/test";

/**
 * Open one device's page without a connected device. Headphones have a link
 * under the connect button; the mouse and keyboard pages open only when a
 * device is recognised (clicking a model does nothing), so here they are
 * opened by their address, as a bookmark would.
 */
export async function openDevice(page: Page, kind: string) {
  if (kind === "headphones") {
    await page
      .getByRole("button", { name: "Headphones? See audio outputs" })
      .click();
    return;
  }
  await page.evaluate((k) => {
    location.hash = k;
  }, kind);
}

export const connectButton = (page: Page) =>
  page.getByRole("button", { name: "Add device" });

/** The stage changes device on its own; wait until `kind` is on it. */
export const waitForTurn = (page: Page, kind: string) =>
  expect(page.locator(`[data-persistent-device="${kind}"]`)).toHaveAttribute(
    "data-turn",
    "on",
    { timeout: process.env.CI ? 90000 : 40000 },
  );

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
