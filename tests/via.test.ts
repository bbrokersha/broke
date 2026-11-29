import { expect, it } from "vitest";
import {
  ViaSession,
  viaKeyLabel,
  withVia,
  type ViaHid,
} from "@/services/hardware/via";
import {
  defaultKeys,
  fetchDefinition,
  parseDefinition,
  showIf,
  viaModelId,
} from "@/services/hardware/viaDefinitions";

const key = (row: number, col: number, x: number, extra = {}) => ({
  row,
  col,
  x,
  y: row,
  w: 1,
  h: 1,
  ...extra,
});
it("keeps the default layout: base keys and option 0, never decals", () => {
  const keys = defaultKeys({
    keys: [key(0, 0, 0), key(0, 1, 1, { d: true })],
    optionKeys: {
      "0": { "0": [key(0, 2, 2)], "1": [key(0, 3, 2)] },
      "1": { "0": [key(1, 0, 0)] },
    },
  });
  expect(keys.map((k) => `${k.row},${k.col}`)).toEqual(["0,0", "0,2", "1,0"]);
});
it("expands built-in menus to VIA channels and ignores them in v2", () => {
  const raw = {
    name: "Test 60",
    matrix: { rows: 2, cols: 3 },
    layouts: { keys: [key(0, 0, 0), key(1, 2, 2)] },
    menus: ["qmk_rgb_matrix", "qmk_audio"],
  };
  const v3 = parseDefinition(raw, "v3");
  expect(v3.menus.map((m) => m.label)).toEqual(["RGB lighting", "Audio"]);
  expect(
    v3.menus[0].controls.map((c) => [c.label, c.channel, c.id, c.type]),
  ).toEqual([
    ["Brightness", 3, 1, "range"],
    ["Effect", 3, 2, "dropdown"],
    ["Effect speed", 3, 3, "range"],
    ["Color", 3, 4, "color"],
  ]);
  expect(v3.menus[1].controls.map((c) => c.channel)).toEqual([4, 4]);
  expect(parseDefinition(raw, "v2").menus).toEqual([]);
});
it("evaluates showIf conditions and refuses anything that is not a comparison", () => {
  const v = { id_qmk_rgb_matrix_effect: 0 };
  expect(showIf("{id_qmk_rgb_matrix_effect} != 0", v)).toBe(false);
  expect(
    showIf("{id_qmk_rgb_matrix_effect} != 0", { id_qmk_rgb_matrix_effect: 4 }),
  ).toBe(true);
  expect(showIf("alert(1)", v)).toBe(true); // not run; control just shown
  expect(showIf(undefined, v)).toBe(true);
});
it("names keycodes it knows and shows the rest as numbers", () => {
  expect(viaKeyLabel(0x04, 12)).toBe("A");
  expect(viaKeyLabel(0x5221, 12)).toBe("MO(1)");
  expect(viaKeyLabel(0x5221, 10)).toBe("0x5221");
  expect(viaKeyLabel(0x7c77, 12)).toBe("0x7c77");
});

/** A QMK keyboard that answers like quantum/via.c. */
class Board extends EventTarget {
  vendorId = 0x1234;
  productId = 0x0001;
  productName = "Test 60";
  opened = false;
  rows = 6;
  cols = 17;
  layersCount = 4;
  keymap: number[];
  values = new Map<string, number[]>([
    ["3:1", [128]],
    ["3:2", [4]],
    ["3:3", [90]],
    ["3:4", [10, 200]],
  ]);
  saved: number[] = [];
  sent: number[][] = [];
  collections = [{ usagePage: 0xff60, usage: 0x61 }];
  constructor() {
    super();
    this.keymap = Array.from(
      { length: this.layersCount * this.rows * this.cols },
      (_, i) => 4 + (i % 26),
    );
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  reply(d: Uint8Array) {
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 0,
          data: new DataView(d.buffer),
        }),
      ),
    );
  }
  async sendReport(id: number, data: Uint8Array) {
    expect(id).toBe(0);
    expect(data.length).toBe(32);
    this.sent.push([...data]);
    const d = data.slice();
    const at = (l: number, r: number, c: number) =>
      (l * this.rows + r) * this.cols + c;
    switch (d[0]) {
      case 0x01:
        d.set([0, 12], 1);
        break;
      case 0x11:
        d[1] = this.layersCount;
        break;
      case 0x04: {
        const kc = this.keymap[at(d[1], d[2], d[3])];
        d.set([kc >> 8, kc & 0xff], 4);
        break;
      }
      case 0x05:
        this.keymap[at(d[1], d[2], d[3])] = (d[4] << 8) | d[5];
        break;
      case 0x12: {
        const offset = (d[1] << 8) | d[2];
        for (let i = 0; i < d[3]; i += 2) {
          const kc = this.keymap[(offset + i) / 2];
          d.set([kc >> 8, kc & 0xff], 4 + i);
        }
        break;
      }
      case 0x08:
        d.set(this.values.get(`${d[1]}:${d[2]}`) ?? [], 3);
        if (!this.values.has(`${d[1]}:${d[2]}`)) d[0] = 0xff;
        break;
      case 0x07:
        this.values.set(`${d[1]}:${d[2]}`, [...d.slice(3, 5)]);
        break;
      case 0x09:
        this.saved.push(d[1]);
        break;
      default:
        d[0] = 0xff;
    }
    this.reply(d);
  }
}
const hid = (b: Board) => b as unknown as ViaHid;
it("reads protocol, layers and a whole layer in 28-byte chunks", async () => {
  const board = new Board();
  await withVia(hid(board), async (s) => {
    expect(s.protocol).toBe(12);
    expect(s.layers).toBe(4);
    const layer = await s.readLayer(1, 6, 17);
    expect(layer).toHaveLength(102);
    expect(layer).toEqual(board.keymap.slice(102, 204));
  });
  const chunks = board.sent.filter((p) => p[0] === 0x12);
  expect(chunks).toHaveLength(Math.ceil(204 / 28));
  expect(chunks.every((p) => p[3] <= 28)).toBe(true);
  expect(board.opened).toBe(false);
});
it("sets a key once and confirms it by reading back", async () => {
  const board = new Board();
  await withVia(hid(board), async (s) => {
    const before = await s.readKey(0, 2, 3);
    expect(await s.setKey(0, 2, 3, before, 0x05)).toBe(0x05);
    await expect(s.setKey(0, 2, 3, before, 0x06)).rejects.toThrow(
      "changed on the keyboard",
    );
  });
  expect(board.sent.filter((p) => p[0] === 0x05)).toEqual([
    [0x05, 0, 2, 3, 0, 0x05, ...new Array(26).fill(0)],
  ]);
});
it("reads, sets and saves lighting values with the via.c byte layout", async () => {
  const board = new Board();
  await withVia(hid(board), async (s) => {
    expect(await s.getValue(3, 4, 2)).toEqual([10, 200]);
    await s.setValue(3, 1, [200]);
    expect(await s.getValue(3, 1, 1)).toEqual([200]);
    await s.save(3);
    await expect(s.getValue(7, 1, 1)).rejects.toThrow("does not support");
  });
  expect(board.saved).toEqual([3]);
});
it("fetches the v3 definition when VIA lists one, else v2, else nothing", async () => {
  const id = viaModelId(0x1234, 0x0001);
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(url);
    if (url.endsWith("supported_kbs.json"))
      return new Response(
        JSON.stringify({ vendorProductIds: { v2: [id, 7], v3: [id] } }),
      );
    return new Response(
      JSON.stringify({
        name: "Test 60",
        matrix: { rows: 1, cols: 1 },
        layouts: { keys: [key(0, 0, 0)] },
      }),
    );
  }) as typeof fetch;
  const def = await fetchDefinition(0x1234, 0x0001, fetcher);
  expect(def?.version).toBe("v3");
  expect(calls.at(-1)).toBe(`https://usevia.app/definitions/v3/${id}.json`);
  expect(await fetchDefinition(0x9999, 0x0001, fetcher)).toBeNull();
});
it("ViaSession refuses a device without the VIA interface", async () => {
  const board = new Board();
  board.collections = [{ usagePage: 1, usage: 6 }];
  await expect(new ViaSession(hid(board)).open()).rejects.toThrow(
    "VIA interface is missing",
  );
});
