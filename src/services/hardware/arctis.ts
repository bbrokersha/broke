import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * SteelSeries Arctis Nova 5 / 5X base station.
 *
 * Commands from HeadsetControl (lib/devices/steelseries_arctis_nova_5.hpp,
 * commit 837c804, 2026-10-31). The layout of the 0x20 reply beyond sidetone
 * was mapped on a physical Nova 5 (1038:2232) by writing one setting at a
 * time, reading 0x20 again and restoring it (see docs/HARDWARE_SUPPORT.md).
 *
 * Transport: output report 0 on the vendor interface (usage page 0xFFC0,
 * usage 1), command in the first byte; replies are input reports starting
 * with the same byte. Writes have no reply.
 *
 *  0xB0 status   [b0, link, ?, battery %, charge, game, chat]
 *                link 0x02 = headset off / out of range; charge 0x01 = charging.
 *                Seen: b0 03 02 25 03 00 00 (37 %, not charging).
 *  0x20 settings bytes 1–60: ten EQ bands × [freq lo, freq hi, filter, gain,
 *                Q lo, Q hi]; gain byte = 20 + 2 × dB (−10…+10, 0.5 dB steps).
 *                byte 61 = mic volume 0–15, 62 = sidetone 0–10, 63 = volume
 *                limiter 0/1. Answered from the base station's own memory.
 *  Writes        0x33 + 60 band bytes (EQ), 0x37 mic, 0x39 sidetone,
 *                0x27 limiter, then save: 0x09 and 0x35 01.
 *  Write-only    0xAE mic-mute light (0, 1, 4, 10 for levels 0–3) and 0xA3
 *                auto-off minutes: the base station never reports them, so
 *                they can be sent but not confirmed.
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

export type EqBand = {
  /** Centre frequency in Hz, as stored on the headset. */
  frequency: number;
  /** Filter type byte as stored (kept unchanged when editing gains). */
  filter: number;
  /** Gain in dB, −10…+10 in 0.5 steps. */
  gain: number;
  /** Q × 1000 as stored (kept unchanged). */
  q: number;
};
export type HeadsetSettings = {
  eq: EqBand[];
  /** Microphone volume 0–15. */
  mic: number;
  /** Sidetone step 0–10 (0 = off). */
  sidetone: number;
  limiter: boolean;
};
export type HeadsetStatus = {
  battery: number;
  charging: boolean;
  /** ChatMix dial: game and chat volume, 0–100 each. */
  game: number;
  chat: number;
};
export type HeadsetReading = HeadsetStatus & HeadsetSettings;
export type HeadsetChange =
  | { kind: "eq"; gains: number[] }
  | { kind: "mic"; value: number }
  | { kind: "sidetone"; value: number }
  | { kind: "limiter"; value: boolean };
export type HeadsetSend =
  { kind: "micLight"; level: number } | { kind: "autoOff"; minutes: number };

/** Parse a 0xB0 status reply. Throws when the headset is not linked. */
export function parseNovaStatus(data: DataView): HeadsetStatus {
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
/** Parse a 0x20 settings reply. */
export function parseNovaSettings(data: DataView): HeadsetSettings {
  if (data.byteLength < 64 || data.getUint8(0) !== 0x20)
    throw new Error("The base station sent an unexpected settings reply.");
  const eq = Array.from({ length: 10 }, (_, i) => {
    const at = 1 + i * 6;
    const raw = data.getUint8(at + 3);
    return {
      frequency: data.getUint16(at, true),
      filter: data.getUint8(at + 2),
      gain: (raw - 20) / 2,
      q: data.getUint16(at + 4, true),
    };
  });
  const mic = data.getUint8(61),
    sidetone = data.getUint8(62),
    limiter = data.getUint8(63);
  if (
    mic > 15 ||
    sidetone > 10 ||
    limiter > 1 ||
    eq.some((b) => b.gain < -10 || b.gain > 10)
  )
    throw new Error("The base station reported settings out of range.");
  return { eq, mic, sidetone, limiter: limiter === 1 };
}
/** Parse only the sidetone step (kept for callers that need just that). */
export function parseNovaSidetone(data: DataView) {
  if (data.byteLength < 63 || data.getUint8(0) !== 0x20)
    throw new Error("The base station sent an unexpected settings reply.");
  const step = data.getUint8(62);
  if (step > 10)
    throw new Error("The base station reported an unknown sidetone level.");
  return step;
}
export const validEqGain = (gain: number) =>
  Number.isFinite(gain) && gain >= -10 && gain <= 10 && (gain * 2) % 1 === 0;

/** The 60 EQ bytes for the stored bands with new gains (all else kept). */
export function eqBytes(bands: EqBand[], gains: number[]) {
  const bytes = new Uint8Array(60);
  const view = new DataView(bytes.buffer);
  bands.forEach((band, i) => {
    const at = i * 6;
    view.setUint16(at, band.frequency, true);
    bytes[at + 2] = band.filter;
    bytes[at + 3] = 20 + gains[i] * 2;
    view.setUint16(at + 4, band.q, true);
  });
  return bytes;
}

function outputLength(device: BrowserHidDevice) {
  const report = device.collections
    .find((c) => c.usagePage === 0xffc0 && c.usage === 1)
    ?.outputReports?.find((r) => r.reportId === 0);
  const bits =
    report?.items.reduce((n, i) => n + i.reportSize * i.reportCount, 0) ?? 0;
  return bits ? bits / 8 : 64;
}
type Session = {
  ask: (command: number) => Promise<DataView>;
  send: (bytes: number[] | Uint8Array) => Promise<void>;
  save: () => Promise<void>;
};
/** Open the base station, run, always close. One caller at a time. */
async function withNova<T>(
  device: HeadsetHid,
  signal: AbortSignal,
  run: (session: Session) => Promise<T>,
  timeout = 2500,
): Promise<T> {
  if (!isArctisNova5(device) || !novaInterface(device))
    throw new Error(
      "The Arctis settings interface is unavailable. Connect the headset again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The headset connection is busy. Close SteelSeries GG or other tools and try again.",
    );
  if (signal.aborted) throw new Error("Headset operation cancelled.");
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
  const send = async (bytes: number[] | Uint8Array) => {
    if (signal.aborted) throw new Error("Headset operation cancelled.");
    const packet = new Uint8Array(length);
    packet.set(bytes);
    await device.sendReport(0, packet);
  };
  const ask = (command: number) =>
    new Promise<DataView>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending = null;
        reject(
          new Error(
            "The base station did not answer. Reconnect it and try again.",
          ),
        );
      }, timeout);
      const abort = () => {
        clearTimeout(timer);
        pending = null;
        reject(new Error("Headset operation cancelled."));
      };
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
      send([command]).catch(reject);
    });
  const save = async () => {
    await send([0x09]);
    await send([0x35, 0x01]);
    // The base station stores before it answers the next query reliably.
    await new Promise((r) => setTimeout(r, 200));
  };
  await device.open();
  device.addEventListener("inputreport", listen);
  try {
    return await run({ ask, send, save });
  } finally {
    device.removeEventListener("inputreport", listen);
    await device.close().catch(() => {});
  }
}

/** Read status and every readable setting once. */
export function readNova(
  device: HeadsetHid,
  signal: AbortSignal,
): Promise<HeadsetReading> {
  return withNova(device, signal, async ({ ask }) => ({
    ...parseNovaStatus(await ask(0xb0)),
    ...parseNovaSettings(await ask(0x20)),
  }));
}

// Only the settings: a reading passed in also carries battery and ChatMix.
const settingsOf = ({ eq, mic, sidetone, limiter }: HeadsetSettings) => ({
  eq: eq.map(({ frequency, filter, gain, q }) => ({
    frequency,
    filter,
    gain,
    q,
  })),
  mic,
  sidetone,
  limiter,
});
const same = (a: HeadsetSettings, b: HeadsetSettings) =>
  JSON.stringify(settingsOf(a)) === JSON.stringify(settingsOf(b));
/**
 * Apply one readable setting: fresh read must match what was shown, one
 * write, save, then read again — success only if the headset now reports
 * the new value and nothing else changed.
 */
export function applyNova(
  device: HeadsetHid,
  expected: HeadsetSettings,
  change: HeadsetChange,
  signal: AbortSignal,
): Promise<HeadsetSettings> {
  const target: HeadsetSettings = structuredClone(settingsOf(expected));
  let command: number[] | Uint8Array;
  if (change.kind === "eq") {
    if (
      change.gains.length !== expected.eq.length ||
      !change.gains.every(validEqGain)
    )
      return Promise.reject(
        new Error("EQ gains must be −10 to +10 dB in 0.5 dB steps."),
      );
    target.eq = expected.eq.map((b, i) => ({ ...b, gain: change.gains[i] }));
    command = [0x33, ...eqBytes(expected.eq, change.gains)];
  } else if (change.kind === "mic") {
    if (
      !Number.isInteger(change.value) ||
      change.value < 0 ||
      change.value > 15
    )
      return Promise.reject(new Error("Microphone volume is 0 to 15."));
    target.mic = change.value;
    command = [0x37, change.value];
  } else if (change.kind === "sidetone") {
    if (
      !Number.isInteger(change.value) ||
      change.value < 0 ||
      change.value > 10
    )
      return Promise.reject(new Error("Sidetone is 0 to 10."));
    target.sidetone = change.value;
    command = [0x39, change.value];
  } else {
    target.limiter = change.value;
    command = [0x27, change.value ? 1 : 0];
  }
  return withNova(
    device,
    signal,
    async ({ ask, send, save }) => {
      const current = parseNovaSettings(await ask(0x20));
      if (!same(current, expected))
        throw new Error(
          "Headset settings changed since the last reading (SteelSeries GG?). Read again before applying.",
        );
      if (same(current, target)) return current;
      try {
        // Exactly one write. Never resend an uncertain change.
        await send(command);
        await save();
        const result = parseNovaSettings(await ask(0x20));
        if (!same(result, target)) throw new Error("Readback did not match.");
        return result;
      } catch {
        throw new Error(
          "The change could not be confirmed. The headset may have changed; read again before retrying.",
        );
      }
    },
    5000,
  );
}

const lightLevels = [0x00, 0x01, 0x04, 0x0a];
/**
 * Send a setting the base station never reports (mic-mute light, auto-off).
 * Sent once and saved; it cannot be confirmed by reading.
 */
export function sendNova(
  device: HeadsetHid,
  setting: HeadsetSend,
  signal: AbortSignal,
): Promise<void> {
  let command: number[];
  if (setting.kind === "micLight") {
    if (![0, 1, 2, 3].includes(setting.level))
      return Promise.reject(new Error("Light level is 0 to 3."));
    command = [0xae, lightLevels[setting.level]];
  } else {
    if (
      !Number.isInteger(setting.minutes) ||
      setting.minutes < 0 ||
      setting.minutes > 255
    )
      return Promise.reject(new Error("Auto-off is 0 to 255 minutes."));
    command = [0xa3, setting.minutes];
  }
  return withNova(device, signal, async ({ send, save }) => {
    await send(command);
    // HeadsetControl does not save auto-off; the light is saved.
    if (setting.kind === "micLight") await save();
  });
}
