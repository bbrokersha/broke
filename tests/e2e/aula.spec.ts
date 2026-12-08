import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("an AULA F75 opens as a keyboard; effect and brightness are changed and read back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const st = { page: new Uint8Array(128), writes: 0 };
    st.page[10] = 1; // Fixed on, slot 0
    st.page[0x3a] = 6;
    st.page[0x3b] = 0x27;
    st.page[0x3a + 2] = 3; // Respire keeps its own brightness
    st.page[0x7e] = 0x5a;
    st.page[0x7f] = 0xa5;
    let reply = new Uint8Array(519);
    const k: any = {
      vendorId: 0x258a,
      productId: 0x010c,
      productName: "USB DEVICE",
      opened: false,
      collections: [
        {
          usagePage: 0xff00,
          usage: 1,
          featureReports: [
            { reportId: 6, items: [{ reportSize: 8, reportCount: 519 }] },
          ],
        },
      ],
      async open() {
        k.opened = true;
      },
      async close() {
        k.opened = false;
      },
      async sendFeatureReport(_id: number, p: Uint8Array) {
        reply = new Uint8Array(519);
        reply.set(p.subarray(0, 7));
        if (p[0] === 0x82) reply.set([3, 0, 0, 0, 0, 0xcd], 7);
        if (p[0] === 0x84) reply.set(st.page, 7);
        if (p[0] === 0x04) {
          st.page = p.slice(7, 7 + 128);
          st.writes++;
        }
      },
      async receiveFeatureReport(id: number) {
        return new DataView(Uint8Array.from([id, ...reply]).buffer);
      },
    };
    (window as any).kbd = st;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [k]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#keyboard$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Keyboard controls" });
  await expect(panel.getByRole("heading", { name: "AULA F75" })).toBeVisible({
    timeout: 15000,
  });
  await expect(panel.getByRole("region", { name: "Brightness" })).toContainText(
    "6 / 9",
  );
  expect(await page.evaluate(() => (window as any).kbd.writes)).toBe(0);

  const effect = panel.getByRole("region", { name: "Lighting effect" });
  await effect.getByRole("radio", { name: "Respire" }).click();
  await effect.getByRole("button", { name: "Apply lighting effect" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Lighting effect applied and read back",
    { timeout: 15000 },
  );
  const bright = panel.getByRole("region", { name: "Brightness" });
  await expect(bright).toContainText("3 / 9");
  await bright.getByRole("slider", { name: "Brightness" }).fill("8");
  await bright.getByRole("button", { name: "Apply brightness" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Brightness applied and read back",
    { timeout: 15000 },
  );
  const st = await page.evaluate(() => {
    const s = (window as any).kbd;
    return { writes: s.writes, page: Array.from(s.page as Uint8Array) };
  });
  expect(st.writes).toBe(2);
  expect(st.page[10]).toBe(3);
  expect(st.page[0x3a + 2]).toBe(8);
  expect(st.page[0x3a]).toBe(6);
  await expect(
    page.getByRole("region", { name: "SinoWealth controls" }),
  ).toHaveCount(0);
  await panel.screenshot({ path: "outputs/broke-aula-f75-panel.png" });
});

test("an AULA MINI 60 HE PRO sets actuation and rapid trigger on every key and reads them back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const blocks: Record<number, Uint8Array> = {
      16: new Uint8Array(56),
      17: new Uint8Array(64),
      19: Uint8Array.from([
        12, 255, 255, 255, 255, 0, 0, 0, 0, 5, 3, 0, 0, 0, 0xaa, 0x55,
      ]),
      23: new Uint8Array(1008),
    };
    blocks[16].set([0x52, 1], 8);
    blocks[17][5] = 6;
    const st = { writes: [] as number[], blocks };
    const incoming = new Map<number, Uint8Array>();
    const k: any = Object.assign(new EventTarget(), {
      vendorId: 0x0c45,
      productId: 0x80b2,
      productName: "AULA MINI 60 HE PRO",
      opened: false,
      collections: [{ usagePage: 0xff68, usage: 0x61 }],
      async open() {
        k.opened = true;
      },
      async close() {
        k.opened = false;
      },
      async sendReport(_id: number, p: Uint8Array) {
        const [, cmd, length, lo, hi, , last] = p;
        const addr = lo | (hi << 8);
        const get = cmd < 32 ? cmd : cmd - 16;
        if (cmd >= 32) {
          const buf = incoming.get(cmd) ?? new Uint8Array(blocks[get].length);
          buf.set(p.subarray(8, 8 + length), addr);
          incoming.set(cmd, buf);
          if (last) {
            blocks[get] = buf;
            incoming.delete(cmd);
            st.writes.push(cmd);
          }
        }
        const r = new Uint8Array(32);
        r.set([0x55, cmd, length, lo, hi]);
        if (cmd < 32) r.set(blocks[get].subarray(addr, addr + length), 8);
        const e: any = new Event("inputreport");
        e.data = new DataView(r.buffer);
        setTimeout(() => k.dispatchEvent(e), 0);
      },
    });
    (window as any).kbd = st;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [k]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#keyboard$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Keyboard controls" });
  await expect(
    panel.getByRole("heading", { name: "AULA MINI 60 HE PRO" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText("firmware 1.52")).toBeVisible({
    timeout: 15000,
  });
  const act = panel.getByRole("region", { name: "Actuation point" });
  await expect(act).toContainText("Default, 1.50 mm");
  await expect(
    panel.getByRole("region", { name: "Polling rate" }),
  ).toContainText("4000 Hz");
  expect(await page.evaluate(() => (window as any).kbd.writes)).toEqual([]);

  await act.getByRole("slider", { name: "Actuation" }).fill("80");
  await act.getByRole("button", { name: "Apply actuation" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Actuation point applied and read back",
    { timeout: 15000 },
  );
  await expect(act).toContainText("0.80 mm");

  const rt = panel.getByRole("region", { name: "Rapid trigger" });
  await rt.getByRole("radio", { name: "On" }).click();
  await rt.getByRole("slider", { name: "Press sensitivity" }).fill("15");
  await rt.getByRole("slider", { name: "Release sensitivity" }).fill("20");
  await rt.getByRole("button", { name: "Apply rapid trigger" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Rapid trigger applied and read back",
    { timeout: 15000 },
  );
  const st = await page.evaluate(() => {
    const s = (window as any).kbd;
    return { writes: s.writes, rt: Array.from(s.blocks[23] as Uint8Array) };
  });
  expect(st.writes).toEqual([39, 39]);
  // Space (slot 83): axis 1, RT on, 0.80 mm, 0.15 / 0.20 mm.
  expect(st.rt.slice(83 * 8, 84 * 8)).toEqual([1, 2, 80, 0, 15, 0, 20, 0]);
  // A slot with no key stays untouched.
  expect(st.rt.slice(1 * 8, 2 * 8)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  await panel.screenshot({ path: "outputs/broke-aula-he-panel.png" });
});

test("an AULA HERO84 HE gets its own panel, not VIA; actuation, rapid trigger and the Windows key lock are changed and read back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const ids = [
      ...Array.from({ length: 77 }, (_, i) => i + 1),
      95,
      98,
      99,
      100,
      101,
      102,
      103,
    ];
    const size: Record<number, number> = {
      0x13: 5,
      0x19: 8,
      0x16: 8,
      0x15: 3,
      0x06: 5,
    };
    const keys: Record<number, Map<number, number[]>> = {
      0x13: new Map(ids.map((k) => [k, [0, 150, 1]])),
      0x19: new Map(ids.map((k) => [k, [0, 0, 0, 0, 0, 1]])),
      0x16: new Map(ids.map((k) => [k, [0, 0, 0, 0, 1, 0]])),
      0x15: new Map(ids.map((k) => [k, [8]])),
      0x06: new Map(ids.map((k) => [k, [0, 0, 0]])),
    };
    const zones: Record<number, number[]> = {
      17: [0],
      21: [0],
      23: [4],
      24: [0],
      25: [1],
      1: [1, 0, 255, 255, 255, 20, 2],
      6: [3, 0, 255, 255, 255, 4, 2],
    };
    // Actions per layer (03 / 83) and the macro store (05 / 85).
    const layers = [0, 1, 2].map(
      () => new Map(ids.map((k) => [k, k === 30 ? 0x1a : 0x04])),
    );
    const flash = new Array<number>(512).fill(0xff);
    // Advanced keys (12 / 92): key id -> type and the bytes after byte 5.
    const advanced = [0, 1, 2].map(
      () => new Map<number, { type: number; data: number[] }>(),
    );
    const st = {
      writes: [] as number[],
      toggles: [] as number[][],
      keys,
      layers,
      flash,
      advanced,
      names: [[255], [255], [255]] as number[][],
    };
    const check = (b: Uint8Array) => {
      let s = 9;
      for (let i = 0; i < 62; i++) s += b[i];
      return (0xff - (s & 0xff)) & 0xff;
    };
    const k: any = Object.assign(new EventTarget(), {
      vendorId: 0x372e,
      productId: 0x103e,
      productName: "HERO 84 HE",
      opened: false,
      collections: [{ usagePage: 0xff60, usage: 0x61 }],
      async open() {
        k.opened = true;
      },
      async close() {
        k.opened = false;
      },
      async sendReport(_id: number, p: Uint8Array) {
        const [cmd, zone, , , idx, length] = p;
        const body = Array.from(p.subarray(6, 6 + length));
        const r = new Uint8Array(63);
        r.set([cmd, zone, 0, 1, 0]);
        let out: number[] = [];
        if (cmd === 0x92) {
          const map = advanced[zone];
          if (length === 0)
            out = [...map.keys()].flatMap((q) => [q >> 8, q & 255]);
          else {
            const a = map.get((body[0] << 8) | body[1]);
            r[2] = a?.type ?? 0;
            out = a?.data ?? [];
          }
        } else if (cmd === 0x12) {
          const type = p[2];
          const raw = Array.from(p.subarray(6, 6 + (type === 2 ? 12 : length)));
          const map = advanced[zone];
          if (type === 0) map.delete((raw[0] << 8) | raw[1]);
          else if (type === 4)
            for (const at of [1, 3])
              map.set((raw[at] << 8) | raw[at + 1], { type, data: raw });
          else map.set((raw[0] << 8) | raw[1], { type, data: raw });
        } else if (cmd === 0x83)
          for (let i = 0; i < length; i += 2) {
            const a = layers[zone].get((body[i] << 8) | body[i + 1])!;
            out.push(body[i], body[i + 1], a >>> 24, (a >> 16) & 255);
            out.push((a >> 8) & 255, a & 255);
          }
        else if (cmd === 0x11)
          for (const k of ids) layers[zone].set(k, k === 30 ? 0x1a : 0x04);
        else if (cmd === 0x03)
          for (let i = 0; i < length; i += 6) {
            const [h, l, a, b, c, d] = body.slice(i, i + 6);
            layers[zone].set(
              (h << 8) | l,
              ((a << 24) | (b << 16) | (c << 8) | d) >>> 0,
            );
          }
        else if (cmd === 0x85) out = flash.slice(idx * 56, idx * 56 + length);
        else if (cmd === 0x05) {
          if (idx === 0) flash.fill(0xff);
          flash.splice(idx * 56, length, ...body);
        } else if (cmd === 0x82)
          out =
            zone === 1
              ? [0x11, 0, 0, 0, 0, 0x05]
              : zone === 2
                ? [0x22, 0x02]
                : [10];
        else if (cmd === 0x9a) out = st.names[zone];
        else if (cmd === 0x1a) st.names[zone] = body.slice(0, body[0] + 1);
        else if (cmd === 0x90) out = [0];
        else if (cmd === 0x84) out = zones[zone];
        else if (cmd === 0x04) {
          zones[zone] = body;
          st.toggles.push([zone, ...body]);
        } else if (cmd & 0x80) {
          for (let i = 0; i < length; i += 2)
            out.push(
              body[i],
              body[i + 1],
              ...keys[cmd & 0x7f].get((body[i] << 8) | body[i + 1])!,
            );
        } else {
          st.writes.push(cmd);
          for (let i = 0; i < length; i += size[cmd])
            keys[cmd].set(
              (body[i] << 8) | body[i + 1],
              body.slice(i + 2, i + size[cmd]),
            );
        }
        r[5] = out.length;
        r.set(out, 6);
        r[62] = check(r);
        const e: any = new Event("inputreport");
        e.reportId = 9;
        e.data = new DataView(r.buffer);
        setTimeout(() => k.dispatchEvent(e), 0);
      },
    });
    (window as any).kbd = st;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [k]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#keyboard$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Keyboard controls" });
  await expect(
    panel.getByRole("heading", { name: "AULA HERO84 HE" }),
  ).toBeVisible({ timeout: 15000 });
  const act = panel.getByRole("region", { name: "Actuation point" });
  await expect(act).toContainText("1.50 mm", { timeout: 15000 });
  await expect(
    panel.getByRole("region", { name: "Automatic calibration" }),
  ).toContainText("On");
  await expect(panel.getByRole("region", { name: "Debounce" })).toBeVisible();
  await expect(
    panel.getByRole("region", { name: "Response rate" }),
  ).toContainText("8000 Hz");
  await expect(page.getByRole("region", { name: "VIA keyboard" })).toHaveCount(
    0,
  );
  expect(await page.evaluate(() => (window as any).kbd.writes)).toEqual([]);

  await act.getByRole("slider", { name: "Actuation" }).fill("800");
  await act.getByRole("button", { name: "Apply actuation" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Actuation point applied and read back",
    { timeout: 15000 },
  );
  await expect(act).toContainText("0.80 mm");

  const rt = panel.getByRole("region", { name: "Rapid trigger" });
  await rt.getByRole("radio", { name: "Continuous" }).click();
  await rt.getByRole("radio", { name: "Separate" }).click();
  await rt.getByRole("slider", { name: "Press sensitivity" }).fill("150");
  await rt.getByRole("slider", { name: "Release sensitivity" }).fill("200");
  await rt.getByRole("button", { name: "Apply rapid trigger" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Rapid trigger applied and read back",
    { timeout: 15000 },
  );
  const st = await page.evaluate(() => {
    const s = (window as any).kbd;
    return {
      writes: s.writes,
      act: s.keys[0x13].get(103),
      rt: s.keys[0x19].get(1),
    };
  });
  // 8 actuation reports of 11 keys, 14 rapid trigger reports of 6 keys.
  expect(st.writes).toEqual([...Array(8).fill(0x13), ...Array(14).fill(0x19)]);
  expect(st.act).toEqual([0, 80, 1]);
  // Continuous mode, release 0.20 mm, press 0.15 mm.
  expect(st.rt).toEqual([2, 0, 20, 0, 15, 1]);

  // Individual settings: W, A, S, D only.
  await expect(panel.getByRole("region", { name: "Switch" })).toContainText(
    "Black King",
  );
  const map = panel.getByRole("group", { name: "HERO84 keys", exact: true });
  await panel.getByRole("radio", { name: "Individual settings" }).click();
  for (const key of ["W", "A", "S", "D"])
    await map.getByRole("button", { name: `Key ${key}`, exact: true }).click();
  await act.getByRole("slider", { name: "Actuation" }).fill("400");
  await act.getByRole("button", { name: "Apply actuation" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Actuation point applied and read back",
    { timeout: 15000 },
  );
  const wasd = await page.evaluate(() => {
    const s = (window as any).kbd;
    return [30, 43, 44, 45, 1].map((p) => s.keys[0x13].get(p));
  });
  expect(wasd).toEqual([
    [0, 40, 1],
    [0, 40, 1],
    [0, 40, 1],
    [0, 40, 1],
    [0, 80, 1],
  ]);

  const lock = panel.getByRole("region", { name: "Windows key lock" });
  await lock.getByRole("radio", { name: "Locked" }).click();
  await lock.getByRole("button", { name: "Apply windows key lock" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Windows key lock applied and read back",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).kbd.toggles)).toEqual([
    [21, 1],
  ]);

  // Key remap: W on the Fn layer mutes.
  const remap = panel.getByRole("region", { name: "Key remap" });
  await remap.getByRole("radio", { name: "Fn layer", exact: true }).click();
  await remap.getByRole("button", { name: "Remap Key W", exact: true }).click();
  await expect(remap.getByRole("combobox", { name: "Key action" })).toHaveValue(
    String(0x1a),
  );
  await remap
    .getByRole("combobox", { name: "Key action" })
    .selectOption({ label: "Mute" });
  await remap.getByRole("button", { name: "Apply key action" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "W on the Fn layer applied and read back",
    { timeout: 15000 },
  );
  const fnW = await page.evaluate(() =>
    [0, 1].map((l) => (window as any).kbd.layers[l].get(30)),
  );
  expect(fnW).toEqual([0x1a, 0x020000e2]);

  // Reset the Fn layer: W is W again.
  await remap.getByRole("button", { name: "Reset the Fn layer" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Fn layer reset applied and read back",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).kbd.layers[1].get(30))).toBe(
    0x1a,
  );
  await expect(remap.getByRole("combobox", { name: "Key action" })).toHaveValue(
    String(0x1a),
  );

  // Macros: a new one, renamed, stored, then played three times by W.
  const macros = panel.getByRole("region", { name: "Macros" });
  await expect(macros).toContainText("0 on the keyboard");
  await macros.getByRole("button", { name: "New macro" }).click();
  await macros.getByRole("textbox", { name: "Macro name" }).fill("Copy");
  await macros.getByRole("button", { name: "Apply macros" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Macros applied and read back",
    { timeout: 15000 },
  );
  await expect(macros).toContainText("1 on the keyboard");
  const stored = await page.evaluate(() =>
    (window as any).kbd.flash.slice(0, 17),
  );
  // One row [offset 4, length 13], "Copy", A pressed and released, 20 ms.
  expect(stored).toEqual([
    4, 0, 13, 0, 4, 67, 111, 112, 121, 0x00, 0, 20, 4, 0x80, 0, 20, 4,
  ]);
  await remap.getByRole("radio", { name: "Standard layer" }).click();
  await remap
    .getByRole("combobox", { name: "Key action" })
    .selectOption({ label: "Copy" });
  await remap.getByRole("spinbutton", { name: "Macro runs" }).fill("3");
  await remap.getByRole("button", { name: "Apply key action" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "W on the Standard layer applied and read back",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).kbd.layers[0].get(30))).toBe(
    0x03010300,
  );
  await expect(remap).toContainText("Copy (macro)");

  // Advanced keys: Caps is Left Ctrl when held, Esc when tapped.
  const adv = panel.getByRole("region", { name: "Advanced keys" });
  await adv
    .getByRole("button", { name: "Advanced Key Caps", exact: true })
    .click();
  await adv.getByRole("radio", { name: "Hold / tap (MT)" }).click();
  await adv
    .getByRole("combobox", { name: "When held" })
    .selectOption({ label: "Left Ctrl" });
  await adv
    .getByRole("combobox", { name: "When tapped" })
    .selectOption({ label: "Esc" });
  await adv.getByRole("button", { name: "Apply advanced key" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Advanced key on Caps on the Standard layer applied and read back",
    { timeout: 15000 },
  );
  expect(
    await page.evaluate(() => (window as any).kbd.advanced[0].get(42)),
  ).toEqual({ type: 2, data: [0, 42, 0, 1, 0, 0, 0, 0, 0, 0x29, 0, 200] });
  await expect(adv).toContainText("Hold Left Ctrl after 200 ms, tap Esc");

  // DKS on D: A tapped on the way down, Esc tapped at the bottom.
  await adv
    .getByRole("button", { name: "Advanced Key D", exact: true })
    .click();
  await adv.getByRole("radio", { name: "Dynamic keystroke (DKS)" }).click();
  await adv
    .getByRole("combobox", { name: "DKS slot 2", exact: true })
    .selectOption({ label: "Esc" });
  await adv
    .getByRole("combobox", { name: "DKS slot 2, Bottom out" })
    .selectOption({ label: "Tap" });
  await adv.screenshot({ path: "outputs/broke-aula-hero84-dks.png" });
  await adv.getByRole("button", { name: "Apply advanced key" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Advanced key on D on the Standard layer applied and read back",
    { timeout: 15000 },
  );
  await expect(adv).toContainText(
    "DKS 1.00 mm / 3.00 mm / 3.00 mm / 1.00 mm: A, Esc",
  );
  const dks = await page.evaluate(() =>
    [...(window as any).kbd.advanced[0].values()].find((a) => a.type === 3),
  );
  expect(dks.data.slice(2, 26)).toEqual([
    0, 100, 1, 44, 1, 44, 0, 100, 0, 0, 0, 4, 10, 0, 0, 0, 0, 0, 0, 0x29, 0, 10,
    0, 0,
  ]);

  // MPT on F: A at 0.50 mm, Esc at 1.00 mm.
  await adv
    .getByRole("button", { name: "Advanced Key F", exact: true })
    .click();
  await adv.getByRole("radio", { name: "Multi-point (MPT)" }).click();
  await adv
    .getByRole("combobox", { name: "MPT action 2" })
    .selectOption({ label: "Esc" });
  await adv.getByRole("button", { name: "Apply advanced key" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Advanced key on F on the Standard layer applied and read back",
    { timeout: 15000 },
  );
  await expect(adv).toContainText("MPT A at 0.50 mm, Esc at 1.00 mm");

  // Per-key colour: switch the key lighting, then paint Esc and W.
  await expect(
    panel.getByText("Pick Per-key Color in Key lighting"),
  ).toBeVisible();
  const lighting = panel.getByRole("region", { name: "Key lighting" });
  await lighting
    .getByRole("radio", { name: "Key lighting Per-key Color" })
    .click();
  await lighting.getByRole("button", { name: "Apply key lighting" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Key lighting applied and read back",
    { timeout: 15000 },
  );
  const colours = panel.getByRole("region", { name: "Key colours" });
  await expect(colours).toContainText("0 of 84 keys lit");
  await colours
    .getByRole("button", { name: "Colour Key Esc", exact: true })
    .click();
  await colours
    .getByRole("button", { name: "Colour Key W", exact: true })
    .click();
  await colours.getByLabel("Key colour").fill("#00ff80");
  await colours.getByRole("button", { name: "Apply key colour" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Key colours applied and read back",
    { timeout: 15000 },
  );
  expect(
    await page.evaluate(() =>
      [1, 30].map((p) => (window as any).kbd.keys[0x06].get(p)),
    ),
  ).toEqual([
    [0, 255, 128],
    [0, 255, 128],
  ]);
  await expect(colours).toContainText("2 of 84 keys lit");
  await colours.screenshot({ path: "outputs/broke-aula-hero84-colours.png" });

  // Firmware and profile names.
  await expect(panel.getByText("Firmware 0x0222")).toBeVisible();
  const names = panel.getByRole("region", { name: "Profile names" });
  await names.getByRole("radio", { name: "Name profile 2" }).click();
  await names.getByRole("textbox", { name: "Profile name" }).fill("Work");
  await names.getByRole("button", { name: "Apply profile name" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Profile 2 name applied and read back",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).kbd.names[1])).toEqual([
    4, 87, 111, 114, 107,
  ]);
  await expect(panel.getByRole("radio", { name: "2: Work" })).toBeVisible();
  await panel.screenshot({ path: "outputs/broke-aula-hero84-panel.png" });
});
