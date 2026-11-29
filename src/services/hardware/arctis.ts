import type { BrowserHidDevice } from "../browser";

/**
 * SteelSeries Arctis Nova 5 / 5X base station, read only.
 *
 * Protocol from HeadsetControl (lib/devices/steelseries_arctis_nova_5.hpp,
 * commit 837c804, 2026-10-31) and checked on a physical Nova 5 (1038:2232):
 * the vendor interface (usage page 0xFFC0, usage 1) takes an output report
 * whose first byte is a command and answers with an input report that
 * starts with the same byte.
 *
 *  0xB0 status:  [b0, link, ?, battery %, charge, game, chat]
 *                link 0x02 = headset off / out of range (only checked here);
 *                charge 0x01 = charging; game/chat are the ChatMix dial 0–100.
 *                Seen on hardware: b0 03 02 25 03 00 00 (37 %, not charging).
 *  0x20 audio:   byte 62 = sidetone step 0–10 (0 = off). The base station
 *                answers from its own cache even when the headset is off.
 *
 * Nothing here writes a setting.
 */
export interface HeadsetHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", listener: (event: Event) => void): void;
  removeEventListener(
    type: "inputreport",
    listener: (event: Event) => void,
  ): void;
}
export function isArctisNova5(device: {
  vendorId: number | null;
  productId: number | null;
}) {
  return (
    device.vendorId === 0x1038 &&
    (device.productId === 0x2232 || device.productId === 0x2253)
  );
}
/** The interface that carries settings: usage page 0xFFC0, usage 1. */
export const novaInterface = (device: BrowserHidDevice) =>
  device.collections.some((c) => c.usagePage === 0xffc0 && c.usage === 1);

export type HeadsetStatus = {
  battery: number;
  charging: boolean;
  /** ChatMix dial: game and chat volume, 0–100 each. */
  game: number;
  chat: number;
  /** Sidetone step 0–10 (0 = off). */
  sidetone: number;
};

/** Parse a 0xB0 status reply. Throws when the headset is not linked. */
export function parseNovaStatus(data: DataView) {
  if (data.byteLength < 16 || data.getUint8(0) !== 0xb0)
    throw new Error("The base station sent an unexpected status reply.");
  if (data.getUint8(1) === 0x02)
    throw new Error(
      "The headset is off or out of range of its base station. Switch it on and read again.",
    );
  const battery = data.getUint8(3);
  const game = data.getUint8(5),
    chat = data.getUint8(6);
  if (battery > 100 || game > 100 || chat > 100)
    throw new Error("The base station reported values out of range.");
  return { battery, charging: data.getUint8(4) === 0x01, game, chat };
}
/** Parse a 0x20 audio-settings reply: the sidetone step. */
export function parseNovaSidetone(data: DataView) {
  if (data.byteLength < 63 || data.getUint8(0) !== 0x20)
    throw new Error("The base station sent an unexpected settings reply.");
  const step = data.getUint8(62);
  if (step > 10)
    throw new Error("The base station reported an unknown sidetone level.");
  return step;
}

function outputLength(device: BrowserHidDevice) {
  const report = device.collections
    .find((c) => c.usagePage === 0xffc0 && c.usage === 1)
    ?.outputReports?.find((r) => r.reportId === 0);
  const bits =
    report?.items.reduce((n, i) => n + i.reportSize * i.reportCount, 0) ?? 0;
  return bits ? bits / 8 : 64;
}

/** Read battery, ChatMix and sidetone once. Opens and closes the device. */
export async function readNova(
  device: HeadsetHid,
  signal: AbortSignal,
  timeout = 2500,
): Promise<HeadsetStatus> {
  if (!isArctisNova5(device) || !novaInterface(device))
    throw new Error(
      "The Arctis settings interface is unavailable. Connect the headset again.",
    );
  if (device.opened)
    throw new Error(
      "The headset connection is busy. Close SteelSeries GG or other tools and try again.",
    );
  if (signal.aborted) throw new Error("Headset check cancelled.");
  const length = outputLength(device);
  let pending: { command: number; resolve: (d: DataView) => void } | null =
    null;
  const listen = (event: Event) => {
    const { reportId, data } = event as Event & {
      reportId: number;
      data: DataView;
    };
    if (reportId === 0 && pending && data.getUint8(0) === pending.command)
      pending.resolve(data);
  };
  const ask = (command: number) =>
    new Promise<DataView>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              "The base station did not answer. Reconnect it and try again.",
            ),
          ),
        timeout,
      );
      const abort = () => reject(new Error("Headset check cancelled."));
      signal.addEventListener("abort", abort, { once: true });
      pending = {
        command,
        resolve: (data) => {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
          pending = null;
          resolve(data);
        },
      };
      const packet = new Uint8Array(length);
      packet[0] = command;
      device.sendReport(0, packet).catch(reject);
    });
  await device.open();
  device.addEventListener("inputreport", listen);
  try {
    const status = parseNovaStatus(await ask(0xb0));
    const sidetone = parseNovaSidetone(await ask(0x20));
    return { ...status, sidetone };
  } finally {
    device.removeEventListener("inputreport", listen);
    await device.close().catch(() => {});
  }
}
