/** How long a panel waits for an earlier operation on the same device. */
export const RELEASE_MS = 4000;

/**
 * In a page, `opened` is true only while this page itself holds the device.
 * Panels read and write on their own, so after switching to another device
 * and straight back, the previous panel's operation may still be finishing.
 * Wait for it to close the device instead of failing; false if it is still
 * held after `ms`.
 */
export async function released(
  device: { opened: boolean },
  ms = RELEASE_MS,
): Promise<boolean> {
  const end = Date.now() + ms;
  while (device.opened) {
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 25));
  }
  return true;
}
