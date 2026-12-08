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
