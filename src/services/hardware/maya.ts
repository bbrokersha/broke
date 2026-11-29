import type { BrowserHidDevice } from "../browser";

// Independently implemented from the published Maya X exchanges.
// Sources, versions and exact packet layout: docs/MAYA_PROTOCOL.md.
export function isMayaX(device: {
  vendorId: number | null;
  productId: number | null;
}) {
  return (
    device.vendorId === 0x373e &&
    [0x001c, 0x001e].includes(device.productId ?? -1)
  );
}
export interface BatteryHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(id: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(id: number): Promise<DataView>;
}
export type BatteryReading = { percent: number; charging: boolean };
export function parseMayaBattery(data: DataView): BatteryReading | null {
  if (data.byteLength !== 64) return null;
  const header = [0xa1, 0, 2, 2, 0, 0x83];
  if (!header.every((byte, i) => data.getUint8(i) === byte)) return null;
  const charging = data.getUint8(6),
    percent = data.getUint8(7);
  if (charging > 1 || percent > 100) return null;
  return { percent, charging: charging === 1 };
}
const active = new WeakSet<BatteryHid>();
/** The 8K dongle relayed the command but no reply came back from the mouse. */
class RelaySilence extends Error {}
/**
 * Send a write once. Over the dongle its acknowledgement can be lost (0xA0)
 * even though the mouse applied it, so silence is not failure here: the
 * caller's readback snapshot decides. Any other error still stops the write.
 */
async function sendWrite(write: Promise<DataView>) {
  try {
    await write;
  } catch (error) {
    if (!(error instanceof RelaySilence)) throw error;
  }
}
// The DPI table reply states its own length: profile + count + 4 bytes per
// stage (seen on a physical MAYA X with one stage: 06). The count itself is
// validated by dpiSnapshot.
function dpiReplyLength(response: DataView) {
  return 2 + response.getUint8(7) * 4;
}
const queries = {
  battery: [0, 0x83, 2],
  profile: [0, 0x85, 1],
  polling: [1, 0x80, 2],
  setPolling: [1, 0, 2],
  dpiStages: [1, 0x81, 10],
  dpiActive: [1, 0x82, 2],
  setDpiActive: [1, 2, 2],
  setDpiValues: [1, 1, 26],
  buttons: [3, 0x80, 15],
  setButton: [3, 0, 6],
} as const;
type Query = keyof typeof queries;
type Read = (
  query: Query,
  profile?: number,
  rate?: number,
  values?: Uint8Array,
) => Promise<DataView>;
async function withMaya<T>(
  device: BatteryHid,
  signal: AbortSignal,
  run: (read: Read) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isMayaX(device))
    throw new Error("This mouse is not a supported MAYA X variant.");
  const candidates = device.collections.filter((c) =>
    c.featureReports?.some((r) => r.reportId === 0),
  );
  if (
    candidates.length !== 1 ||
    candidates[0].usagePage !== 0xffff ||
    candidates[0].usage !== 0 ||
    !candidates[0].featureReports?.some(
      (r) =>
        r.reportId === 0 &&
        r.items.reduce(
          (sum, item) => sum + item.reportSize * item.reportCount,
          0,
        ) === 512,
    )
  )
    throw new Error(
      "The MAYA X status interface is unavailable. Choose its vendor interface in the browser.",
    );
  if (active.has(device) || device.opened)
    throw new Error(
      "The mouse connection is busy. Close other configurators and reconnect before retrying.",
    );
  if (signal.aborted) throw new Error("Device check cancelled.");
  active.add(device);
  let cancelled = false,
    owned = false;
  let closing: Promise<void> | undefined;
  const close = () => {
    if (owned) closing ??= device.close().catch(() => {});
    return closing;
  };
  const check = () => {
    if (cancelled) throw new Error("Device check cancelled.");
  };
  let cancel = () => {};
  let timer: ReturnType<typeof setTimeout>;
  const stopped = new Promise<never>((_, reject) => {
    const stop = (message: string) => {
      cancelled = true;
      void close();
      reject(new Error(message));
    };
    cancel = () => stop("Device check cancelled.");
    signal.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(
      () =>
        stop(
          "The mouse did not respond. Wake it, close other configurators and reconnect to retry.",
        ),
      timeout,
    );
  });
  const operation = (async () => {
    try {
      await device.open();
      owned = true;
      check();
      const read: Read = async (query, profile, rate, values) => {
        check();
        const [page, command, length] = queries[query];
        const packet = new Uint8Array(64);
        packet.set([0, 0, 2, length, page, command]);
        if (page !== 0) {
          if (!Number.isInteger(profile) || profile! < 1 || profile! > 255)
            throw new Error("Invalid device profile.");
          packet[6] = profile!;
          if (query === "setPolling" || query === "setDpiActive")
            packet[7] = rate!;
          if (query === "dpiStages") packet[7] = 6;
          if (query === "setDpiValues") {
            packet[7] = rate!;
            packet.set(values!, 8);
          }
        }
        if (page === 3) {
          packet[7] = rate!;
          packet[9] = query === "buttons" ? 255 : 1;
          packet[10] = query === "buttons" ? 10 : 1;
          if (query === "setButton") packet[11] = values![0];
        }
        // 0xA0 echoes the command without data: the 8K dongle got no reply
        // from the mouse. On hardware the dongle answers this way while the
        // mouse is on its cable, and over the air it drops about one query
        // right after a write: waiting longer never brought that reply, but
        // sending the same query again did. Only queries (which change
        // nothing) are sent again; a write is sent exactly once.
        const write = query.startsWith("set");
        const sends = write || device.productId !== 0x001e ? 1 : 3;
        let relayOnly = false;
        for (let send = 0; send < sends; send++) {
          relayOnly = false;
          await device.sendFeatureReport(0, packet);
          for (let attempt = 0; attempt < 3; attempt++) {
            check();
            await new Promise((resolve) => setTimeout(resolve, 100));
            check();
            const response = await device.receiveFeatureReport(0);
            check();
            if (response.byteLength !== 64) continue;
            if (
              response.getUint8(4) !== page ||
              response.getUint8(5) !== command
            )
              continue;
            if (response.getUint8(0) === 0xa2)
              throw new Error(
                "This command is not supported by the mouse firmware.",
              );
            if (response.getUint8(0) === 0xa0) {
              relayOnly = true;
              continue;
            }
            if (
              ![
                0xa1,
                0,
                2,
                query === "buttons"
                  ? response.getUint8(3)
                  : query === "dpiStages"
                    ? dpiReplyLength(response)
                    : length,
                page,
                command,
              ].every((v, i) => response.getUint8(i) === v)
            )
              continue;
            if (
              ["polling", "dpiStages", "dpiActive"].includes(query) &&
              response.getUint8(6) !== profile
            )
              continue;
            if (page === 3) {
              if (
                response.getUint8(6) !== profile ||
                response.getUint8(7) !== rate ||
                response.getUint8(8) !== 0
              )
                continue;
              if (query === "buttons") {
                const count = response.getUint8(10);
                if (
                  count > 10 ||
                  ![15, 5 + count].includes(response.getUint8(3))
                )
                  continue;
              }
            }
            return response;
          }
          if (!relayOnly) break;
        }
        if (relayOnly && device.productId === 0x001e)
          throw new RelaySilence(
            "The 8K dongle got no reply from the mouse. Move the mouse to wake it and read again. If it is plugged in by cable, choose the cable connection (LAMZU MAYA X) instead.",
          );
        throw new Error(
          `No valid ${query === "battery" ? "battery" : "device"} reading. The mouse may be asleep or this firmware may be unsupported.`,
        );
      };
      return await run(read);
    } finally {
      await close();
      active.delete(device);
    }
  })();
  try {
    return await Promise.race([operation, stopped]);
  } finally {
    clearTimeout(timer!);
    signal.removeEventListener("abort", cancel);
  }
}

export function readMayaBattery(
  device: BatteryHid,
  signal: AbortSignal,
  timeout = 2500,
): Promise<BatteryReading> {
  return withMaya(
    device,
    signal,
    async (read) => {
      const reading = parseMayaBattery(await read("battery"));
      if (!reading)
        throw new Error(
          "No valid battery reading. The firmware returned an invalid value.",
        );
      return reading;
    },
    timeout,
  );
}
export type PollingReading = { profile: number; hertz: number };
export function mayaPollingOptions(device: {
  vendorId: number | null;
  productId: number | null;
}): readonly number[] {
  if (!isMayaX(device)) return [];
  return device.productId === 0x001c
    ? [125, 250, 500, 1000]
    : [500, 1000, 2000, 4000, 8000];
}
async function pollingSnapshot(
  read: Read,
  device: BatteryHid,
): Promise<PollingReading> {
  const profile = (await read("profile")).getUint8(6);
  if (profile === 0)
    throw new Error("The mouse did not report an active profile.");
  const rate = (await read("polling", profile)).getUint8(7);
  const rates: Record<number, number> = {
    8: 125,
    4: 250,
    2: 500,
    1: 1000,
    16: 1000,
    32: 2000,
    64: 4000,
    128: 8000,
  };
  const hertz = rates[rate];
  if (!mayaPollingOptions(device).includes(hertz))
    throw new Error("The mouse reported an unsupported polling-rate value.");
  if ((await read("profile")).getUint8(6) !== profile)
    throw new Error(
      "The active profile changed during the check. Read it again.",
    );
  return { profile, hertz };
}
export function readMayaPolling(
  device: BatteryHid,
  signal: AbortSignal,
  timeout = 2500,
): Promise<PollingReading> {
  return withMaya(
    device,
    signal,
    (read) => pollingSnapshot(read, device),
    timeout,
  );
}
export function applyMayaPolling(
  device: BatteryHid,
  expected: PollingReading,
  hertz: number,
  signal: AbortSignal,
  timeout = 5000,
): Promise<PollingReading> {
  if (!mayaPollingOptions(device).includes(hertz))
    return Promise.reject(
      new Error("This polling rate is unavailable for this connection."),
    );
  return withMaya(
    device,
    signal,
    async (read) => {
      const current = await pollingSnapshot(read, device);
      if (
        current.profile !== expected.profile ||
        current.hertz !== expected.hertz
      )
        throw new Error(
          "Mouse settings changed since the last reading. Read polling rate again before applying.",
        );
      if (hertz === current.hertz) return current;
      const codes: Record<number, number> = {
        125: 8,
        250: 4,
        500: 2,
        1000: 1,
        2000: 32,
        4000: 64,
        8000: 128,
      };
      try {
        // Exactly one write. Never retry an uncertain configuration change.
        await sendWrite(read("setPolling", current.profile, codes[hertz]));
        const result = await pollingSnapshot(read, device);
        if (result.profile !== current.profile || result.hertz !== hertz)
          throw new Error("Readback did not match.");
        return result;
      } catch {
        throw new Error(
          "The change could not be confirmed. The mouse may have changed; read polling rate again before retrying.",
        );
      }
    },
    timeout,
  );
}

export type DpiReading = {
  profile: number;
  active: number;
  stages: { x: number; y: number }[];
};
async function dpiSnapshot(read: Read): Promise<DpiReading> {
  const profile = (await read("profile")).getUint8(6);
  if (!profile) throw new Error("The mouse did not report an active profile.");
  const data = await read("dpiStages", profile);
  const count = data.getUint8(7);
  if (count < 1 || count > 6)
    throw new Error("The mouse returned an invalid DPI stage count.");
  const stages = Array.from({ length: count }, (_, i) => ({
    x: data.getUint16(8 + i * 4),
    y: data.getUint16(10 + i * 4),
  }));
  if (stages.some((stage) => !stage.x || !stage.y))
    throw new Error("The mouse returned an invalid DPI value.");
  const selected = (await read("dpiActive", profile)).getUint8(7);
  if (selected < 1 || selected > count)
    throw new Error("The active DPI stage is invalid.");
  if ((await read("profile")).getUint8(6) !== profile)
    throw new Error(
      "The active profile changed during the check. Read it again.",
    );
  return { profile, active: selected, stages };
}
export function readMayaDpi(
  device: BatteryHid,
  signal: AbortSignal,
  timeout = 3000,
): Promise<DpiReading> {
  return withMaya(device, signal, dpiSnapshot, timeout);
}
export function applyMayaDpiStage(
  device: BatteryHid,
  expected: DpiReading,
  stage: number,
  signal: AbortSignal,
  timeout = 5000,
): Promise<DpiReading> {
  if (
    !Number.isInteger(stage) ||
    stage < 1 ||
    stage > expected.stages.length ||
    stage > 6
  )
    return Promise.reject(new Error("Choose an existing DPI stage."));
  return withMaya(
    device,
    signal,
    async (read) => {
      const current = await dpiSnapshot(read);
      if (JSON.stringify(current) !== JSON.stringify(expected))
        throw new Error(
          "DPI settings changed since the last reading. Read DPI stages again before applying.",
        );
      if (current.active === stage) return current;
      try {
        await sendWrite(read("setDpiActive", current.profile, stage));
        const result = await dpiSnapshot(read);
        if (
          result.profile !== current.profile ||
          result.active !== stage ||
          JSON.stringify(result.stages) !== JSON.stringify(current.stages)
        )
          throw new Error("Readback did not match.");
        return result;
      } catch {
        throw new Error(
          "The DPI change could not be confirmed. Read DPI stages again before retrying.",
        );
      }
    },
    timeout,
  );
}

export function validMayaDpi(value: number): boolean {
  return (
    Number.isInteger(value) && value >= 50 && value <= 30000 && value % 50 === 0
  );
}
export function editableMayaDpi(reading: DpiReading): boolean {
  // Aurora's exact Maya X config exposes at most five editable presets.
  return (
    reading.stages.length >= 1 &&
    reading.stages.length <= 5 &&
    reading.stages.every(
      (stage) => validMayaDpi(stage.x) && validMayaDpi(stage.y),
    )
  );
}
export function applyMayaDpiValues(
  device: BatteryHid,
  expected: DpiReading,
  x: number,
  y: number,
  signal: AbortSignal,
  timeout = 5000,
): Promise<DpiReading> {
  if (!validMayaDpi(x) || !validMayaDpi(y))
    return Promise.reject(new Error("DPI must be 50–30,000 in steps of 50."));
  if (!editableMayaDpi(expected))
    return Promise.reject(
      new Error("This DPI table cannot be edited by this driver."),
    );
  return withMaya(
    device,
    signal,
    async (read) => {
      const current = await dpiSnapshot(read);
      if (JSON.stringify(current) !== JSON.stringify(expected))
        throw new Error(
          "DPI settings changed since the last reading. Read DPI stages again before applying.",
        );
      const index = current.active - 1;
      if (current.stages[index].x === x && current.stages[index].y === y)
        return current;
      const stages = current.stages.map((stage, i) =>
        i === index ? { x, y } : { ...stage },
      );
      const bytes = new Uint8Array(stages.length * 4);
      const view = new DataView(bytes.buffer);
      stages.forEach((stage, i) => {
        view.setUint16(i * 4, stage.x);
        view.setUint16(i * 4 + 2, stage.y);
      });
      try {
        await sendWrite(
          read("setDpiValues", current.profile, stages.length, bytes),
        );
        const result = await dpiSnapshot(read);
        if (
          result.profile !== current.profile ||
          result.active !== current.active ||
          JSON.stringify(result.stages) !== JSON.stringify(stages)
        )
          throw new Error("Readback did not match.");
        return result;
      } catch {
        throw new Error(
          "The DPI change could not be confirmed. The mouse may have changed; read DPI stages again before retrying.",
        );
      }
    },
    timeout,
  );
}

export const mayaButtons = [
  { id: 1, label: "Left button" },
  { id: 2, label: "Right button" },
  { id: 3, label: "Middle button" },
  { id: 4, label: "Back side button" },
  { id: 5, label: "Forward side button" },
] as const;
export const mayaButtonActions = [
  { code: 1, label: "Left click" },
  { code: 2, label: "Right click" },
  { code: 3, label: "Middle click" },
  { code: 4, label: "Back" },
  { code: 5, label: "Forward" },
  { code: 16, label: "Scroll up" },
  { code: 17, label: "Scroll down" },
] as const;
export type ButtonBinding = { button: number; type: number; data: number[] };
export type ButtonsReading = { profile: number; bindings: ButtonBinding[] };
export function mayaButtonAction(
  binding: ButtonBinding | undefined,
): number | null {
  if (!binding || binding.type !== 1 || binding.data.length !== 1) return null;
  return mayaButtonActions.some((action) => action.code === binding.data[0])
    ? binding.data[0]
    : null;
}
async function buttonsSnapshot(read: Read): Promise<ButtonsReading> {
  const profile = (await read("profile")).getUint8(6);
  if (!profile) throw new Error("The mouse did not report an active profile.");
  const bindings: ButtonBinding[] = [];
  for (const button of mayaButtons) {
    const reply = await read("buttons", profile, button.id);
    bindings.push({
      button: button.id,
      type: reply.getUint8(9),
      data: Array.from({ length: reply.getUint8(10) }, (_, i) =>
        reply.getUint8(11 + i),
      ),
    });
  }
  if ((await read("profile")).getUint8(6) !== profile)
    throw new Error(
      "The active profile changed during the check. Read it again.",
    );
  return { profile, bindings };
}
export function readMayaButtons(
  device: BatteryHid,
  signal: AbortSignal,
  timeout = 4000,
): Promise<ButtonsReading> {
  return withMaya(device, signal, buttonsSnapshot, timeout);
}
export function applyMayaButton(
  device: BatteryHid,
  expected: ButtonsReading,
  button: number,
  action: number,
  signal: AbortSignal,
  timeout = 6000,
): Promise<ButtonsReading> {
  if (
    ![2, 3, 4, 5].includes(button) ||
    !mayaButtonActions.some((a) => a.code === action)
  )
    return Promise.reject(
      new Error("Choose a supported action for a secondary mouse button."),
    );
  if (
    mayaButtonAction(expected.bindings.find((b) => b.button === 1)) !== 1 ||
    mayaButtonAction(expected.bindings.find((b) => b.button === button)) ===
      null
  )
    return Promise.reject(
      new Error(
        "Existing macros or unknown assignments are read-only. A standard left click must remain on the left button.",
      ),
    );
  return withMaya(
    device,
    signal,
    async (read) => {
      const current = await buttonsSnapshot(read);
      if (JSON.stringify(current) !== JSON.stringify(expected))
        throw new Error(
          "Button settings changed since the last reading. Read buttons again before applying.",
        );
      if (
        mayaButtonAction(current.bindings.find((b) => b.button === button)) ===
        action
      )
        return current;
      const bindings = current.bindings.map((b) =>
        b.button === button ? { button, type: 1, data: [action] } : b,
      );
      try {
        await sendWrite(
          read("setButton", current.profile, button, Uint8Array.of(action)),
        );
        const result = await buttonsSnapshot(read);
        if (
          result.profile !== current.profile ||
          JSON.stringify(result.bindings) !== JSON.stringify(bindings)
        )
          throw new Error("Readback did not match.");
        return result;
      } catch {
        throw new Error(
          "The button change could not be confirmed. The mouse may have changed; read buttons again before retrying.",
        );
      }
    },
    timeout,
  );
}
