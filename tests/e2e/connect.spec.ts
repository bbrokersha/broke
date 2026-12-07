import { test, expect, type Page } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

type Fake = {
  productName: string;
  vendorId: number;
  productId: number;
  collections: { usagePage: number; usage: number; featureReports?: any[] }[];
};
const maya: Fake = {
  productName: "LAMZU MAYA X 8K",
  vendorId: 0x373e,
  productId: 0x001e,
  collections: [
    { usagePage: 1, usage: 2 },
    {
      usagePage: 0xffff,
      usage: 0,
      featureReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
      ],
    },
  ],
};
// As Chrome shows the real 8K dongle: one HIDDevice per USB interface.
const dongle: Fake[] = [
  { ...maya, collections: [{ usagePage: 1, usage: 2 }] },
  { ...maya, collections: [{ usagePage: 0x0c, usage: 1 }] },
  { ...maya, collections: [maya.collections[1]] },
];
// SteelSeries base station as Chrome lists it: three interfaces.
const nova: Fake[] = [
  [0xff00, 1],
  [0xffc0, 1],
  [0x0c, 1],
].map(([usagePage, usage]) => ({
  productName: "SteelSeries Arctis Nova 5",
  vendorId: 0x1038,
  productId: 0x2232,
  collections: [
    {
      usagePage,
      usage,
      outputReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
      ],
    },
  ],
}));
const keyboard: Fake = {
  productName: "Plain USB Keyboard",
  vendorId: 0x1234,
  productId: 0x0001,
  collections: [{ usagePage: 1, usage: 6 }],
};
const gadget: Fake = {
  productName: "Mystery Gadget",
  vendorId: 0x4321,
  productId: 0x0002,
  collections: [{ usagePage: 0xff00, usage: 1 }],
};

/** Fake WebHID: `granted` are known from before, `pick` answers the chooser. */
async function fakeHid(
  page: Page,
  { granted = [], pick = [] }: { granted?: Fake[]; pick?: Fake[] },
) {
  await page.addInitScript(
    ({ granted, pick }) => {
      const make = (d: any) =>
        Object.assign(new EventTarget(), {
          ...d,
          opened: false,
          sent: 0,
          async open() {
            this.opened = true;
          },
          async close() {
            this.opened = false;
          },
          last: [] as number[],
          commands: [] as number[],
          async sendFeatureReport(_id: number, data: Uint8Array) {
            this.sent++;
            this.commands.push(data[5]);
            this.last = [...data];
          },
          async receiveFeatureReport() {
            // Battery query answered like the real mouse: 100%, not charging.
            const bytes = new Uint8Array(64);
            if (this.last[5] === 0x83)
              bytes.set([0xa1, 0, 2, 2, 0, 0x83, 0, 100]);
            return new DataView(bytes.buffer);
          },
          // Arctis base station: answers status (0xB0) and settings (0x20)
          // like the physical Nova 5 (37 %, not charging, sidetone 0).
          // Stored settings: flat EQ (gain byte 20), mic 15, sidetone 0.
          settings: (() => {
            const b = new Uint8Array(64);
            b[0] = 0x20;
            for (let i = 0; i < 10; i++) b[1 + i * 6 + 3] = 20;
            b[61] = 15;
            return b;
          })(),
          novaCommands: [] as number[],
          async sendReport(_id: number, data: Uint8Array) {
            this.sent++;
            this.novaCommands.push(data[0]);
            if (data[0] === 0x39) this.settings[62] = data[1];
            if (data[0] === 0x33) this.settings.set(data.slice(1, 61), 1);
            if (data[0] !== 0xb0 && data[0] !== 0x20) return;
            const reply = new Uint8Array(64);
            if (data[0] === 0xb0) reply.set([0xb0, 3, 2, 37, 3, 0, 0]);
            else reply.set(this.settings);
            queueMicrotask(() =>
              this.dispatchEvent(
                Object.assign(new Event("inputreport"), {
                  reportId: 0,
                  data: new DataView(reply.buffer),
                }),
              ),
            );
          },
        });
      const known = granted.map(make);
      const answer = pick.map(make);
      const log = { requests: 0, devices: [...known, ...answer] };
      (window as any).hidLog = log;
      const hid = Object.assign(new EventTarget(), {
        getDevices: async () => known,
        requestDevice: async () => {
          log.requests++;
          known.push(...answer.filter((d) => !known.includes(d)));
          return answer;
        },
      });
      Object.defineProperty(navigator, "hid", {
        value: hid,
        configurable: true,
      });
    },
    { granted, pick },
  );
}
const sent = (page: Page) =>
  page.evaluate(() =>
    (window as any).hidLog.devices.reduce((n: number, d: any) => n + d.sent, 0),
  );

test("connecting a MAYA X opens its controls without choosing a type", async ({
  page,
}) => {
  await fakeHid(page, { pick: [maya] });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  await expect(
    page.getByRole("region", { name: "MAYA X controls" }),
  ).toBeVisible();
  // Opening reads the mouse; only queries (0x80+), never a write command.
  await expect.poll(() => sent(page)).toBeGreaterThan(0);
  const commands: number[] = await page.evaluate(() =>
    (window as any).hidLog.devices.flatMap((d: any) => d.commands),
  );
  expect(commands.every((c) => c >= 0x80)).toBe(true);
});

test("a keyboard is recognised and opens the keyboard page", async ({
  page,
}) => {
  await fakeHid(page, { pick: [keyboard] });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#keyboard$/);
  await expect(
    page.getByRole("region", { name: "Keyboard selection" }),
  ).toBeVisible();
});

test("a device shared before is named on arrival, without a prompt", async ({
  page,
}) => {
  await fakeHid(page, { granted: [maya] });
  await page.goto("/");
  const open = page.getByRole("button", { name: "Open LAMZU MAYA X 8K" });
  await expect(open).toBeVisible();
  await expect(page.getByText("Recognised from last time")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).hidLog.requests)).toBe(0);
  await open.click();
  await expect(page).toHaveURL(/#mouse$/);
  expect(await page.evaluate(() => (window as any).hidLog.requests)).toBe(0);
});

test("an opened device stays on this browser's list after a reload", async ({
  page,
}) => {
  await fakeHid(page, { pick: [keyboard] });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#keyboard$/);
  await page.keyboard.press("Escape");
  // Next visit: the browser no longer shares it, BROKE still names it.
  await page.reload();
  const list = page.getByRole("region", { name: "Your devices" });
  const entry = list.getByRole("button", { name: /^Open / });
  await expect(entry).toHaveCount(1);
  await expect(list).toContainText("Not connected");
  // Only the model and its name are kept, nothing about the unit.
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("broke.saved-devices.v1") ?? "[]"),
  );
  expect(Object.keys(stored[0]).sort()).toEqual(
    ["key", "kind", "lastUsed", "name", "productId", "vendorId"].sort(),
  );
  expect(stored[0].kind).toBe("keyboard");
  await list.getByRole("button", { name: /^Forget / }).click();
  await expect(list).toHaveCount(0);
});

test("an unknown device or a cancelled chooser keeps the visitor home", async ({
  page,
}) => {
  await fakeHid(page, { pick: [gadget] });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page.getByRole("alert")).toContainText(
    "Mystery Gadget is shared, but BROKE cannot tell what it is",
  );
  await expect(page).not.toHaveURL(/#/);
});

test("cancelling the browser chooser changes nothing", async ({ page }) => {
  await fakeHid(page, { pick: [] });
  await page.goto("/");
  await connectButton(page).click();
  await expect(connectButton(page)).toBeEnabled();
  await expect(page).not.toHaveURL(/#/);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a receiver shared as several interfaces is one device, read over its vendor interface", async ({
  page,
}) => {
  await fakeHid(page, { pick: dongle });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  // Listed once, not once per interface.
  await expect(
    page.getByRole("button", { name: /LAMZU MAYA X 8K/ }),
  ).toHaveCount(1);
  const panel = page.getByRole("region", { name: "MAYA X controls" });
  // Read automatically on opening.
  await expect(panel).toContainText("100%", { timeout: 15000 });
  // Only the vendor interface was used.
  const sentBy: number[] = await page.evaluate(() =>
    (window as any).hidLog.devices.map((d: any) => d.sent),
  );
  expect(sentBy.slice(0, 2)).toEqual([0, 0]);
  expect(sentBy[2]).toBeGreaterThan(0);
});

test("Arctis Nova 5 headphones are recognised and read on opening", async ({
  page,
}) => {
  await fakeHid(page, { pick: nova });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#headphones$/);
  const panel = page.getByRole("region", { name: "Arctis Nova 5 controls" });
  await expect(panel).toContainText("37%");
  await expect(panel).toContainText("Not charging");
  await expect(panel).toContainText("Off");
  // Read over the settings interface only, two read commands.
  expect(
    await page.evaluate(() =>
      (window as any).hidLog.devices.map((d: any) => d.sent),
    ),
  ).toEqual([0, 2, 0]);
  // Sidetone: choose 4, apply once, confirmed by reading back.
  await panel.getByRole("radio", { name: "4 / 10" }).click();
  await panel.getByRole("button", { name: "Apply sidetone" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Sidetone applied and read back",
    { timeout: 10000 },
  );
  await expect(panel.getByRole("region", { name: "Sidetone" })).toContainText(
    "4 / 10",
  );
  // Equalizer: the Bass preset, applied and read back.
  await panel.getByRole("button", { name: "Bass" }).click();
  await panel.getByRole("button", { name: "Apply equalizer" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Equalizer applied and read back",
    { timeout: 10000 },
  );
  await expect(panel.getByRole("region", { name: "Equalizer" })).toContainText(
    "Bass",
  );
  const sent: number[] = await page.evaluate(
    () => (window as any).hidLog.devices[1].novaCommands,
  );
  // Each write exactly once, each followed by save and a read back.
  expect(sent.filter((c) => c === 0x39)).toHaveLength(1);
  expect(sent.filter((c) => c === 0x33)).toHaveLength(1);
  await page.screenshot({
    path: "outputs/broke-arctis-panel.png",
    fullPage: true,
  });
});

test("a K3 shared with only its media keys (Chrome hides typing) opens the keyboard page", async ({
  page,
}) => {
  await fakeHid(page, {
    pick: [
      {
        productName: "Keychron K3",
        vendorId: 0x05ac,
        productId: 0x024f,
        collections: [{ usagePage: 0x0c, usage: 1 }],
      },
    ],
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#keyboard$/);
  // No error from the page; without WebGL the 3D fallback note is also an
  // alert and may already have appeared.
  await expect(
    page.getByRole("alert").filter({ hasNotText: "3D model unavailable" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Keychron K3 shortcuts" }),
  ).toBeVisible();
});

test("the headphones page lists a recognised headset alone and opens it", async ({
  page,
}) => {
  await fakeHid(page, { granted: nova });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Headphones? See audio outputs" })
    .click();
  // One entry, chosen without a click; its panel reads on its own.
  await expect(page.locator(".available-device")).toHaveCount(1);
  await expect(
    page.getByRole("region", { name: "Arctis Nova 5 controls" }),
  ).toContainText("37%");
});
