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
