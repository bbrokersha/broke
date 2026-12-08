import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Amkette XS Flow series (04F3:026E cable, 04F3:026F 2.4 GHz receiver), on the
 * control collection with usage page 0x0A, usage 0x00.
 *
 * Source: OpenMouse mouse-protocol (AGPL-3.0, 7b3b657),
 * docs/amkette-xs-flow-testing.md, src/ryunix/protocol.ts,
 * src/ryunix/kyu-pro-mx1.ts and src/drivers/amkette/xs-hid.ts, read as text.
 * Their protocol comes from Amkette's own public WebHID configurator. BROKE has
 * not been run on this mouse.
 *
 * The mouse reports only link, active DPI stage, polling rate, battery,
 * lighting effect, its top polling class and sensor. DPI values, lift-off,
 * sleep, sensor toggles, buttons, brightness and speed are write-only, so
 * BROKE changes only what it can confirm:
 * - polling rate over the cable (written and confirmed by status on an
 *   XS Flow 2 Speed); not over the receiver, where it was not checked;
 * - the lighting effect on both paths (confirmed by status over the cable
 *   and the receiver). Brightness and speed travel in the same command and
 *   cannot be read back; the panel says so.
 *
 * Quirks honoured here:
 * - Status comes on input report 0x04 only after a read of feature report
 *   0x05; a write is judged against a status asked for after it.
 * - The acknowledgement on report 0x06 lags over the receiver (0 at 60 ms,
 *   1 from 150 ms), so it is polled for 600 ms before the command is re-sent.
 * - The Ryunix Kyu Pro MX1 uses the same ids on usage 0xC7; it is not
 *   claimed, because none of these writes was checked on it.
 * - A mouse named "XS Natural+" has no lighting and gets none.
 */
export interface AmketteHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
  addEventListener(type: "inputreport", l: (e: Report) => void): void;
  removeEventListener(type: "inputreport", l: (e: Report) => void): void;
}
type Report = { reportId: number; data: DataView };
type Ids = { vendorId: number | null; productId: number | null };

export const isAmkette = (d: Ids) =>
  d.vendorId === 0x04f3 && (d.productId === 0x026e || d.productId === 0x026f);
export const amketteWireless = (d: Ids) => d.productId === 0x026f;
export const amketteInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0x0a && c.usage === 0x00);

/** Names the firmware reports, as Amkette's configurators label them. */
export function amketteModel(productName: string) {
  const n = productName.trim();
  if (n === "XS Speed") return "XS Flow 2 Speed";
  if (n === "XS Flow+") return "XS Flow Plus";
  if (n === "XS Natural+") return "XS Natural Plus";
  return null;
}

const RATES: [number, number][] = [
  [0x08, 125],
  [0x04, 250],
  [0x02, 500],
  [0x01, 1000],
];
/** Rates checked on the mouse; 2000 Hz and up were never written. */
export const AMKETTE_RATES = RATES.map(([, hz]) => hz);
/** The XS Flow 2 Speed's effects; Steady takes brightness, Breathe speed. */
export const AMKETTE_EFFECTS = [
  { name: "Steady", code: 3 },
  { name: "Breathe", code: 2 },
  { name: "Off", code: 0 },
] as const;
export type AmketteEffect = (typeof AMKETTE_EFFECTS)[number]["name"];

export type AmketteState = {
  wireless: boolean;
  /** Link to the mouse; false through a receiver whose mouse is off. */
  linked: boolean;
  stage: number;
  hertz: number;
  battery: number;
  charging: boolean;
  full: boolean;
  /** null for an effect outside the XS Flow 2 Speed's three. */
  effect: AmketteEffect | null;
  /** Polling rates the mouse's class allows, within those checked. */
  rates: number[];
  lighting: boolean;
  model: string | null;
};
export type AmketteChange =
  | { kind: "hertz"; value: number }
  | {
      kind: "light";
      effect: AmketteEffect;
      /** 1–4, Steady only. */
      brightness: number;
      /** 1–3, Breathe only. */
      speed: number;
    };

/** `[cmd, seq, sub, sum, ...payload]`, padded; sum = (6 + all others) & 255. */
export function amketteFrame(
  cmd: number,
  seq: number,
  payload: number[],
  pad = 0xff,
) {
  const body = new Array(30).fill(pad);
  body[0] = cmd;
  body[1] = seq & 255;
  body[2] = 1;
  payload.forEach((b, i) => (body[3 + i] = b));
  const sum = body.reduce((a, b) => a + b, 6) & 255;
  return Uint8Array.from([...body.slice(0, 3), sum, ...body.slice(3)]);
}

function decode(d: number[], device: AmketteHid): AmketteState | null {
  const hertz = RATES.find(([c]) => c === d[2])?.[1];
  if (d.length < 6 || d[0] > 1 || !hertz || d[3] > 100 || d[4] > 2) return null;
  const model = amketteModel(device.productName);
  // The vendor's "125 and 250 Hz only" class.
  const rates = d[7] === 0x31 ? [125, 250] : AMKETTE_RATES;
  return {
    wireless: amketteWireless(device),
    linked: d[0] === 1,
    stage: d[1],
    hertz,
    battery: d[3],
    charging: d[4] === 1,
    full: d[4] === 2,
    effect: AMKETTE_EFFECTS.find((e) => e.code === d[5])?.name ?? null,
    rates,
    lighting: model !== "XS Natural Plus",
    model,
  };
}

const sleep = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
/** Cumulative 60, 150, 300 and 600 ms, as OpenMouse polls the receiver. */
const ACK_WAITS = [60, 90, 150, 300];
let sequence = 0;

async function withAmkette<T>(
  device: AmketteHid,
  run: (io: {
    status: () => Promise<AmketteState>;
    send: (frame: Uint8Array) => Promise<void>;
  }) => Promise<T>,
  scale: number,
): Promise<T> {
  if (!isAmkette(device) || !amketteInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again and choose its configuration interface.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close the Amkette page and try again.",
    );
  let latest: { n: number; bytes: number[] } = { n: 0, bytes: [] };
  const listener = (e: Report) => {
    if (e.reportId !== 4) return;
    latest = {
      n: latest.n + 1,
      bytes: Array.from(
        new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength),
      ),
    };
  };
  const status = async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const before = latest.n;
      await device.receiveFeatureReport(5).catch(() => {});
      for (let t = 0; t < 30 && latest.n === before; t++)
        await sleep(scale * 10);
      if (latest.n > before) {
        const s = decode(latest.bytes, device);
        if (s) return s;
      }
    }
    throw new Error(
      "The mouse did not report its status. Nothing was changed.",
    );
  };
  const send = async (frame: Uint8Array) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await sleep(scale * (100 + attempt * 50));
      await device.sendFeatureReport(6, frame);
      for (const wait of ACK_WAITS) {
        await sleep(scale * wait);
        const v = await device.receiveFeatureReport(6);
        const ack = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
        // Read back as `06 01`: report id, then 1 once accepted.
        if (ack[1] === 1) return;
      }
    }
    throw new Error("The mouse did not acknowledge the change.");
  };
  device.addEventListener("inputreport", listener);
  await device.open();
  try {
    return await run({ status, send });
  } finally {
    device.removeEventListener("inputreport", listener);
    await device.close().catch(() => {});
  }
}

export const readAmkette = (device: AmketteHid, scale = 1) =>
  withAmkette(device, ({ status }) => status(), scale);

export const applyAmkette = (
  device: AmketteHid,
  change: AmketteChange,
  scale = 1,
) =>
  withAmkette(
    device,
    async ({ status, send }) => {
      const s = await status();
      const fail = (m: string): never => {
        throw new Error(m);
      };
      if (!s.linked)
        fail("The mouse is off or asleep. Move it, then try again.");
      let frame: Uint8Array;
      let held: (x: AmketteState) => boolean;
      if (change.kind === "hertz") {
        if (s.wireless)
          fail("Polling rate is changed over the cable on this mouse.");
        const code = RATES.find(([, hz]) => hz === change.value)?.[0];
        if (code === undefined || !s.rates.includes(change.value))
          return fail("Choose one of the listed polling rates.");
        frame = amketteFrame(4, ++sequence, [code], 0x00);
        held = (x) => x.hertz === change.value;
      } else {
        if (!s.lighting) fail("This mouse has no lighting.");
        const effect = AMKETTE_EFFECTS.find((e) => e.name === change.effect);
        if (!effect) return fail("Choose a listed effect.");
        if (!(change.brightness >= 1 && change.brightness <= 4))
          fail("Brightness is 1–4.");
        if (!(change.speed >= 1 && change.speed <= 3)) fail("Speed is 1–3.");
        const level =
          effect.code === 3
            ? change.brightness << 4
            : effect.code === 2
              ? change.speed
              : 0;
        frame = amketteFrame(6, ++sequence, [0xff, effect.code, level, 0]);
        held = (x) => x.effect === change.effect;
      }
      await send(frame);
      // The mouse reports on request, not on change: ask a few times.
      for (let poll = 0; poll < 4; poll++) {
        const after = await status();
        if (held(after)) return after;
        await sleep(scale * 100);
      }
      throw new Error("The mouse did not confirm the new value.");
    },
    scale,
  );
