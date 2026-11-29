import type { BrowserHidDevice } from "../browser";

/**
 * Any QMK/VIA keyboard, over the raw HID interface (usage page 0xFF60,
 * usage 0x61, 32-byte reports, report id 0).
 *
 * Byte layouts from QMK's quantum/via.c (raw_hid_receive): the keyboard
 * answers with the same report, data filled in; 0xFF in byte 0 means the
 * command is not handled.
 *   0x01 protocol version        → [01, hi, lo]
 *   0x04 get keycode [layer,row,col] → [.., hi, lo]
 *   0x05 set keycode [layer,row,col,hi,lo]
 *   0x07 custom set [channel, value id, data…]   (not stored until 0x09)
 *   0x08 custom get [channel, value id]          → data after the ids
 *   0x09 custom save [channel]
 *   0x11 layer count             → [11, n]
 *   0x12 keymap buffer [offset hi, offset lo, size ≤ 28] → data from byte 4
 * Channels (via.h): 1 backlight, 2 rgblight, 3 rgb matrix, 4 audio,
 * 5 LED matrix. Brightness is scaled by the firmware, so a read back may
 * differ from what was sent by rounding.
 */
export interface ViaHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}
export const viaInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff60 && c.usage === 0x61);

const busyDevices = new WeakSet<ViaHid>();

/** One open connection; one command at a time; always close it. */
export class ViaSession {
  protocol = 0;
  layers = 0;
  private pending: {
    prefix: number[];
    resolve: (d: Uint8Array) => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;
  constructor(
    private device: ViaHid,
    private timeout = 1500,
  ) {}
  private input = (event: Event) => {
    const e = event as Event & { reportId: number; data: DataView };
    const p = this.pending;
    if (!p || e.reportId !== 0) return;
    const data = new Uint8Array(
      e.data.buffer,
      e.data.byteOffset,
      e.data.byteLength,
    ).slice();
    if (data[0] === 0xff) {
      clearTimeout(p.timer);
      this.pending = null;
      p.reject(new Error("The keyboard does not support this command."));
      return;
    }
    if (!p.prefix.every((b, i) => data[i] === b)) return;
    clearTimeout(p.timer);
    this.pending = null;
    p.resolve(data);
  };
  async open() {
    if (!viaInterface(this.device))
      throw new Error(
        "The VIA interface is missing. Connect the keyboard by USB cable.",
      );
    if (busyDevices.has(this.device) || this.device.opened)
      throw new Error(
        "The keyboard connection is busy. Close VIA or other configurators and try again.",
      );
    busyDevices.add(this.device);
    try {
      await this.device.open();
    } catch (e) {
      busyDevices.delete(this.device);
      throw e;
    }
    this.device.addEventListener("inputreport", this.input);
    const version = await this.request([0x01]);
    this.protocol = (version[1] << 8) | version[2];
    const count = await this.request([0x11]);
    this.layers = count[1];
    if (this.layers < 1 || this.layers > 32)
      throw new Error("The keyboard reported an unusual layer count.");
  }
  async close() {
    if (this.closed) return;
    this.closed = true;
    const p = this.pending;
    this.pending = null;
    if (p) {
      clearTimeout(p.timer);
      p.reject(new Error("Keyboard connection closed."));
    }
    this.device.removeEventListener("inputreport", this.input);
    await this.device.close().catch(() => {});
    busyDevices.delete(this.device);
  }
  /** Send one report; resolve with the reply that echoes `prefix` bytes. */
  request(bytes: number[], prefixLength = 1): Promise<Uint8Array> {
    const run = () =>
      new Promise<Uint8Array>((resolve, reject) => {
        if (this.closed) {
          reject(new Error("Keyboard connection closed."));
          return;
        }
        const packet = new Uint8Array(32);
        packet.set(bytes);
        this.pending = {
          prefix: bytes.slice(0, prefixLength),
          resolve,
          reject,
          timer: setTimeout(() => {
            this.pending = null;
            reject(
              new Error(
                "The keyboard did not answer. Close other configurators and reconnect it by cable.",
              ),
            );
          }, this.timeout),
        };
        this.device.sendReport(0, packet).catch((e) => {
          if (this.pending) clearTimeout(this.pending.timer);
          this.pending = null;
          reject(e instanceof Error ? e : new Error(String(e)));
        });
      });
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }
  /** Whole layer from the keymap buffer (row-major, two bytes per key). */
  async readLayer(layer: number, rows: number, cols: number) {
    if (layer < 0 || layer >= this.layers) throw new Error("Invalid layer.");
    const size = rows * cols * 2;
    const start = layer * size;
    const bytes: number[] = [];
    for (let offset = 0; offset < size; offset += 28) {
      const n = Math.min(28, size - offset);
      const at = start + offset;
      const reply = await this.request([0x12, at >> 8, at & 0xff, n], 4);
      bytes.push(...reply.slice(4, 4 + n));
    }
    const codes: number[] = [];
    for (let i = 0; i < bytes.length; i += 2)
      codes.push((bytes[i] << 8) | bytes[i + 1]);
    return codes;
  }
  async readKey(layer: number, row: number, col: number) {
    const r = await this.request([0x04, layer, row, col], 4);
    return (r[4] << 8) | r[5];
  }
  /** Set one key: fresh value must match, one write, read back. */
  async setKey(
    layer: number,
    row: number,
    col: number,
    expected: number,
    code: number,
  ) {
    if ((await this.readKey(layer, row, col)) !== expected)
      throw new Error(
        "This key changed on the keyboard. Reload the layer before applying.",
      );
    try {
      await this.request([0x05, layer, row, col, code >> 8, code & 0xff], 4);
      const actual = await this.readKey(layer, row, col);
      if (actual !== code) throw new Error("mismatch");
      return actual;
    } catch {
      throw new Error(
        "The keyboard did not confirm the new key. Reload the layer before retrying.",
      );
    }
  }
  async getValue(channel: number, id: number, length: number) {
    const r = await this.request([0x08, channel, id], 3);
    return Array.from(r.slice(3, 3 + length));
  }
  async setValue(channel: number, id: number, data: number[]) {
    await this.request([0x07, channel, id, ...data], 3);
  }
  async save(channel: number) {
    await this.request([0x09, channel], 2);
  }
}

/** Open, run, always close. */
export async function withVia<T>(
  device: ViaHid,
  run: (s: ViaSession) => Promise<T>,
) {
  const session = new ViaSession(device);
  try {
    await session.open();
    return await run(session);
  } finally {
    await session.close();
  }
}

/** Basic keycodes (0x00–0xFF), stable across VIA protocol versions. */
const basic: [number, string][] = [
  [0x00, "None"],
  [0x01, "▽"],
  ...Array.from(
    { length: 26 },
    (_, i) => [0x04 + i, String.fromCharCode(65 + i)] as [number, string],
  ),
  ...Array.from(
    { length: 10 },
    (_, i) => [0x1e + i, String((i + 1) % 10)] as [number, string],
  ),
  [0x28, "Enter"],
  [0x29, "Esc"],
  [0x2a, "Bksp"],
  [0x2b, "Tab"],
  [0x2c, "Space"],
  [0x2d, "-"],
  [0x2e, "="],
  [0x2f, "["],
  [0x30, "]"],
  [0x31, "\\"],
  [0x32, "#"],
  [0x33, ";"],
  [0x34, "'"],
  [0x35, "`"],
  [0x36, ","],
  [0x37, "."],
  [0x38, "/"],
  [0x39, "Caps"],
  ...Array.from(
    { length: 12 },
    (_, i) => [0x3a + i, `F${i + 1}`] as [number, string],
  ),
  [0x46, "PrtSc"],
  [0x47, "ScrLk"],
  [0x48, "Pause"],
  [0x49, "Ins"],
  [0x4a, "Home"],
  [0x4b, "PgUp"],
  [0x4c, "Del"],
  [0x4d, "End"],
  [0x4e, "PgDn"],
  [0x4f, "→"],
  [0x50, "←"],
  [0x51, "↓"],
  [0x52, "↑"],
  [0x53, "NumLk"],
  [0x54, "KP /"],
  [0x55, "KP *"],
  [0x56, "KP -"],
  [0x57, "KP +"],
  [0x58, "KP Ent"],
  ...Array.from(
    { length: 9 },
    (_, i) => [0x59 + i, `KP ${i + 1}`] as [number, string],
  ),
  [0x62, "KP 0"],
  [0x63, "KP ."],
  [0x64, "ISO \\"],
  [0x65, "Menu"],
  ...Array.from(
    { length: 12 },
    (_, i) => [0x68 + i, `F${i + 13}`] as [number, string],
  ),
  [0xa8, "Mute"],
  [0xa9, "Vol +"],
  [0xaa, "Vol −"],
  [0xab, "Next"],
  [0xac, "Prev"],
  [0xae, "Play"],
  [0xe0, "L Ctrl"],
  [0xe1, "L Shift"],
  [0xe2, "L Alt"],
  [0xe3, "L GUI"],
  [0xe4, "R Ctrl"],
  [0xe5, "R Shift"],
  [0xe6, "R Alt"],
  [0xe7, "R GUI"],
];
export const viaKeycodes = basic.map(([code, label]) => ({ code, label }));
const names = new Map(basic);
/** Label for any keycode; non-basic ones are shown, not guessed. */
export function viaKeyLabel(code: number, protocol: number) {
  const known = names.get(code);
  if (known) return known;
  // Layer keys moved in the 2022 keycode overhaul (VIA protocol 12).
  if (protocol >= 12) {
    if (code >= 0x5220 && code < 0x5240) return `MO(${code - 0x5220})`;
    if (code >= 0x5260 && code < 0x5280) return `TG(${code - 0x5260})`;
    if (code >= 0x5200 && code < 0x5220) return `TO(${code - 0x5200})`;
    if (code >= 0x4000 && code < 0x5000)
      return `LT(${(code >> 8) & 0x0f}, ${names.get(code & 0xff) ?? (code & 0xff).toString(16)})`;
  }
  return `0x${code.toString(16).padStart(4, "0")}`;
}
