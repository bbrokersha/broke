import layouts from "./k3-layouts.json";
import type { BrowserHidDevice } from "../browser";
export type KeyPosition = {
  row: number;
  col: number;
  x: number;
  y: number;
  w: number;
};
const variants: Record<number, { name: string; layout: "ansi" | "iso" }> = {
  0x0230: { name: "K3 Pro ANSI RGB", layout: "ansi" },
  0x0233: { name: "K3 Pro ANSI White", layout: "ansi" },
  0x0231: { name: "K3 Pro ISO RGB", layout: "iso" },
  0x0234: { name: "K3 Pro ISO White", layout: "iso" },
};
export function k3Variant(
  device: Pick<BrowserHidDevice, "vendorId" | "productId">,
) {
  return device.vendorId === 0x3434
    ? (variants[device.productId] ?? null)
    : null;
}
export const keyChoices = [
  ...Array.from({ length: 26 }, (_, i) => ({
    code: 4 + i,
    label: String.fromCharCode(65 + i),
  })),
  ...Array.from({ length: 10 }, (_, i) => ({
    code: 30 + i,
    label: String((i + 1) % 10),
  })),
  ...[
    [40, "Enter"],
    [41, "Escape"],
    [42, "Backspace"],
    [43, "Tab"],
    [44, "Space"],
    [45, "-"],
    [46, "="],
    [47, "["],
    [48, "]"],
    [49, "\\"],
    [51, ";"],
    [52, "'"],
    [53, "`"],
    [54, ","],
    [55, "."],
    [56, "/"],
    [57, "Caps Lock"],
    [73, "Insert"],
    [74, "Home"],
    [75, "Page Up"],
    [76, "Delete"],
    [77, "End"],
    [78, "Page Down"],
    [79, "Right"],
    [80, "Left"],
    [81, "Down"],
    [82, "Up"],
    [224, "Left Ctrl"],
    [225, "Left Shift"],
    [226, "Left Alt"],
    [227, "Left Command / Win"],
    [228, "Right Ctrl"],
    [229, "Right Shift"],
    [230, "Right Alt"],
    [231, "Right Command / Win"],
  ].map(([code, label]) => ({ code: Number(code), label: String(label) })),
  ...Array.from({ length: 12 }, (_, i) => ({
    code: 58 + i,
    label: `F${i + 1}`,
  })),
];
export const keyLabel = (code: number) =>
  keyChoices.find((k) => k.code === code)?.label ??
  `0x${code.toString(16).padStart(4, "0").toUpperCase()}`;
export interface HidReport {
  reportId: number;
  items: { reportSize: number; reportCount: number }[];
}
export interface ConfigHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: Uint8Array): Promise<void>;
}
const activeConnections = new WeakSet<ConfigHid>();
export class KeychronSession {
  readonly variant;
  readonly keys: KeyPosition[];
  protocol = 0;
  layers = 0;
  private disposed = false;
  private ownsConnection = false;
  private opening = false;
  private closing: Promise<void> | null = null;
  private releaseConnection() {
    if (!this.ownsConnection || this.opening || this.closing) return;
    const finish = () => {
      activeConnections.delete(this.device);
      this.ownsConnection = false;
    };
    if (!this.device.opened) {
      finish();
      return;
    }
    this.closing = this.device
      .close()
      .catch(() => {})
      .finally(finish);
  }
  private busy = false;
  private pending: {
    packet: Uint8Array;
    prefix: number;
    resolve: (data: Uint8Array) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  constructor(
    private device: ConfigHid,
    private timeout = 1500,
  ) {
    const variant = k3Variant(device);
    if (!variant)
      throw new Error(
        "This device is not a supported K3 Pro USB variant. Use a K3 Pro in Cable mode; a standard K3 does not expose this configuration protocol.",
      );
    this.variant = variant;
    this.keys = layouts[variant.layout];
  }
  private input = (event: Event) => {
    const e = event as Event & { reportId: number; data: DataView };
    const pending = this.pending;
    if (!pending || e.reportId !== 0 || e.data.byteLength !== 32) return;
    const data = new Uint8Array(
      e.data.buffer,
      e.data.byteOffset,
      e.data.byteLength,
    ).slice();
    if (data[0] === 255) {
      this.fail(
        new Error("The firmware rejected this command. Reconnect to retry."),
      );
      return;
    }
    if (
      !pending.packet
        .slice(0, pending.prefix)
        .every((byte, i) => byte === data[i])
    )
      return;
    clearTimeout(pending.timer);
    this.pending = null;
    pending.resolve(data);
  };
  private fail(error: Error) {
    const pending = this.pending;
    this.pending = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.dispose();
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const p = this.pending;
    this.pending = null;
    if (p) {
      clearTimeout(p.timer);
      p.reject(new Error("Device connection closed."));
    }
    this.device.removeEventListener("inputreport", this.input);
    this.releaseConnection();
  }
  private request(bytes: number[], prefix = 1): Promise<Uint8Array> {
    if (this.disposed || !this.device.opened)
      return Promise.reject(
        new Error("Reconnect the keyboard before continuing."),
      );
    if (this.pending)
      return Promise.reject(new Error("A device command is already running."));
    const packet = new Uint8Array(32);
    packet.set(bytes);
    return new Promise((resolve, reject) => {
      this.pending = {
        packet,
        prefix,
        resolve,
        reject,
        timer: setTimeout(
          () =>
            this.fail(
              new Error(
                "Keyboard did not respond. Close other configurators and reconnect in Cable mode.",
              ),
            ),
          this.timeout,
        ),
      };
      this.device
        .sendReport(0, packet)
        .catch(
          () =>
            this.pending?.packet === packet &&
            this.fail(
              new Error(
                "Could not communicate with the keyboard. Reconnect to retry.",
              ),
            ),
        );
    });
  }
  async connect() {
    const collection = this.device.collections.find(
      (c) => c.usagePage === 0xff60 && c.usage === 0x61,
    );
    const valid = (reports: HidReport[] | undefined) =>
      reports?.some(
        (r) =>
          r.reportId === 0 &&
          r.items.reduce((sum, i) => sum + i.reportCount * i.reportSize, 0) ===
            256,
      );
    if (
      !collection ||
      !valid(collection.inputReports) ||
      !valid(collection.outputReports)
    )
      throw new Error(
        "The VIA configuration interface is missing. Connect the keyboard by USB in Cable mode.",
      );
    if (this.disposed) throw new Error("Connection cancelled.");
    if (activeConnections.has(this.device) || this.device.opened)
      throw new Error(
        "The keyboard connection is busy. Wait for it to close before reconnecting.",
      );
    activeConnections.add(this.device);
    this.ownsConnection = true;
    this.opening = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const opened = this.device.open().finally(() => {
        this.opening = false;
        if (this.disposed) this.releaseConnection();
      });
      await Promise.race([
        opened,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  "Opening the keyboard timed out. Reconnect and reload settings.",
                ),
              ),
            this.timeout,
          );
        }),
      ]);
      if (this.disposed) throw new Error("Connection cancelled.");
    } catch (error) {
      this.dispose();
      throw error;
    } finally {
      clearTimeout(timer);
    }
    this.device.addEventListener("inputreport", this.input);
    try {
      const version = await this.request([1]);
      this.protocol = version[1] * 256 + version[2];
      if (![10, 12].includes(this.protocol))
        throw new Error(
          `VIA protocol ${this.protocol} has not been validated for this driver.`,
        );
      const count = await this.request([17]);
      this.layers = count[1];
      if (this.layers !== 4)
        throw new Error(
          "Unexpected keymap layout. This firmware is not supported yet.",
        );
    } catch (e) {
      this.dispose();
      throw e;
    }
  }
  private validate(layer: number, row?: number, col?: number) {
    if (
      !this.protocol ||
      !Number.isInteger(layer) ||
      layer < 0 ||
      layer >= this.layers
    )
      throw new Error("Invalid layer.");
    if (
      row !== undefined &&
      !this.keys.some((k) => k.row === row && k.col === col)
    )
      throw new Error("Invalid key position.");
  }
  private async exclusive<T>(action: () => Promise<T>) {
    if (this.busy) throw new Error("Wait for the current operation to finish.");
    this.busy = true;
    try {
      return await action();
    } finally {
      this.busy = false;
    }
  }
  private async readKey(layer: number, row: number, col: number) {
    const response = await this.request([4, layer, row, col], 4);
    return response[4] * 256 + response[5];
  }
  readLayer(layer: number) {
    this.validate(layer);
    return this.exclusive(async () => {
      const values: number[] = [];
      for (const k of this.keys)
        values.push(await this.readKey(layer, k.row, k.col));
      return values;
    });
  }
  setKey(
    layer: number,
    row: number,
    col: number,
    expected: number,
    code: number,
  ) {
    this.validate(layer, row, col);
    if (!keyChoices.some((k) => k.code === code))
      throw new Error("Choose a supported key assignment.");
    return this.exclusive(async () => {
      if ((await this.readKey(layer, row, col)) !== expected)
        throw new Error(
          "This key changed on the device. Reload the layout before applying.",
        );
      let actual: number;
      try {
        await this.request([5, layer, row, col, code >> 8, code & 255], 6);
        actual = await this.readKey(layer, row, col);
      } catch {
        this.dispose();
        throw new Error(
          "The write could not be verified. The assignment may already have changed on the keyboard. Reconnect and reload settings before retrying.",
        );
      }
      if (actual !== code)
        throw new Error(
          "The keyboard did not confirm the new assignment. Reload its layout.",
        );
      return actual;
    });
  }
}
