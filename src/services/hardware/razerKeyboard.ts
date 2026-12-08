import { released } from "./release";
import { RAZER, RazerSession, razerInterface, type RazerHid } from "./razer";

/**
 * Razer keyboards (BlackWidow, Huntsman, Ornata, Cynosa, DeathStalker…).
 *
 * Source, read 2026-12-08 as text: OpenRazer (GPL-2.0, d2ef627)
 * driver/razerkbd_driver.c and .h, razerchromacommon.c, razercommon.h. Code
 * here is BROKE's own; BROKE has not been run on a Razer keyboard.
 *
 * Same 90-byte feature report as razer.ts, but OpenRazer gives keyboards a
 * transaction id per command and per model, not one per device: a
 * BlackWidow V3 takes brightness with 0x3F and game mode with 0xFF; the
 * HyperSpeed wireless models use 0x9F. So nothing is probed here: every
 * command goes out with the id OpenRazer uses for that model.
 *
 * - Game mode, LED 0x08 (class 03, set 00 / get 80, argument 2 = state).
 *   The keyboard then sends its keys through an interface with no Windows
 *   key, so it works on any computer. Huntsman V2 and V2 TKL keep it
 *   unsaved (NOSTORE, id 0x1F); every other model saves it (VARSTORE, 0xFF).
 * - Backlight brightness, 0–255: extended matrix (class 0F, 04 / 84) on
 *   newer models, standard LED (class 03, 03 / 83) on the older Chroma
 *   ones, the logo LED on 2012–2014 models. Huntsman V3 Pro TKL works on
 *   the active profile slot (read with 05 84). Models OpenRazer can write
 *   but not read back (V2 Analog, Mini Analog, V3 Pro, V3 Pro Mini, V3 Pro
 *   8K, V3 HE TKL 8K) get no brightness control here.
 * - Polling (class 00, 40 / C0, argument 1: 0x40 125 … 0x01 8000 Hz), only
 *   on the models OpenRazer gives it to.
 * - Keyswitch optimisation (Huntsman V2, V2 TKL): two writes, 02 02 then
 *   02 15; read 02 82, argument 1 = 0x14 means typing.
 * Effects, macros and per-key colour are left out.
 */
type Brightness = {
  cls: 0x03 | 0x0f;
  led: number;
  tid: number;
  /** Huntsman V3 Pro TKL: use the active profile's slot. */
  active?: boolean;
};
export type RazerKeyboardModel = {
  pid: number;
  name: string;
  game: { store: number; tid: number };
  brightness: Brightness | null;
  rateTid: number | null;
  keyswitch: boolean;
};

const NAMES: [number, string][] = [
  [0x010d, "BlackWidow Ultimate 2012"],
  [0x010e, "BlackWidow Stealth Edition"],
  [0x010f, "Anansi"],
  [0x0118, "DeathStalker Essential"],
  [0x011a, "BlackWidow Ultimate 2013"],
  [0x011b, "BlackWidow Stealth"],
  [0x011c, "BlackWidow Tournament Edition 2014"],
  [0x0202, "DeathStalker Expert"],
  [0x0203, "BlackWidow Chroma"],
  [0x0204, "DeathStalker Chroma"],
  [0x0209, "BlackWidow Chroma Tournament Edition"],
  [0x0211, "BlackWidow Overwatch"],
  [0x0214, "BlackWidow Ultimate 2016"],
  [0x0216, "BlackWidow X Chroma"],
  [0x0217, "BlackWidow X Ultimate"],
  [0x021a, "BlackWidow X Chroma Tournament Edition"],
  [0x021e, "Ornata Chroma"],
  [0x021f, "Ornata"],
  [0x0221, "BlackWidow Chroma V2"],
  [0x0226, "Huntsman Elite"],
  [0x0227, "Huntsman"],
  [0x0228, "BlackWidow Elite"],
  [0x022a, "Cynosa Chroma"],
  [0x022c, "Cynosa Chroma Pro"],
  [0x0235, "BlackWidow Lite"],
  [0x0237, "BlackWidow Essential"],
  [0x023f, "Cynosa Lite"],
  [0x0241, "BlackWidow 2019"],
  [0x0243, "Huntsman Tournament Edition"],
  [0x024e, "BlackWidow V3"],
  [0x0257, "Huntsman Mini"],
  [0x0258, "BlackWidow V3 Mini HyperSpeed (cable)"],
  [0x025a, "BlackWidow V3 Pro (cable)"],
  [0x025c, "BlackWidow V3 Pro (wireless)"],
  [0x025d, "Ornata V2"],
  [0x025e, "Cynosa V2"],
  [0x0266, "Huntsman V2 Analog"],
  [0x0269, "Huntsman Mini (JP)"],
  [0x026b, "Huntsman V2 Tenkeyless"],
  [0x026c, "Huntsman V2"],
  [0x0271, "BlackWidow V3 Mini HyperSpeed (wireless)"],
  [0x0282, "Huntsman Mini Analog"],
  [0x0287, "BlackWidow V4"],
  [0x028d, "BlackWidow V4 Pro"],
  [0x028f, "Ornata V3"],
  [0x0290, "DeathStalker V2 Pro (wireless)"],
  [0x0292, "DeathStalker V2 Pro (cable)"],
  [0x0293, "BlackWidow V4 X"],
  [0x0294, "Ornata V3 X"],
  [0x0295, "DeathStalker V2"],
  [0x0296, "DeathStalker V2 Pro TKL (wireless)"],
  [0x0298, "DeathStalker V2 Pro TKL (cable)"],
  [0x02a1, "Ornata V3"],
  [0x02a2, "Ornata V3 X"],
  [0x02a3, "Ornata V3 Tenkeyless"],
  [0x02a5, "BlackWidow V4 75%"],
  [0x02a6, "Huntsman V3 Pro"],
  [0x02a7, "Huntsman V3 Pro TKL"],
  [0x02b0, "Huntsman V3 Pro Mini"],
  [0x02b9, "BlackWidow V4 Mini HyperSpeed (cable)"],
  [0x02ba, "BlackWidow V4 Mini HyperSpeed (wireless)"],
  [0x02cd, "Joro"],
  [0x02cf, "Huntsman V3 Pro 8KHz"],
  [0x02d2, "BlackWidow V4 Low Profile TKL HyperSpeed (wireless)"],
  [0x02d4, "BlackWidow V4 Low Profile TKL HyperSpeed (cable)"],
  [0x02d5, "BlackWidow V4 TKL HyperSpeed (wireless)"],
  [0x02d7, "BlackWidow V4 TKL HyperSpeed (cable)"],
  [0x02e3, "Reclusa X Mini 65%"],
  [0x02ea, "Huntsman V3 HE Magnetic TKL 8KHz"],
  [0x0a24, "BlackWidow V3 Tenkeyless"],
];

const VARSTORE = 0x01;
const NOSTORE = 0x00;
const LOGO = 0x04;
const BACKLIGHT = 0x05;
const GAME_LED = 0x08;
const groups: [number[], Brightness][] = [
  [
    [
      0x0235, 0x021f, 0x021e, 0x0226, 0x0243, 0x0257, 0x0269, 0x0241, 0x0227,
      0x0237, 0x022a, 0x022c, 0x023f, 0x024e, 0x0a24, 0x025a, 0x0295, 0x0292,
      0x0298,
    ],
    { cls: 0x0f, led: BACKLIGHT, tid: 0x3f },
  ],
  [
    [
      0x0228, 0x025e, 0x025d, 0x02a1, 0x028f, 0x0294, 0x02a2, 0x02a3, 0x026b,
      0x026c, 0x0258, 0x02b9, 0x0287, 0x0293, 0x02e3, 0x028d, 0x02cd, 0x02a5,
      0x02d7, 0x02d4,
    ],
    { cls: 0x0f, led: BACKLIGHT, tid: 0x1f },
  ],
  [[0x02a7], { cls: 0x0f, led: BACKLIGHT, tid: 0x1f, active: true }],
  [
    [0x025c, 0x0271, 0x02ba, 0x0290, 0x0296, 0x02d5, 0x02d2],
    { cls: 0x0f, led: BACKLIGHT, tid: 0x9f },
  ],
  [
    [0x011b, 0x010e, 0x010d, 0x011a, 0x011c],
    { cls: 0x03, led: LOGO, tid: 0xff },
  ],
  [
    [
      0x010f, 0x0118, 0x0202, 0x0203, 0x0204, 0x0209, 0x0211, 0x0214, 0x0216,
      0x0217, 0x021a, 0x0221,
    ],
    { cls: 0x03, led: BACKLIGHT, tid: 0xff },
  ],
];
const RATE_1F = [0x026b, 0x026c, 0x0287, 0x028d, 0x02a5, 0x02d7, 0x02d4];
const RATE_9F = [0x02d5, 0x02d2];
const HUNTSMAN_V2 = [0x026b, 0x026c];

const MODELS = new Map<number, RazerKeyboardModel>(
  NAMES.map(([pid, name]) => [
    pid,
    {
      pid,
      name: `Razer ${name}`,
      game: HUNTSMAN_V2.includes(pid)
        ? { store: NOSTORE, tid: 0x1f }
        : { store: VARSTORE, tid: 0xff },
      brightness: groups.find(([ids]) => ids.includes(pid))?.[1] ?? null,
      rateTid: RATE_1F.includes(pid)
        ? 0x1f
        : RATE_9F.includes(pid)
          ? 0x9f
          : null,
      keyswitch: HUNTSMAN_V2.includes(pid),
    },
  ]),
);

type Ids = { vendorId: number | null; productId: number | null };
export const razerKeyboardModel = (d: Ids) =>
  d.vendorId === RAZER && d.productId !== null
    ? (MODELS.get(d.productId) ?? null)
    : null;

/** Hz by HyperPolling code, as razerkbd_driver.c reads them. */
const RATES: [number, number][] = [
  [0x40, 125],
  [0x20, 250],
  [0x10, 500],
  [0x08, 1000],
  [0x04, 2000],
  [0x02, 4000],
  [0x01, 8000],
];
/** The rates OpenRazer's set_polling_rate2 can encode (no 250). */
export const RAZER_KEYBOARD_RATES = [125, 500, 1000, 2000, 4000, 8000];

export type RazerKeyboardState = {
  model: RazerKeyboardModel;
  gameMode: boolean;
  brightness: number | null;
  hertz: number | null;
  /** Huntsman V2: "gaming" or "typing" keyswitch optimisation. */
  keyswitch: "gaming" | "typing" | null;
};
export type RazerKeyboardChange =
  | { kind: "gameMode"; value: boolean }
  | { kind: "brightness"; value: number }
  | { kind: "hertz"; value: number }
  | { kind: "keyswitch"; value: "gaming" | "typing" };

type Send = (
  tid: number,
  cls: number,
  id: number,
  size: number,
  args?: number[],
) => Promise<Uint8Array>;

async function withKeyboard<T>(
  device: RazerHid,
  run: (send: Send, model: RazerKeyboardModel) => Promise<T>,
  session = new RazerSession(device),
): Promise<T> {
  const model = razerKeyboardModel(device);
  if (!model || !razerInterface(device))
    throw new Error(
      "The Razer control interface is not available to the browser for this keyboard.",
    );
  if (!(await released(device)))
    throw new Error(
      "The keyboard connection is busy. Close Razer Synapse and try again.",
    );
  await device.open();
  try {
    return await run(async (tid, cls, id, size, args = []) => {
      session.tid = tid;
      return session.command(cls, id, size, args);
    }, model);
  } finally {
    await device.close().catch(() => {});
  }
}

const slot = async (send: Send, b: Brightness) =>
  b.active ? (await send(0x1f, 0x05, 0x84, 0x01))[0] : VARSTORE;

async function readState(
  send: Send,
  model: RazerKeyboardModel,
): Promise<RazerKeyboardState> {
  const game = await send(model.game.tid, 0x03, 0x80, 0x03, [
    model.game.store,
    GAME_LED,
  ]);
  if (game[2] > 1)
    throw new Error(
      "The keyboard reported values BROKE does not recognise. Nothing was changed.",
    );
  const b = model.brightness;
  let brightness: number | null = null;
  if (b) {
    const store = await slot(send, b);
    brightness = (
      await send(b.tid, b.cls, b.cls === 0x0f ? 0x84 : 0x83, 0x03, [
        store,
        b.led,
      ])
    )[2];
  }
  let hertz: number | null = null;
  if (model.rateTid !== null) {
    const code = (await send(model.rateTid, 0x00, 0xc0, 0x01))[1];
    hertz = RATES.find(([c]) => c === code)?.[1] ?? null;
  }
  let keyswitch: RazerKeyboardState["keyswitch"] = null;
  if (model.keyswitch)
    keyswitch =
      (await send(0x1f, 0x02, 0x82, 0x04))[1] === 0x14 ? "typing" : "gaming";
  return { model, gameMode: game[2] === 1, brightness, hertz, keyswitch };
}

export const readRazerKeyboard = (device: RazerHid, session?: RazerSession) =>
  withKeyboard(device, readState, session);

function check(change: RazerKeyboardChange, model: RazerKeyboardModel) {
  if (change.kind === "brightness") {
    if (!model.brightness)
      throw new Error("This keyboard has no brightness BROKE can read back.");
    if (
      !Number.isInteger(change.value) ||
      change.value < 0 ||
      change.value > 255
    )
      throw new Error("Brightness is 0 to 255.");
  } else if (change.kind === "hertz") {
    if (model.rateTid === null)
      throw new Error("This keyboard has no polling setting.");
    if (!RAZER_KEYBOARD_RATES.includes(change.value))
      throw new Error("This polling rate is not offered.");
  } else if (change.kind === "keyswitch" && !model.keyswitch)
    throw new Error("This keyboard has no keyswitch optimisation.");
}

/** One setting, then everything is read again and must show it. */
export const applyRazerKeyboard = (
  device: RazerHid,
  change: RazerKeyboardChange,
  session?: RazerSession,
) =>
  withKeyboard(
    device,
    async (send, model) => {
      check(change, model);
      await readState(send, model);
      if (change.kind === "gameMode") {
        await send(model.game.tid, 0x03, 0x00, 0x03, [
          model.game.store,
          GAME_LED,
          change.value ? 1 : 0,
        ]);
      } else if (change.kind === "brightness") {
        const b = model.brightness!;
        await send(b.tid, b.cls, b.cls === 0x0f ? 0x04 : 0x03, 0x03, [
          await slot(send, b),
          b.led,
          change.value,
        ]);
      } else if (change.kind === "hertz") {
        const code = RATES.find(([, hz]) => hz === change.value)![0];
        await send(model.rateTid!, 0x00, 0x40, 0x02, [0x00, code]);
      } else {
        // Typing sends the timing bytes; gaming sends the bare commands.
        const typing = change.value === "typing";
        await send(
          0x1f,
          0x02,
          0x02,
          0x04,
          typing ? [0x00, 0x14, 0x00, 0x28, 0x00] : [],
        );
        await send(
          0x1f,
          0x02,
          0x15,
          0x05,
          typing ? [0x01, 0x00, 0x14, 0x00, 0x28, 0x00] : [0x01],
        );
      }
      const after = await readState(send, model);
      const held =
        change.kind === "gameMode"
          ? after.gameMode === change.value
          : change.kind === "brightness"
            ? after.brightness === change.value
            : change.kind === "hertz"
              ? after.hertz === change.value
              : after.keyswitch === change.value;
      if (!held)
        throw new Error(
          "The keyboard did not confirm the change. Read it again before retrying.",
        );
      return after;
    },
    session,
  );
