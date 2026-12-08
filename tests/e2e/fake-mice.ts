import type { Page } from "@playwright/test";

/**
 * Emulated WebHID mice shared by several specs. Each one joins
 * `window.fakeMice`, so a page can have more than one: the chooser grants
 * them all, as if the visitor picked every listed device.
 */

/**
 * A Dareu A950 PRO Mg receiver with the memory layout OpenMouse (7b3b657,
 * src/dareu/index.ts) reads: report 8, one checksum byte after each value,
 * replies as input reports. `window.dareuDelay` slows every reply.
 */
export async function fakeA950(page: Page) {
  await page.addInitScript(() => {
    const sum = (b: number[]) => {
      let s = 0;
      for (let i = 0; i < b.length - 1; i++) s += b[i];
      return (s < 55 ? 85 - s : 341 - s) & 255;
    };
    const seal = (b: number[]) => [...b, sum([...b, 0])];
    const mem = new Uint8Array(0x200);
    const one = (a: number, v: number) => mem.set(seal([v]), a);
    one(0, 1); // 1000 Hz
    one(2, 3); // three stages
    one(4, 1); // second active
    [15, 31, 63].forEach((id, i) => mem.set(seal([id, id, 0]), 12 + i * 4));
    one(76, 1);
    one(78, 127);
    one(80, 3);
    one(82, 1);
    one(173, 6);
    one(181, 1);
    one(183, 30);
    const writes: number[][] = [];
    const listeners = new Set<(e: unknown) => void>();
    const emit = (bytes: number[]) => {
      const d = new Uint8Array(16);
      d.set(bytes);
      for (const l of [...listeners])
        l({ reportId: 8, data: new DataView(d.buffer) });
    };
    const mouse: any = {
      vendorId: 0x260d,
      productId: 0x1114,
      productName: "2.4G Receiver",
      opened: false,
      collections: [
        { usagePage: 0xff05, usage: 0x00 },
        { usagePage: 0xff02, usage: 0x02 },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      addEventListener: (_: string, l: any) => listeners.add(l),
      removeEventListener: (_: string, l: any) => listeners.delete(l),
      async sendReport(_id: number, p: Uint8Array) {
        const [cmd, , hi, lo, len] = p;
        const at = (hi << 8) | lo;
        setTimeout(
          () => {
            if (cmd === 3) return emit([3, 0, 0, 0, 0, 1]);
            if (cmd === 4) return emit([4, 0, 0, 0, 0, 80, 0]);
            if (cmd === 18) return emit([18, 0, 0, 0, 0, 1, 0x23]);
            if (cmd === 8)
              return emit([8, 0, hi, lo, len, ...mem.slice(at, at + len)]);
            writes.push([at, ...p.slice(5, 5 + len)]);
            mem.set(p.slice(5, 5 + len), at);
            emit([7, 0, hi, lo, len]);
          },
          (window as any).dareuDelay ?? 0,
        );
      },
    };
    (window as any).dareu = { mem, writes };
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

/**
 * A Redragon Predator M612 with the Holtek memory map OpenMouse (7b3b657,
 * src/redragon/holtek.ts) documents: reads F2, writes F3 only between
 * F5 00 and F5 01, feature report 2.
 */
export async function fakeM612(page: Page) {
  await page.addInitScript(() => {
    const mem = new Uint8Array(0x500);
    mem.set([1, 0], 0x2c); // profile 2
    mem[0x102] = 1; // its active stage 2
    [0x0e, 0x1b, 0x35, 0x4f, 0x6a].forEach((v, i) =>
      mem.set([1, v, 0, v, 0], 0x104 + 6 * i),
    );
    mem.set([2, 0, 2, 0, 2, 0, 2, 0, 2, 0], 0x32); // 500 Hz everywhere
    const writes: number[][] = [];
    const outside: number[] = [];
    let session = false;
    let answer: number[] = [];
    const mouse: any = {
      vendorId: 0x04d9,
      productId: 0xfc61,
      productName: "Redragon",
      opened: false,
      collections: [
        {
          usagePage: 0xffa0,
          usage: 0x01,
          featureReports: [{ reportId: 2, items: [] }],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendFeatureReport(_id: number, p: Uint8Array) {
        const [cmd, lo, hi, len] = p;
        const at = lo | (hi << 8);
        if (cmd === 0xf2)
          answer = [
            ...[8, lo, 0x32 + hi, len, 0, 0xfa, 0xfa],
            ...mem.slice(at, at + len),
          ];
        else if (cmd === 0xf5) session = p[1] === 0;
        else if (cmd === 0xf3) {
          if (!session) outside.push(at);
          writes.push([at, ...p.slice(7, 7 + len)]);
          mem.set(p.slice(7, 7 + len), at);
        }
      },
      async receiveFeatureReport() {
        const d = new Uint8Array(15);
        d.set(answer);
        return new DataView(d.buffer);
      },
    };
    (window as any).redragon = { mem, writes, outside };
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

/**
 * A Redragon M690 PRO over the cable, as OpenMouse (7b3b657,
 * docs/redragon-m690-pro-testing.md) describes it: a command on report 5
 * picks the block report 8 answers; report-5 reads stall, as in Chrome.
 */
export async function fakeM690(page: Page) {
  await page.addInitScript(() => {
    const config = new Array(154).fill(0);
    config[0x09] = 0x13;
    config[0x0a] = 0x03; // 500 Hz
    config[0x0b] = 0x35; // stage 3 of 5
    [2, 4, 8, 0x0c, 0x18].forEach((v, i) => (config[0x0d + 2 * i] = v));
    config[0x45] = 2;
    config[0x48] = 0x40;
    config.splice(0x66, 3, 0xff, 0, 0);
    config[152] = 0xa5;
    const buttons = new Array(88).fill(0);
    [
      [0x11, 1],
      [0x11, 2],
      [0x11, 4],
      [0x11, 8],
      [0x11, 0x10],
      [0x41, 1],
      [0x41, 2],
      [0x31, 1, 0x32, 3],
    ].forEach((s, i) => buttons.splice(8 + 4 * i, s.length, ...s));
    const banks: Record<number, number[]> = {
      0x11: [8, 0x11, ...config.slice(2)],
      0x12: [8, 0x12, ...buttons.slice(2)],
    };
    const writes: number[][] = [];
    let selected = 0;
    const mouse: any = {
      vendorId: 0x258a,
      productId: 0x002e,
      productName: "M690-PRO",
      opened: false,
      collections: [
        {
          usagePage: 0xff00,
          usage: 0x01,
          featureReports: [
            { reportId: 5, items: [] },
            { reportId: 8, items: [] },
          ],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendFeatureReport(id: number, p: Uint8Array) {
        if (id === 5) return void (selected = p[0]);
        const full = [8, ...p];
        const length = full[3] + 8;
        writes.push(full.slice(0, 4));
        const kept = full.slice(0, length);
        kept[3] = banks[full[1]][3];
        banks[full[1]] = kept;
      },
      async receiveFeatureReport(id: number) {
        if (id !== 8) throw new Error("Failed to receive the feature report.");
        const d = new Uint8Array(520);
        d.set(banks[selected]);
        return new DataView(d.buffer);
      },
    };
    (window as any).m690 = { banks, writes };
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

/**
 * An Amkette XS Flow 2 Speed on its cable, as OpenMouse (7b3b657,
 * docs/amkette-xs-flow-testing.md) recorded it: a read of feature report 5
 * makes it send status on input report 4; commands go to feature report 6.
 */
export async function fakeXsSpeed(page: Page) {
  await page.addInitScript(() => {
    const status = [1, 2, 1, 100, 2, 0, 0, 1, 0x20];
    const frames: number[][] = [];
    const listeners = new Set<(e: unknown) => void>();
    const mouse: any = {
      vendorId: 0x04f3,
      productId: 0x026e,
      productName: "XS Speed",
      opened: false,
      collections: [{ usagePage: 0x0a, usage: 0x00 }],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      addEventListener: (_: string, l: any) => listeners.add(l),
      removeEventListener: (_: string, l: any) => listeners.delete(l),
      async sendFeatureReport(_id: number, p: Uint8Array) {
        frames.push([...p.slice(0, 8)]);
        if (p[0] === 4) status[2] = p[4];
        if (p[0] === 6) status[5] = p[5];
      },
      async receiveFeatureReport(id: number) {
        if (id === 5)
          setTimeout(() => {
            const d = new Uint8Array(status);
            for (const l of [...listeners])
              l({ reportId: 4, data: new DataView(d.buffer) });
          });
        return new DataView(Uint8Array.from([id, 1]).buffer);
      },
    };
    (window as any).xs = { status, frames };
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

/**
 * A Logitech G600 as libratbag (f77322f, driver-logitech-g600.c) reads it:
 * F0 holds profile and stage, F3–F5 the 154-byte profiles, all in the
 * vendor collection FF80. Writing the profile in use resets the stage.
 */
export async function fakeG600(page: Page) {
  await page.addInitScript(() => {
    const profile = (id: number) => {
      const p = new Array(154).fill(0);
      p[0] = id;
      p.splice(1, 5, 0, 0x40, 0xff, 0, 4);
      p[13] = 1;
      p.splice(14, 4, 24, 32, 64, 0);
      p.splice(31, 9, 1, 0, 0, 2, 0, 0, 3, 0, 0);
      return p;
    };
    const g6 = {
      profile: 0,
      stage: 0,
      profiles: [profile(0xf3), profile(0xf4), profile(0xf5)],
      sent: [] as [number, number[]][],
    };
    const mouse: any = {
      vendorId: 0x046d,
      productId: 0xc24a,
      productName: "G600 Gaming Mouse",
      opened: false,
      collections: [
        {
          usagePage: 0xff80,
          usage: 0x80,
          featureReports: [0xf0, 0xf3, 0xf4, 0xf5].map((reportId) => ({
            reportId,
          })),
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      addEventListener() {},
      removeEventListener() {},
      async sendFeatureReport(id: number, data: Uint8Array) {
        g6.sent.push([id, [...data]]);
        if (id === 0xf0) {
          if (data[0] & 0x80) g6.profile = (data[0] >> 4) & 7;
          if (data[0] & 0x40) g6.stage = (data[0] >> 1) & 3;
          return;
        }
        g6.profiles[id - 0xf3] = [id, ...data];
        if (id - 0xf3 === g6.profile) g6.stage = data[12] - 1;
      },
      async receiveFeatureReport(id: number) {
        const b =
          id === 0xf0
            ? [0xf0, (g6.profile << 4) | (g6.stage << 1), 0, 0]
            : g6.profiles[id - 0xf3];
        return new DataView(Uint8Array.from(b).buffer);
      },
    };
    (window as any).g6 = g6;
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

/**
 * A Logitech G500s on HID++ 1.0, as libratbag (f77322f, src/hidpp10.c)
 * talks to it: register 0x63 is the current resolution (raw × 50 on this
 * mouse), 0x64 the milliseconds between reports.
 */
export async function fakeG500s(page: Page) {
  await page.addInitScript(() => {
    const g5 = { raw: 16, interval: 2, sent: [] as [number, number[]][] };
    const mouse: any = Object.assign(new EventTarget(), {
      vendorId: 0x046d,
      productId: 0xc24e,
      productName: "G500s Laser Gaming Mouse",
      opened: false,
      collections: [
        {
          usagePage: 0xff00,
          usage: 1,
          outputReports: [{ reportId: 0x10 }, { reportId: 0x11 }],
        },
      ],
      async open() {
        mouse.opened = true;
      },
      async close() {
        mouse.opened = false;
      },
      async sendReport(id: number, p: Uint8Array) {
        g5.sent.push([id, [...p]]);
        const [idx, sub, reg, a] = p;
        const reply = (rid: number, bytes: number[]) => {
          const d = new Uint8Array(rid === 0x10 ? 6 : 19);
          d.set(bytes);
          setTimeout(() =>
            mouse.dispatchEvent(
              Object.assign(new Event("inputreport"), {
                reportId: rid,
                data: new DataView(d.buffer),
              }),
            ),
          );
        };
        if (reg === 0x63 && sub === 0x83)
          return reply(0x11, [idx, sub, reg, g5.raw, 0, g5.raw, 0]);
        if (reg === 0x63 && sub === 0x82) {
          g5.raw = a;
          return reply(0x11, [idx, sub, reg]);
        }
        if (reg === 0x64 && sub === 0x81)
          return reply(0x10, [idx, sub, reg, g5.interval]);
        reply(0x10, [idx, 0x8f, sub, reg, 0x02]);
      },
    });
    (window as any).g5 = g5;
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

/**
 * A Corsair M65 RGB on the NXP protocol, as ckb-next (e22eaf2, dpi.c) and
 * OpenRGB talk to it: 64-byte frames without a report id, answered with an
 * input report that repeats the request's first four bytes.
 */
export async function fakeM65(page: Page) {
  await page.addInitScript(() => {
    const m65 = {
      mask: 0b000111,
      stage: 1,
      lift: 2,
      snap: 0,
      stages: [400, 800, 1600, 3200, 6400, 8200].map((dpi) => ({
        dpi,
        y: dpi,
        color: [255, 255, 255],
      })),
      sets: [] as number[][],
    };
    const mouse: any = Object.assign(new EventTarget(), {
      vendorId: 0x1b1c,
      productId: 0x1b12,
      productName: "M65 RGB Gaming Mouse",
      opened: false,
      collections: [
        {
          usagePage: 0xffc2,
          usage: 4,
          outputReports: [{ reportId: 0 }],
          featureReports: [{ reportId: 0 }],
        },
      ],
      async open() {
        mouse.opened = true;
      },
      async close() {
        mouse.opened = false;
      },
      async sendReport(_id: number, p: Uint8Array) {
        const q = [...p];
        const d = new Uint8Array(64);
        const reply = () =>
          setTimeout(() =>
            mouse.dispatchEvent(
              Object.assign(new Event("inputreport"), {
                reportId: 0,
                data: new DataView(d.buffer),
              }),
            ),
          );
        const sub = q[2];
        const isStage = sub >= 0xd0 && sub < 0xd6;
        if (q[0] === 0x0e && q[1] === 0x01) {
          d.set([0x0e, 0x01]);
          d[0x14] = 0xc1;
          return reply();
        }
        if (q[0] === 0x0e && q[1] === 0x13) {
          d.set(q.slice(0, 4));
          if (isStage) {
            const s = m65.stages[sub & 0x0f];
            d.set(
              [s.dpi & 0xff, s.dpi >> 8, s.y & 0xff, s.y >> 8, ...s.color],
              5,
            );
          } else
            d[4] =
              sub === 0x05
                ? m65.mask
                : sub === 0x02
                  ? m65.stage
                  : sub === 0x03
                    ? m65.lift
                    : m65.snap;
          return reply();
        }
        if (q[0] === 0x07 && q[1] === 0x13) {
          m65.sets.push(q.slice(0, 12));
          if (isStage)
            m65.stages[sub & 0x0f] = {
              dpi: q[5] | (q[6] << 8),
              y: q[7] | (q[8] << 8),
              color: q.slice(9, 12),
            };
          if (sub === 0x05) m65.mask = q[4];
          if (sub === 0x02) m65.stage = q[4];
          if (sub === 0x03) m65.lift = q[4];
          if (sub === 0x04) m65.snap = q[4];
        }
      },
    });
    (window as any).m65 = m65;
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

/**
 * A Corsair NIGHTSWORD RGB as OpenMouse recorded it (9ad3834,
 * captures/corsair-nightsword): two interfaces, of which only the usage-4
 * FFC2 collection answers, and only through feature reports. GET replies
 * carry DPI big-endian, SET takes it little-endian, a SET gets no reply.
 */
export async function fakeNightsword(page: Page) {
  await page.addInitScript(() => {
    const ns = {
      mask: 0x0f,
      stage: 2,
      lift: 5,
      snap: 0,
      stages: [400, 800, 2400, 5700, 0, 0].map((dpi, i) => ({
        dpi,
        y: dpi,
        color: i === 0 ? [255, 255, 0] : i < 4 ? [0, 191, 255] : [0, 0, 0],
      })),
      sets: [] as number[][],
      last: new Uint8Array(64),
    };
    const base = {
      vendorId: 0x1b1c,
      productId: 0x1b5c,
      productName: "CORSAIR NIGHTSWORD RGB Gaming Mouse",
      opened: false,
    };
    const config: any = Object.assign(new EventTarget(), base, {
      collections: [
        {
          usagePage: 0xffc2,
          usage: 4,
          inputReports: [{ reportId: 0 }],
          outputReports: [{ reportId: 0 }],
          featureReports: [{ reportId: 0 }],
        },
      ],
      async open() {
        config.opened = true;
      },
      async close() {
        config.opened = false;
      },
      async sendReport() {},
      async sendFeatureReport(_id: number, p: Uint8Array) {
        const q = [...p];
        const sub = q[2];
        const isStage = sub >= 0xd0 && sub < 0xd6;
        if (q[0] === 0x07) {
          ns.sets.push(q.slice(0, 12));
          if (q[3] !== 0) return;
          if (isStage && ns.mask & (1 << (sub & 0x0f)))
            ns.stages[sub & 0x0f] = {
              dpi: q[5] | (q[6] << 8),
              y: q[7] | (q[8] << 8),
              color: q.slice(9, 12),
            };
          if (sub === 0x05) ns.mask = q[4];
          if (sub === 0x02) ns.stage = q[4];
          if (sub === 0x03) ns.lift = q[4];
          if (sub === 0x04) ns.snap = q[4];
          return;
        }
        const d = new Uint8Array(64);
        const be = (v: number) => [v >> 8, v & 0xff];
        if (q[1] === 0x01)
          d.set([
            0x0e, 1, 0, 0, 1, 1, 0, 1, 0x41, 3, 8, 3, 0x1c, 0x1b, 0x5c, 0x1b, 1,
          ]);
        else if (q[1] === 0x13) {
          d.set(q.slice(0, 4));
          if (q[3] === 0) {
            if (isStage) {
              const s = ns.stages[sub & 0x0f];
              d.set([...be(s.dpi), ...be(s.y), ...s.color], 5);
            } else if (sub === 0x02) {
              const s = ns.stages[ns.stage];
              d.set([ns.stage, ...be(s.dpi), ...be(s.y)], 4);
            } else
              d[4] = sub === 0x05 ? ns.mask : sub === 0x03 ? ns.lift : ns.snap;
          }
        }
        ns.last = d;
      },
      async receiveFeatureReport() {
        return new DataView(ns.last.slice().buffer);
      },
    });
    // The mouse interface: an FFC2 collection with one input report that
    // never answers; a write to it fails the way Chrome fails it.
    const mi0: any = Object.assign(new EventTarget(), base, {
      collections: [
        { usagePage: 0xffc2, usage: 3, inputReports: [{ reportId: 14 }] },
      ],
      async open() {
        mi0.opened = true;
      },
      async close() {
        mi0.opened = false;
      },
      async sendReport() {
        throw new Error("NotAllowedError: Failed to write the report.");
      },
      async sendFeatureReport() {
        throw new Error("NotAllowedError: Failed to write the feature report.");
      },
      async receiveFeatureReport() {
        throw new Error("NotAllowedError");
      },
    });
    (window as any).ns = ns;
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mi0, config);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

/**
 * An MCHOSE A7 V2 Ultra+ by cable, as OpenMouse recorded it (7b3b657,
 * docs/mchose-protocol.md): feature reports 0x11 (20 bytes) and 0x12 (64),
 * every byte inverted both ways; 0x57 writes the configuration back whole.
 */
export async function fakeMchoseV2(page: Page) {
  await page.addInitScript(() => {
    const a7 = {
      config: [
        0x00,
        0x30,
        0x20,
        0x00,
        0x40,
        0x06,
        0x20,
        0x03,
        0x40,
        0x06,
        0x80,
        0x0c,
        0x00,
        0x19,
        0x10,
        0xa4,
        0x02,
        0x80,
        0x08,
        0x03,
        ...Array.from({ length: 43 }, (_, i) => (i * 7 + 3) & 0xff),
      ],
      writes: [] as number[][],
      buffer: [] as number[],
    };
    const report = (reportId: number, n: number) => ({
      reportId,
      items: [{ reportSize: 8, reportCount: n }],
    });
    const mouse: any = Object.assign(new EventTarget(), {
      vendorId: 0x3837,
      productId: 0x4021,
      productName: "MCHOSE A7 V2 Ultra+",
      opened: false,
      collections: [
        {
          usagePage: 0xff01,
          usage: 0x0001,
          featureReports: [report(0x11, 20), report(0x12, 64)],
        },
      ],
      async open() {
        mouse.opened = true;
      },
      async close() {
        mouse.opened = false;
      },
      async sendFeatureReport(_id: number, data: Uint8Array) {
        const t = [...data].map((b) => b ^ 0xff);
        const reply = (p: number[]) =>
          (a7.buffer = [t[0], ...p].map((b) => b ^ 0xff));
        if (t[0] === 0x57) {
          a7.writes.push(t.slice(0, 21));
          a7.config = t.slice(1, 64);
        } else if (t[0] === 0x04)
          reply([8, ...[..."5.46.2.4"].map((c) => c.charCodeAt(0))]);
        else if (t[0] === 0x06)
          reply([0x37, 0x38, 0x21, 0x40, 4, 2, 46, 5, 0x10, 64, 1]);
        else if (t[0] === 0x67) reply(a7.config);
      },
      async receiveFeatureReport(id: number) {
        const d = [id, ...a7.buffer];
        while (d.length < (id === 0x11 ? 21 : 65)) d.push(0xff);
        return new DataView(new Uint8Array(d).buffer);
      },
    });
    (window as any).a7 = a7;
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

/**
 * MCHOSE A5 Pro Max on its 1K receiver (2023:F013), first generation, as
 * OpenMouse describes it (7b3b657): one 64-byte feature report on the 0xFFFF
 * collection, replies with the report id in front, each one late by a read.
 */
export async function fakeMchoseA5(page: Page) {
  await page.addInitScript(() => {
    const a5 = {
      profile: 1,
      polling: 1,
      table: [400, 800, 1600, 3200],
      active: 2,
      lod: 1,
      toggles: { 4: 0, 9: 1, 10: 0 } as Record<number, number>,
      debounce: 4,
      sleep: 600,
      writes: [] as number[][],
      reply: [] as number[],
      late: 0,
    };
    const mouse: any = Object.assign(new EventTarget(), {
      vendorId: 0x2023,
      productId: 0xf013,
      productName: "2.4G Wireless Receiver",
      opened: false,
      collections: [
        { usagePage: 0x0001, usage: 0x0002 },
        {
          usagePage: 0xffff,
          usage: 0x0001,
          featureReports: [
            { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
          ],
        },
      ],
      async open() {
        mouse.opened = true;
      },
      async close() {
        mouse.opened = false;
      },
      async sendFeatureReport(_id: number, data: Uint8Array) {
        const r = [...data];
        const [, , , length, pg, cmd] = r;
        const d = r.slice(6);
        const key = (pg << 8) | cmd;
        if (!(cmd & 0x80)) a5.writes.push(r.slice(0, 12));
        if (key === 0x0100) a5.polling = d[0];
        if (key === 0x0101)
          a5.table = Array.from(
            { length: d[1] },
            (_, i) => (d[2 + i * 4] << 8) | d[3 + i * 4],
          );
        if (key === 0x0102) a5.active = d[1];
        if (key === 0x0108) a5.lod = d[0];
        if ([0x0104, 0x0109, 0x010a].includes(key)) a5.toggles[cmd] = d[0];
        if (key === 0x0008) a5.debounce = d[1];
        if (key === 0x0007) a5.sleep = (d[0] << 8) | d[1];
        const out = [0xa1, 0, 2, length, pg, cmd];
        if (key === 0x0081) out.push(1, 2, 3, 0);
        if (key === 0x0083) out.push(0, 71);
        if (key === 0x0085) out.push(a5.profile);
        if (key === 0x0087) out.push(a5.sleep >> 8, a5.sleep & 255);
        if (key === 0x0088) out.push(d[0], a5.debounce);
        if (key === 0x0180) out.push(a5.polling);
        if (key === 0x0181) {
          out.push(d[0], a5.table.length);
          for (const v of a5.table) out.push(v >> 8, v & 255, v >> 8, v & 255);
        }
        if (key === 0x0182) out.push(d[0], a5.active);
        if (key === 0x0188) out.push(a5.lod);
        if ([0x0184, 0x0189, 0x018a].includes(key))
          out.push(a5.toggles[cmd & 0x7f]);
        a5.reply = out;
        a5.late = 1;
      },
      async receiveFeatureReport(id: number) {
        const body = a5.late-- > 0 ? [0xa0] : a5.reply;
        const d = [id, ...body];
        while (d.length < 65) d.push(0);
        return new DataView(new Uint8Array(d).buffer);
      },
    });
    (window as any).a5 = a5;
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}
