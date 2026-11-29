import type { BrowserHidDevice } from "../browser";

/**
 * Headsets described the way HeadsetControl describes them
 * (github.com/Sapd/HeadsetControl, lib/devices/*.hpp and
 * protocols/steelseries_protocol.hpp, master bfe7376, read 2026-11-30).
 * Bytes are copied as data, not code. Not checked on these physical
 * headsets by BROKE (the Arctis Nova 5 has its own, physically checked
 * driver in arctis.ts).
 *
 * A command is written as hidapi does: [report id, data…]; replies are
 * indexed the same way (report id first when it is not 0), so the byte
 * positions below match the HeadsetControl source exactly.
 */
export interface HeadsetHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}
type Bytes = number[];
export type HeadsetSpec = {
  key: string;
  name: string;
  vendorId: number;
  productIds: number[];
  /** Interface: usage page and usage, or the output report id it takes. */
  match: { usagePage?: number; usage?: number; reportId?: number };
  /** Battery read: request, then pick bytes from the reply. */
  battery?: (pid: number) => {
    request: Bytes;
    parse: (
      r: number[],
    ) => { percent: number | null; charging: boolean } | "offline";
  };
  chatmix?: {
    request: Bytes;
    parse: (r: number[]) => { game: number; chat: number };
  };
  /** Write-only settings (the headsets never report them back). */
  sidetone?: {
    steps: number;
    commands: (step: number, pid: number) => Bytes[];
  };
  inactive?: { minutes: number[]; commands: (minutes: number) => Bytes[] };
  lights?: (on: boolean) => Bytes[];
  voicePrompts?: (on: boolean) => Bytes[];
};

const SS = 0x1038;
const legacySave: Bytes = [0x06, 0x09];
export const headsetSpecs: HeadsetSpec[] = [
  {
    key: "arctis7",
    name: "SteelSeries Arctis 7 / Pro",
    vendorId: SS,
    productIds: [0x1260, 0x12ad, 0x1252, 0x1280],
    match: { usagePage: 0xff43, usage: 0x0202 },
    battery: () => ({
      request: [0x06, 0x18],
      parse: (r) => ({ percent: Math.min(100, r[2]), charging: false }),
    }),
    chatmix: {
      request: [0x06, 0x24],
      // 0 = full volume, otherwise 191…255 (steelseries_arctis_7.hpp)
      parse: (r) => ({
        game: r[2] === 0 ? 100 : Math.round(((r[2] - 191) / 64) * 100),
        chat: r[3] === 0 ? 100 : Math.round(((r[3] - 191) / 64) * 100),
      }),
    },
    sidetone: {
      steps: 0x12,
      commands: (step) => [
        step ? [0x06, 0x35, 0x01, 0x00, step] : [0x06, 0x35],
        legacySave,
      ],
    },
    inactive: {
      minutes: [0, 5, 10, 15, 30, 60, 90],
      commands: (m) => [[0x06, 0x51, m], legacySave],
    },
    lights: (on) => [[0x06, 0x55, 0x01, on ? 0x02 : 0x00], legacySave],
  },
  {
    key: "arctis1",
    name: "SteelSeries Arctis 1 / 7X / 7P",
    vendorId: SS,
    productIds: [0x12b3, 0x12b6, 0x12d7, 0x12d5],
    match: { usagePage: 0xff43, usage: 0x0202 },
    battery: () => ({
      request: [0x06, 0x12],
      parse: (r) =>
        r[2] === 0x01
          ? "offline"
          : { percent: Math.min(100, r[3]), charging: false },
    }),
    sidetone: {
      steps: 0x12,
      commands: (step) => [
        step ? [0x06, 0x35, 0x01, 0x00, step] : [0x06, 0x35],
        legacySave,
      ],
    },
    inactive: {
      minutes: [0, 5, 10, 15, 30, 60, 90],
      commands: (m) => [[0x06, 0x53, m], legacySave],
    },
  },
  {
    key: "nova7",
    name: "SteelSeries Arctis Nova 7",
    vendorId: SS,
    productIds: [
      0x2202, 0x22a1, 0x227e, 0x2206, 0x2258, 0x229e, 0x22ad, 0x223a, 0x22a9,
      0x227a, 0x22a4, 0x22a5,
    ],
    match: { usagePage: 0xffc0, usage: 0x01 },
    battery: (pid) => ({
      request: [0x00, 0xb0],
      parse: (r) => {
        if (r[3] === 0x00) return "offline";
        // Older firmware reports 0–4, newer a percentage (nova_7.hpp).
        const discrete = [
          0x2202, 0x2206, 0x220a, 0x223a, 0x227a, 0x22a4,
        ].includes(pid);
        const percent = Math.min(100, discrete ? r[2] * 25 : r[2]);
        return { percent, charging: r[3] === 0x01 || r[3] === 0x02 };
      },
    }),
    chatmix: {
      request: [0x00, 0xb0],
      parse: (r) => ({ game: Math.min(100, r[4]), chat: Math.min(100, r[5]) }),
    },
    sidetone: {
      steps: 3,
      commands: (step, pid) =>
        pid === 0x227e
          ? [
              [0x00, 0x39, step],
              [0x00, 0x09],
            ]
          : [[0x00, 0x39, step]],
    },
    inactive: {
      minutes: [0, 5, 10, 15, 30, 60, 90],
      commands: (m) => [[0x00, 0xa3, m]],
    },
  },
  {
    key: "cloudAlphaWireless",
    name: "HyperX Cloud Alpha Wireless",
    vendorId: 0x03f0,
    productIds: [0x098d],
    match: { reportId: 0x21 },
    battery: () => ({
      request: [0x21, 0xbb, 0x0b],
      parse: (r) => ({ percent: Math.min(100, r[3]), charging: false }),
    }),
    sidetone: {
      steps: 128,
      commands: (level) =>
        level
          ? [
              [0x21, 0xbb, 0x10, 0x01],
              [0x21, 0xbb, 0x11, level],
            ]
          : [[0x21, 0xbb, 0x10, 0x00]],
    },
    inactive: {
      minutes: [0, 10, 20, 30, 60, 90, 120],
      commands: (m) => [[0x21, 0xbb, 0x12, m]],
    },
    voicePrompts: (on) => [[0x21, 0xbb, 0x13, on ? 0x01 : 0x00]],
  },
];

export const headsetSpecFor = (d: {
  vendorId: number | null;
  productId: number | null;
}) =>
  headsetSpecs.find(
    (s) =>
      s.vendorId === d.vendorId && s.productIds.includes(d.productId ?? -1),
  ) ?? null;

const collectionOf = (spec: HeadsetSpec, d: BrowserHidDevice) =>
  d.collections.find((c) =>
    spec.match.reportId !== undefined
      ? c.outputReports?.some((r) => r.reportId === spec.match.reportId)
      : c.usagePage === spec.match.usagePage && c.usage === spec.match.usage,
  );
/** The interface of a described headset that carries its commands. */
export const headsetInterface = (d: BrowserHidDevice) => {
  const spec = headsetSpecFor(d);
  return !!spec && !!collectionOf(spec, d);
};

export class HeadsetSession {
  readonly spec: HeadsetSpec;
  private pending: {
    prefix: Bytes;
    resolve: (r: number[]) => void;
    timer: ReturnType<typeof setTimeout>;
    reject: (e: Error) => void;
  } | null = null;
  constructor(
    private device: HeadsetHid,
    private timeout = 2000,
  ) {
    const spec = headsetSpecFor(device);
    if (!spec) throw new Error("This headset is not described in BROKE.");
    this.spec = spec;
  }
  /**
   * hidapi gives a numbered report with its id first, and report 0
   * without it; HeadsetControl's byte positions assume exactly that.
   */
  private input = (event: Event) => {
    const e = event as Event & { reportId: number; data: DataView };
    const p = this.pending;
    if (!p) return;
    const data = Array.from(
      new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength),
    );
    const reply = e.reportId ? [e.reportId, ...data] : data;
    // Report 0 replies echo the command byte (seen on a physical Nova 5);
    // numbered ones are matched by report id only, as HeadsetControl reads
    // the next report without checking an echo.
    const echo =
      p.prefix[0] === 0 ? p.prefix.slice(1, 2) : p.prefix.slice(0, 1);
    if (!echo.every((b, i) => reply[i] === b)) return;
    clearTimeout(p.timer);
    this.pending = null;
    p.resolve(reply);
  };
  private length(reportId: number) {
    const col = collectionOf(this.spec, this.device);
    const report = col?.outputReports?.find((r) => r.reportId === reportId);
    const bits = report?.items.reduce(
      (n, i) => n + i.reportSize * i.reportCount,
      0,
    );
    return bits ? bits / 8 : 64;
  }
  async open() {
    if (!collectionOf(this.spec, this.device))
      throw new Error("The headset's control interface is not available.");
    if (this.device.opened)
      throw new Error(
        "The headset connection is busy. Close the maker's app and try again.",
      );
    await this.device.open();
    this.device.addEventListener("inputreport", this.input);
  }
  async close() {
    this.device.removeEventListener("inputreport", this.input);
    await this.device.close().catch(() => {});
  }
  /** Write one command ([report id, data…]); data padded to the report size. */
  async write(cmd: Bytes) {
    const [id, ...data] = cmd;
    const packet = new Uint8Array(this.length(id));
    packet.set(data);
    await this.device.sendReport(id, packet);
  }
  /** Write a request; resolve with the reply that echoes it. */
  ask(cmd: Bytes) {
    return new Promise<number[]>((resolve, reject) => {
      this.pending = {
        prefix: cmd,
        resolve,
        reject,
        timer: setTimeout(() => {
          this.pending = null;
          reject(
            new Error(
              "The headset did not answer. Switch it on and try again.",
            ),
          );
        }, this.timeout),
      };
      this.write(cmd).catch((e) => {
        if (this.pending) clearTimeout(this.pending.timer);
        this.pending = null;
        reject(e instanceof Error ? e : new Error(String(e)));
      });
    });
  }
}

async function withHeadset<T>(
  device: HeadsetHid,
  run: (s: HeadsetSession) => Promise<T>,
) {
  const s = new HeadsetSession(device);
  await s.open();
  try {
    return await run(s);
  } finally {
    await s.close();
  }
}

export type HeadsetStatus = {
  battery: { percent: number | null; charging: boolean } | "offline" | null;
  chatmix: { game: number; chat: number } | null;
};
export function readHeadset(device: HeadsetHid) {
  return withHeadset(device, async (s): Promise<HeadsetStatus> => {
    const pid = device.productId;
    const b = s.spec.battery?.(pid);
    const battery = b ? b.parse(await s.ask(b.request)) : null;
    const chatmix =
      s.spec.chatmix && battery !== "offline"
        ? s.spec.chatmix.parse(await s.ask(s.spec.chatmix.request))
        : null;
    return { battery, chatmix };
  });
}
export type HeadsetSend =
  | { kind: "sidetone"; step: number }
  | { kind: "inactive"; minutes: number }
  | { kind: "lights"; on: boolean }
  | { kind: "voicePrompts"; on: boolean };
/** Send a write-only setting, each command once. */
export function sendHeadset(device: HeadsetHid, setting: HeadsetSend) {
  return withHeadset(device, async (s) => {
    const spec = s.spec;
    let commands: Bytes[];
    if (setting.kind === "sidetone") {
      if (!spec.sidetone) throw new Error("No sidetone on this headset.");
      if (
        !Number.isInteger(setting.step) ||
        setting.step < 0 ||
        setting.step > spec.sidetone.steps
      )
        throw new Error(`Sidetone is 0 to ${spec.sidetone.steps}.`);
      commands = spec.sidetone.commands(setting.step, device.productId);
    } else if (setting.kind === "inactive") {
      if (!spec.inactive?.minutes.includes(setting.minutes))
        throw new Error("Unsupported auto-off time.");
      commands = spec.inactive.commands(setting.minutes);
    } else if (setting.kind === "lights") {
      if (!spec.lights) throw new Error("No lights on this headset.");
      commands = spec.lights(setting.on);
    } else {
      if (!spec.voicePrompts)
        throw new Error("No voice prompts on this headset.");
      commands = spec.voicePrompts(setting.on);
    }
    for (const c of commands) await s.write(c);
    return commands;
  });
}
