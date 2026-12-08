import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid, type BrowserHidDevice } from "@/services/browser";
import {
  AULA_F75_BRIGHTNESS,
  AULA_F75_EFFECTS,
  AULA_F75_SPEED,
  aulaF75Interface,
  applyAulaF75,
  readAulaF75,
  type AulaF75Change,
  type AulaF75Hid,
  type AulaF75State,
} from "@/services/hardware/aulaF75";
import {
  AULA_HE_DEFAULT_ACTUATION,
  AULA_HE_EFFECTS,
  AULA_HE_RATES,
  AULA_HE_TRAVEL,
  applyAulaHe,
  aulaHeInterface,
  readAulaHe,
  type AulaHeChange,
  type AulaHeHid,
  type AulaHeState,
} from "@/services/hardware/aulaHe";
import {
  AULA_HERO84_BRIGHTNESS,
  AULA_HERO84_DEAD_TOP_MIN,
  AULA_HERO84_KEYS,
  AULA_HERO84_SWITCHES,
  AULA_HERO84_EFFECTS,
  AULA_HERO84_NO_COLOR,
  AULA_HERO84_NO_SPEED,
  AULA_HERO84_PROFILES,
  AULA_HERO84_NAME_BYTES,
  AULA_HERO84_RATES,
  AULA_HERO84_RT_MODES,
  AULA_HERO84_SIDE_MODES,
  AULA_HERO84_SPEED,
  AULA_HERO84_TRAVEL,
  applyAulaHero84,
  aulaHero84Interface,
  type AulaHero84Light,
  readAulaHero84,
  summarizeHero84,
  type AulaHero84Change,
  type AulaHero84Hid,
  type AulaHero84State,
  type AulaHero84Toggle,
} from "@/services/hardware/aulaHero84";
import {
  AULA_HERO84_ACTIONS,
  AULA_HERO84_FACTORY,
  AULA_HERO84_LAYERS,
  AULA_HERO84_MACRO_KEYS,
  AULA_HERO84_MACRO_LIMITS,
  AULA_HERO84_MACRO_MODES,
  AULA_HERO84_HOLD,
  AULA_HERO84_SOCD_MODES,
  AULA_HERO84_DEPTH,
  AULA_HERO84_DKS_MARKS,
  AULA_HERO84_DKS_PHASES,
  AULA_HERO84_DKS_POINTS,
  AULA_HERO84_MPT_DEPTHS,
  dksMarksValid,
  MACRO_KEY,
  setAulaHero84Advanced,
  type AulaHero84Advanced,
  type AulaHero84AdvancedChange,
  actionName,
  encodeMacros,
  macroAction,
  offeredAction,
  readAulaHero84Keymap,
  readMacroAction,
  remapAulaHero84,
  resetAulaHero84Layer,
  saveAulaHero84Macros,
  type AulaHero84Keymap,
  type AulaHero84Macro,
  type AulaHero84MacroStep,
  type AulaHero84Remap,
} from "@/services/hardware/aulaHero84Keymap";
import type { Device } from "@/types/device";

const KEYS = "B03_GRP_KEYCAPS";
const PCB = "B03_GRP_PCB";

/** Read, apply and status handling shared by the AULA panels. */
function useKeyboard<S, C>(
  device: Device,
  iface: (d: BrowserHidDevice) => boolean,
  read: (hid: never) => Promise<S>,
  write: (hid: never, change: C) => Promise<S>,
  adopt: (s: S) => void,
) {
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const raw = async () => {
    const granted = await findGrantedHid(device.id, iface);
    if (!granted || !iface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the keyboard again.",
      );
    return granted as never;
  };
  const run = async (work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setDone("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The keyboard did not answer.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const load = () => void run(async () => adopt(await read(await raw())));
  const apply = (change: C, label: string) =>
    void run(async () => {
      adopt(await write(await raw(), change));
      setDone(`${label} applied and read back from the keyboard.`);
    });
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);
  return { busy, error, done, load, apply };
}

function Shell({
  title,
  kicker,
  live,
  busy,
  error,
  done,
  onRetry,
  children,
}: {
  title: string;
  kicker: string;
  live: boolean;
  busy: boolean;
  error: string;
  done: string;
  onRetry: () => void;
  children: ReactNode;
}) {
  return (
    <section
      className="mouse-console"
      aria-label="Keyboard controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={live ? "" : undefined} />
            {kicker}
          </p>
          <h2>{title}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={onRetry}>
            Try again
          </button>
        )}
      </header>
      {children}
      <div
        className="console-status"
        data-state={error ? "error" : done ? "ok" : undefined}
      >
        {busy && <p role="status">Talking to the keyboard…</p>}
        {!busy && done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}

function Level({
  index,
  title,
  current,
  max,
  busy,
  onApply,
}: {
  index: string;
  title: string;
  current: number;
  max: number;
  busy: boolean;
  onApply: (v: number) => void;
}) {
  const [v, setV] = useState(current);
  useEffect(() => setV(current), [current]);
  return (
    <ConsoleModule
      index={index}
      title={title}
      part={KEYS}
      value={`${current} / ${max}`}
    >
      <label className="via-range">
        {title} <b>{`${v} / ${max}`}</b>
        <input
          type="range"
          className="dpi-slider"
          min={0}
          max={max}
          value={v}
          disabled={busy}
          aria-label={title}
          onChange={(e) => setV(Number(e.target.value))}
        />
      </label>
      <ApplyRow
        from={`${current}`}
        to={`${v}`}
        label={`Apply ${title.toLowerCase()}`}
        changed={v !== current}
        busy={busy}
        onApply={() => onApply(v)}
      />
    </ConsoleModule>
  );
}

/** AULA F75 by cable (aulaF75.ts). */
export function AulaF75Console({ device }: { device: Device }) {
  const [s, setS] = useState<AulaF75State | null>(null);
  const k = useKeyboard<AulaF75State, AulaF75Change>(
    device,
    aulaF75Interface,
    (hid) => readAulaF75(hid as AulaF75Hid),
    (hid, c) => applyAulaF75(hid as AulaF75Hid, c),
    setS,
  );
  const off = s !== null && AULA_F75_EFFECTS[s.effect].hw === 0;
  return (
    <Shell
      title={s?.name ?? "AULA F75"}
      kicker="AULA · keyboard memory"
      live={!!s}
      busy={k.busy}
      error={k.error}
      done={k.done}
      onRetry={k.load}
    >
      <p className="console-note">
        Connect by cable. BROKE first reads the keyboard&apos;s model code and
        works only with the F75. Every change is read back. The protocol comes
        from AulaToolkit and aula-studio, where brightness was read back on a
        real F75. BROKE has not checked it on an F75 yet.
      </p>
      {s && (
        <Choice
          index={1}
          title="Lighting effect"
          part={KEYS}
          current={s.effect}
          options={AULA_F75_EFFECTS.map((_, i) => i)}
          columns={2}
          show={(i) => AULA_F75_EFFECTS[i]?.name ?? "Unknown"}
          label="Apply lighting effect"
          busy={k.busy}
          onApply={(v) =>
            k.apply({ kind: "effect", value: v }, "Lighting effect")
          }
        />
      )}
      {s && !off && (
        <p className="console-note">
          Each effect keeps its own brightness and speed. The two settings below
          belong to {AULA_F75_EFFECTS[s.effect].name}.
        </p>
      )}
      {s && !off && (
        <Level
          index="02"
          title="Brightness"
          current={s.brightness}
          max={AULA_F75_BRIGHTNESS}
          busy={k.busy}
          onApply={(v) =>
            k.apply({ kind: "brightness", value: v }, "Brightness")
          }
        />
      )}
      {s && !off && (
        <Level
          index="03"
          title="Speed"
          current={s.speed}
          max={AULA_F75_SPEED}
          busy={k.busy}
          onApply={(v) => k.apply({ kind: "speed", value: v }, "Speed")}
        />
      )}
    </Shell>
  );
}

const mm = (v: number) => `${(v / 100).toFixed(2)} mm`;
const hex = (c: [number, number, number]) =>
  `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const rgbOf = (h: string): [number, number, number] => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];

function Travel({
  label,
  value,
  busy,
  onChange,
}: {
  label: string;
  value: number;
  busy: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className="via-range">
      {label} <b>{mm(value)}</b>
      <input
        type="range"
        className="dpi-slider"
        min={AULA_HE_TRAVEL.min}
        max={AULA_HE_TRAVEL.max}
        step={AULA_HE_TRAVEL.step}
        value={value}
        disabled={busy}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

/** AULA MINI 60 HE PRO by cable (aulaHe.ts). */
export function AulaHeConsole({ device }: { device: Device }) {
  const [s, setS] = useState<AulaHeState | null>(null);
  const [act, setAct] = useState(120);
  const [rt, setRt] = useState(0);
  const [press, setPress] = useState(30);
  const [release, setRelease] = useState(30);
  const [effect, setEffect] = useState(1);
  const [color, setColor] = useState<[number, number, number]>([255, 255, 255]);
  const adopt = (x: AulaHeState) => {
    setS(x);
    if (x.actuation) setAct(x.actuation);
    setRt(x.rapidTrigger ? 1 : 0);
    if (x.press) setPress(x.press);
    if (x.release) setRelease(x.release);
    if (AULA_HE_EFFECTS.some((e) => e.mode === x.effect)) setEffect(x.effect);
    setColor(x.color);
  };
  const k = useKeyboard<AulaHeState, AulaHeChange>(
    device,
    aulaHeInterface,
    (hid) => readAulaHe(hid as AulaHeHid),
    (hid, c) => applyAulaHe(hid as AulaHeHid, c),
    adopt,
  );
  const actNow =
    s?.actuation === null
      ? "Differs per key"
      : s?.actuation === 0
        ? `Default, ${mm(AULA_HE_DEFAULT_ACTUATION)}`
        : s
          ? mm(s.actuation)
          : "";
  const rtNow =
    s?.rapidTrigger === null
      ? "Differs per key"
      : s?.rapidTrigger
        ? "On"
        : "Off";
  const factory =
    s?.actuation === 0 &&
    s.rapidTrigger === false &&
    s.press === 0 &&
    s.release === 0;
  const sens = (v: number | null | undefined) =>
    v === null || v === undefined ? "differs" : v === 0 ? "default" : mm(v);
  const effectName = (m: number) =>
    AULA_HE_EFFECTS.find((e) => e.mode === m)?.name ?? `Other (${m})`;
  return (
    <Shell
      title="AULA MINI 60 HE PRO"
      kicker={`AULA · magnetic switches${s ? ` · firmware ${s.firmware}` : ""}`}
      live={!!s}
      busy={k.busy}
      error={k.error}
      done={k.done}
      onRetry={k.load}
    >
      <p className="console-note">
        Connect by cable. The protocol comes from OpenAula. There, reads and the
        lighting write ran on the keyboard; polling and actuation come from the
        vendor&apos;s web driver and firmware. So BROKE keeps a change only if
        the keyboard reads it back. BROKE has not checked it on this board yet.
      </p>
      {s && (
        <ConsoleModule
          index="01"
          title="Actuation point"
          part={KEYS}
          value={actNow}
        >
          <Travel
            label="Actuation, all keys"
            value={act}
            busy={k.busy}
            onChange={setAct}
          />
          <ApplyRow
            from={actNow}
            to={mm(act)}
            label="Apply actuation"
            changed={s.actuation !== act}
            busy={k.busy}
            onApply={() =>
              k.apply({ kind: "actuation", value: act }, "Actuation point")
            }
          />
        </ConsoleModule>
      )}
      {s && (
        <ConsoleModule
          index="02"
          title="Rapid trigger"
          part={KEYS}
          value={rtNow}
        >
          <Segmented
            label="Rapid trigger"
            columns={2}
            value={rt}
            disabled={k.busy}
            onChange={setRt}
            options={[0, 1].map((v) => ({
              value: v,
              label: v ? "On" : "Off",
              name: `Rapid trigger ${v ? "on" : "off"}`,
              live: s.rapidTrigger === (v === 1),
            }))}
          />
          <Travel
            label="Press sensitivity"
            value={press}
            busy={k.busy}
            onChange={setPress}
          />
          <Travel
            label="Release sensitivity"
            value={release}
            busy={k.busy}
            onChange={setRelease}
          />
          <ApplyRow
            from={`${rtNow}, ${sens(s.press)} / ${sens(s.release)}`}
            to={`${rt ? "On" : "Off"}, ${mm(press)} / ${mm(release)}`}
            label="Apply rapid trigger"
            changed={
              s.rapidTrigger !== (rt === 1) ||
              s.press !== press ||
              s.release !== release
            }
            busy={k.busy}
            onApply={() =>
              k.apply(
                { kind: "rapidTrigger", on: rt === 1, press, release },
                "Rapid trigger",
              )
            }
          />
        </ConsoleModule>
      )}
      {s && (
        <p className="console-note">
          Settings apply to all 61 keys. A value of 0 means the firmware&apos;s
          own, 1.50 mm for actuation. Calibration and per-key values stay in the
          AULA driver.
        </p>
      )}
      {s && (
        <ConsoleModule
          index="03"
          title="Firmware defaults"
          part={KEYS}
          value={factory ? "In use" : "Changed"}
        >
          <ApplyRow
            from={factory ? "Default" : "Custom"}
            to="Default"
            label="Reset actuation and rapid trigger"
            changed={!factory}
            busy={k.busy}
            onApply={() => k.apply({ kind: "default" }, "Firmware defaults")}
          />
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={4}
          title="Polling rate"
          part={PCB}
          current={s.hertz ?? 0}
          options={AULA_HE_RATES}
          show={(v) => (v ? `${v} Hz` : "Unknown")}
          label="Apply polling rate"
          busy={k.busy}
          onApply={(v) => k.apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && (
        <ConsoleModule
          index="05"
          title="Lighting"
          part={KEYS}
          value={effectName(s.effect)}
        >
          <Segmented
            label="Lighting effect"
            columns={2}
            value={effect}
            disabled={k.busy}
            onChange={setEffect}
            options={AULA_HE_EFFECTS.map((e) => ({
              value: e.mode,
              label: e.name,
              name: `Lighting ${e.name}`,
              live: e.mode === s.effect,
            }))}
          />
          <label className="via-range">
            Colour
            <input
              type="color"
              value={hex(color)}
              disabled={k.busy}
              aria-label="Lighting colour"
              onChange={(e) => setColor(rgbOf(e.target.value))}
            />
          </label>
          <ApplyRow
            from={`${effectName(s.effect)} ${hex(s.color)}`}
            to={`${effectName(effect)} ${hex(color)}`}
            label="Apply lighting"
            changed={
              effect !== s.effect || color.some((c, i) => c !== s.color[i])
            }
            busy={k.busy}
            onApply={() =>
              k.apply({ kind: "lighting", effect, color }, "Lighting")
            }
          />
        </ConsoleModule>
      )}
    </Shell>
  );
}

const HERO84_TOGGLES: {
  kind: AulaHero84Toggle;
  title: string;
  off: string;
  on: string;
}[] = [
  { kind: "winLock", title: "Windows key lock", off: "Off", on: "Locked" },
  { kind: "mac", title: "System mode", off: "Windows", on: "Mac" },
  // AULA's Device page calls zone 24 "debounce"; its code calls it combo
  // key optimisation.
  { kind: "combo", title: "Debounce", off: "Off", on: "On" },
  {
    kind: "autoCalibration",
    title: "Automatic calibration",
    off: "Off",
    on: "On",
  },
];

/**
 * HERO84 keys as AULA's driver draws them: label, position in AULA's key
 * table (OpenAula hero84.board.ts), width in key units. 16 units a row.
 */
const HERO84_ROWS: [string, number, number?][][] = [
  [
    ["Esc", 1],
    ...Array.from({ length: 12 }, (_, i): [string, number] => [
      `F${i + 1}`,
      i + 2,
    ]),
    ["PrtSc", 95],
    ["Insert", 98],
    ["PgUp", 102],
  ],
  [
    ["`", 14],
    ...Array.from({ length: 10 }, (_, i): [string, number] => [
      `${(i + 1) % 10}`,
      i + 15,
    ]),
    ["-", 25],
    ["=", 26],
    ["Backspace", 27, 2],
    ["Delete", 99],
  ],
  [
    ["Tab", 28, 1.5],
    ...[..."QWERTYUIOP[]"].map((l, i): [string, number] => [l, i + 29]),
    ["\\", 41, 1.5],
    ["Home", 100],
  ],
  [
    ["Caps", 42, 1.75],
    ...[..."ASDFGHJKL;'"].map((l, i): [string, number] => [l, i + 43]),
    ["Enter", 54, 2.25],
    ["End", 101],
  ],
  [
    ["L_Shift", 55, 2.25],
    ...[..."ZXCVBNM,./"].map((l, i): [string, number] => [l, i + 56]),
    ["R_Shift", 66, 1.75],
    ["Up", 74],
    ["PgDn", 103],
  ],
  [
    ["L_Ctrl", 67, 1.25],
    ["L_Win", 68, 1.25],
    ["L_Alt", 69, 1.25],
    ["Space", 70, 6.25],
    ["R_Alt", 71],
    ["Fn", 72],
    ["R_Ctrl", 73],
    ["Left", 76],
    ["Down", 75],
    ["Right", 77],
  ],
];

function Hero84Map({
  picked,
  busy,
  onToggle,
  prefix = "",
  tint,
}: {
  picked: number[] | null;
  busy: boolean;
  onToggle: (pos: number) => void;
  /** Starts each key's name, to tell two maps apart. */
  prefix?: string;
  /** Each key's colour, drawn as a bar under its name. */
  tint?: Record<number, [number, number, number]>;
}) {
  return (
    <div
      className="via-keymap"
      role="group"
      aria-label={`${prefix}HERO84 keys`}
      style={{ aspectRatio: "16 / 6" }}
    >
      {HERO84_ROWS.flatMap((row, y) => {
        let x = 0;
        return row.map(([label, pos, w = 1]) => {
          const left = x;
          x += w;
          return (
            <button
              key={pos}
              type="button"
              className="via-key"
              aria-pressed={picked ? picked.includes(pos) : true}
              aria-label={`${prefix}Key ${label}`}
              disabled={busy}
              style={{
                left: `${(left / 16) * 100}%`,
                top: `${(y / 6) * 100}%`,
                width: `${(w / 16) * 100}%`,
                height: `${100 / 6}%`,
                ...(tint?.[pos] && {
                  boxShadow: `inset 0 -4px 0 ${hex(tint[pos])}`,
                }),
              }}
              onClick={() => onToggle(pos)}
            >
              {label}
            </button>
          );
        });
      })}
    </div>
  );
}

/** µm as millimetres, 3 decimals when the unit is 5 µm. */
const mmOf = (v: number | null, unit: number) =>
  v === null
    ? "Differs per key"
    : `${(v / 1000).toFixed(unit < 10 ? 3 : 2)} mm`;

function Distance({
  label,
  value,
  min,
  max,
  unit,
  busy,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: number;
  busy: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className="via-range">
      {label} <b>{mmOf(value, unit)}</b>
      <input
        type="range"
        className="dpi-slider"
        min={min}
        max={max}
        step={unit}
        value={value}
        disabled={busy}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

const lightText = (l: AulaHero84Light, names: string[], noColor: number[]) =>
  `${names[l.effect] ?? `Other (${l.effect})`}${
    noColor.includes(l.effect)
      ? ""
      : l.multicolor
        ? ", palette"
        : ` ${hex(l.color)}`
  }, ${l.brightness}, speed ${l.speed}`;

function Lighting({
  index,
  title,
  zone,
  current,
  busy,
  onApply,
}: {
  index: string;
  title: string;
  zone: "keys" | "side";
  current: AulaHero84Light;
  busy: boolean;
  onApply: (l: AulaHero84Light) => void;
}) {
  const names = zone === "keys" ? AULA_HERO84_EFFECTS : AULA_HERO84_SIDE_MODES;
  const noColor = AULA_HERO84_NO_COLOR[zone];
  const noSpeed = AULA_HERO84_NO_SPEED[zone];
  const max = AULA_HERO84_BRIGHTNESS[zone];
  const [l, setL] = useState(current);
  useEffect(() => setL(current), [current]);
  const set = (p: Partial<AulaHero84Light>) => setL((x) => ({ ...x, ...p }));
  const changed =
    l.effect !== current.effect ||
    l.multicolor !== current.multicolor ||
    l.brightness !== current.brightness ||
    l.speed !== current.speed ||
    l.color.some((c, i) => c !== current.color[i]);
  return (
    <ConsoleModule
      index={index}
      title={title}
      part={KEYS}
      value={names[current.effect] ?? `Other (${current.effect})`}
    >
      <Segmented
        label={`${title} effect`}
        columns={2}
        value={l.effect}
        disabled={busy}
        onChange={(effect) => set({ effect })}
        options={names.map((name, i) => ({
          value: i,
          label: name,
          name: `${title} ${name}`,
          live: i === current.effect,
        }))}
      />
      {!noColor.includes(l.effect) && zone === "keys" && (
        <Segmented
          label={`${title} colour source`}
          columns={2}
          value={l.multicolor ? 1 : 0}
          disabled={busy}
          onChange={(v) => set({ multicolor: v === 1 })}
          options={[0, 1].map((v) => ({
            value: v,
            label: v ? "Palette" : "One colour",
            name: `${title} ${v ? "palette" : "one colour"}`,
            live: current.multicolor === (v === 1),
          }))}
        />
      )}
      {!noColor.includes(l.effect) && !(zone === "keys" && l.multicolor) && (
        <label className="via-range">
          Colour
          <input
            type="color"
            value={hex(l.color)}
            disabled={busy}
            aria-label={`${title} colour`}
            onChange={(e) => set({ color: rgbOf(e.target.value) })}
          />
        </label>
      )}
      <label className="via-range">
        Brightness <b>{`${l.brightness} / ${max}`}</b>
        <input
          type="range"
          className="dpi-slider"
          min={0}
          max={max}
          value={l.brightness}
          disabled={busy}
          aria-label={`${title} brightness`}
          onChange={(e) => set({ brightness: Number(e.target.value) })}
        />
      </label>
      {!noSpeed.includes(l.effect) && (
        <label className="via-range">
          Speed <b>{`${l.speed} / ${AULA_HERO84_SPEED}`}</b>
          <input
            type="range"
            className="dpi-slider"
            min={0}
            max={AULA_HERO84_SPEED}
            value={l.speed}
            disabled={busy}
            aria-label={`${title} speed`}
            onChange={(e) => set({ speed: Number(e.target.value) })}
          />
        </label>
      )}
      <ApplyRow
        from={lightText(current, names, noColor)}
        to={lightText(l, names, noColor)}
        label={`Apply ${title.toLowerCase()}`}
        changed={changed}
        busy={busy}
        onApply={() => onApply(l)}
      />
    </ConsoleModule>
  );
}

const keyLabel = (pos: number) =>
  HERO84_ROWS.flat().find(([, p]) => p === pos)?.[0] ?? `Key ${pos}`;
const listed = (a: number) =>
  AULA_HERO84_ACTIONS.some((g) => g.items.some(([, v]) => v === a));
const usedMacros = (map: AulaHero84Keymap) =>
  Math.max(
    -1,
    ...map.layers.flatMap((l) =>
      Object.values(l).map((a) => readMacroAction(a)?.index ?? -1),
    ),
  );

/** BUTTON page of AULA's driver: one key's action on one layer. */
/** Profile names, as AULA's driver renames its three profiles. */
function Hero84Names({
  names,
  current,
  busy,
  onApply,
}: {
  names: (string | null)[];
  current: number;
  busy: boolean;
  onApply: (profile: number, name: string) => void;
}) {
  const [profile, setProfile] = useState(current);
  const now = names[profile] ?? "";
  const [text, setText] = useState(now);
  useEffect(() => setText(now), [now, profile]);
  const name = text.trim();
  const size = new TextEncoder().encode(name).length;
  return (
    <ConsoleModule
      index="18"
      title="Profile names"
      part={PCB}
      value={names[current] ?? `Profile ${current + 1}`}
    >
      <Segmented
        label="Profile to name"
        columns={3}
        value={profile}
        disabled={busy}
        onChange={setProfile}
        options={names.map((n, v) => ({
          value: v,
          label: n ?? `Profile ${v + 1}`,
          name: `Name profile ${v + 1}`,
          live: v === current,
        }))}
      />
      <label className="setting-field">
        {`Name of profile ${profile + 1} (${size} of ${AULA_HERO84_NAME_BYTES} bytes)`}
        <input
          type="text"
          value={text}
          disabled={busy}
          aria-label="Profile name"
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <ApplyRow
        from={now || "Unnamed"}
        to={name || "Unnamed"}
        label="Apply profile name"
        changed={name !== now && size > 0 && size <= AULA_HERO84_NAME_BYTES}
        busy={busy}
        onApply={() => onApply(profile, name)}
      />
      <p className="module-caption">
        The keyboard keeps a name for each of its three profiles; AULA&apos;s
        driver shows it in the profile list.
      </p>
    </ConsoleModule>
  );
}

/** Per-key Color lighting: AULA's custom light page. */
function Hero84Colors({
  colors,
  busy,
  onApply,
}: {
  colors: Record<number, [number, number, number]>;
  busy: boolean;
  onApply: (v: Record<number, [number, number, number]>) => void;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const [color, setColor] = useState<[number, number, number]>([255, 0, 0]);
  const toggle = (p: number) =>
    setPicked((l) => (l.includes(p) ? l.filter((x) => x !== p) : [...l, p]));
  const lit = Object.values(colors).filter((c) => c.some((v) => v)).length;
  const same = picked.every((p) => hex(colors[p]) === hex(colors[picked[0]]));
  const fromText =
    picked.length === 0
      ? "No keys picked"
      : same
        ? hex(colors[picked[0]])
        : "Differs per key";
  return (
    <ConsoleModule
      index="13"
      title="Key colours"
      part={KEYS}
      value={`${lit} of ${AULA_HERO84_KEYS.length} keys lit`}
    >
      <Hero84Map
        prefix="Colour "
        picked={picked}
        busy={busy}
        onToggle={toggle}
        tint={colors}
      />
      <div className="hero84-pick">
        <button
          type="button"
          className="console-read"
          disabled={busy}
          onClick={() => setPicked(AULA_HERO84_KEYS)}
        >
          All keys
        </button>
        <button
          type="button"
          className="console-read"
          disabled={busy || picked.length === 0}
          onClick={() => setPicked([])}
        >
          Clear selection
        </button>
      </div>
      <label className="via-range">
        Colour
        <input
          type="color"
          value={hex(color)}
          disabled={busy}
          aria-label="Key colour"
          onChange={(e) => setColor(rgbOf(e.target.value))}
        />
      </label>
      <ApplyRow
        from={fromText}
        to={`${hex(color)} on ${picked.length} key${picked.length === 1 ? "" : "s"}`}
        label="Apply key colour"
        changed={
          picked.length > 0 && picked.some((p) => hex(colors[p]) !== hex(color))
        }
        busy={busy}
        onApply={() =>
          onApply(Object.fromEntries(picked.map((p) => [p, color])))
        }
      />
      <p className="module-caption">
        Pick keys on the map, then a colour; black turns a key off. The bar
        under each key shows the colour the keyboard reports.
      </p>
    </ConsoleModule>
  );
}

function Hero84Remap({
  map,
  busy,
  onApply,
  onResetLayer,
}: {
  map: AulaHero84Keymap;
  busy: boolean;
  onApply: (r: AulaHero84Remap, label: string) => void;
  onResetLayer: (layer: number) => void;
}) {
  const [layer, setLayer] = useState(0);
  const [pos, setPos] = useState(1);
  const current = map.layers[layer][pos];
  const [pick, setPick] = useState(current);
  useEffect(() => setPick(current), [current, layer, pos]);
  const macros = map.macros ?? [];
  const m = readMacroAction(pick);
  const factory = AULA_HERO84_FACTORY[pos];
  const name = (a: number) => actionName(a, map.macros);
  const value = m ? `m:${m.index}` : String(pick);
  const where = `${keyLabel(pos)} on the ${AULA_HERO84_LAYERS[layer]} layer`;
  const off = Object.keys(AULA_HERO84_FACTORY).filter(
    (p) => map.layers[layer][Number(p)] !== AULA_HERO84_FACTORY[Number(p)],
  ).length;
  const onReset = () => onResetLayer(layer);
  return (
    <ConsoleModule
      index="15"
      title="Key remap"
      part={KEYS}
      value={`${AULA_HERO84_LAYERS[layer]} layer`}
    >
      <Segmented
        label="Layer"
        columns={3}
        value={layer}
        disabled={busy}
        onChange={setLayer}
        options={AULA_HERO84_LAYERS.map((n, v) => ({
          value: v,
          label: n,
          name: `${n} layer`,
          live: false,
        }))}
      />
      <Hero84Map prefix="Remap " picked={[pos]} busy={busy} onToggle={setPos} />
      <label className="setting-field">
        {where} does
        <select
          value={value}
          disabled={busy}
          aria-label="Key action"
          onChange={(e) => {
            const v = e.target.value;
            setPick(
              v.startsWith("m:")
                ? macroAction(Number(v.slice(2)), 1, 1)
                : Number(v),
            );
          }}
        >
          {!listed(current) && (
            <option value={readMacroAction(current) ? value : current}>
              {name(current)}
            </option>
          )}
          {AULA_HERO84_ACTIONS.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.items.map(([n, v]) => (
                <option key={v} value={String(v)}>
                  {n}
                </option>
              ))}
            </optgroup>
          ))}
          {macros.length > 0 && (
            <optgroup label="Macros">
              {macros.map((x, i) => (
                <option key={x.name} value={`m:${i}`}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      {m && (
        <Segmented
          label="Macro playback"
          columns={3}
          value={m.mode}
          disabled={busy}
          onChange={(mode) => setPick(macroAction(m.index, mode, 1))}
          options={AULA_HERO84_MACRO_MODES.map((x) => ({
            value: x.id,
            label: x.name,
            name: `Macro playback ${x.name.toLowerCase()}`,
            live: readMacroAction(current)?.mode === x.id,
          }))}
        />
      )}
      {m && m.mode === 1 && (
        <label className="setting-field">
          Times
          <input
            type="number"
            min={1}
            max={AULA_HERO84_MACRO_LIMITS.count}
            value={m.count}
            disabled={busy}
            aria-label="Macro runs"
            onChange={(e) => {
              const n = Math.round(Number(e.target.value)) || 1;
              const count = Math.min(
                AULA_HERO84_MACRO_LIMITS.count,
                Math.max(1, n),
              );
              setPick(macroAction(m.index, 1, count));
            }}
          />
        </label>
      )}
      <button
        type="button"
        className="console-read"
        disabled={busy || pick === factory}
        onClick={() => setPick(factory)}
      >
        {`Factory: ${name(factory)}`}
      </button>
      <ApplyRow
        from={name(current)}
        to={`${name(pick)}${m ? `, ${AULA_HERO84_MACRO_MODES.find((x) => x.id === m.mode)?.name.replace("N", String(m.count)) ?? ""}` : ""}`}
        label="Apply key action"
        changed={pick !== current && offeredAction(pos, pick, macros.length)}
        busy={busy}
        onApply={() => onApply({ layer, keys: { [pos]: pick } }, `${where}`)}
      />
      <ApplyRow
        from={
          layer === 0
            ? `${off} key${off === 1 ? "" : "s"} off factory`
            : `${AULA_HERO84_LAYERS[layer]} layer as set`
        }
        to="Keyboard defaults"
        label={`Reset the ${AULA_HERO84_LAYERS[layer]} layer`}
        changed={layer !== 0 || off > 0}
        busy={busy}
        onApply={onReset}
      />
      <p className="module-caption">
        Pick a key, then what it does. The Fn layer works while Fn is held, the
        Fn1 layer while a key set to Fn1 is held. Keep Fn on the Standard layer,
        or the Fn layers can no longer be reached. Factory is the key
        AULA&apos;s driver lists for this place. Reset returns the whole layer
        to the keyboard&apos;s defaults; the Standard layer is then checked
        against AULA&apos;s list, the Fn layers are shown as the keyboard reads
        them.
      </p>
    </ConsoleModule>
  );
}

const stepId = (s: { kind: number; value: number }) => `${s.kind}:${s.value}`;

/** MACRO page of AULA's driver, without recording. */
function Hero84Macros({
  map,
  busy,
  onApply,
}: {
  map: AulaHero84Keymap;
  busy: boolean;
  onApply: (list: AulaHero84Macro[]) => void;
}) {
  const saved = map.macros ?? [];
  const [draft, setDraft] = useState(saved);
  const [cur, setCur] = useState(0);
  useEffect(() => {
    setDraft(saved);
    setCur((c) => Math.min(c, Math.max(saved.length - 1, 0)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
  const lim = AULA_HERO84_MACRO_LIMITS;
  const bytes = encodeMacros(draft).length;
  const used = usedMacros(map);
  const macro = draft[cur];
  const edit = (m: AulaHero84Macro) =>
    setDraft(draft.map((x, i) => (i === cur ? m : x)));
  const setStep = (i: number, p: Partial<AulaHero84MacroStep>) =>
    macro &&
    edit({
      ...macro,
      steps: macro.steps.map((s, j) => (j === i ? { ...s, ...p } : s)),
    });
  const add = () => {
    let n = draft.length + 1;
    while (draft.some((x) => x.name === `Macro ${n}`)) n++;
    const press = { kind: MACRO_KEY, value: 0x04, delay: 20 };
    setDraft([
      ...draft,
      {
        name: `Macro ${n}`,
        steps: [
          { ...press, down: true },
          { ...press, down: false },
        ],
      },
    ]);
    setCur(draft.length);
  };
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  return (
    <ConsoleModule
      index="16"
      title="Macros"
      part={KEYS}
      value={`${saved.length} on the keyboard`}
    >
      {draft.length > 0 && (
        <Segmented
          label="Macro"
          columns={3}
          value={cur}
          disabled={busy}
          onChange={setCur}
          options={draft.map((x, i) => ({
            value: i,
            label: x.name || `Macro ${i + 1}`,
            name: `Edit macro ${i + 1}`,
            live: false,
          }))}
        />
      )}
      <button
        type="button"
        className="console-read"
        disabled={busy || draft.length >= lim.macros}
        onClick={add}
      >
        New macro
      </button>
      {macro && (
        <>
          <label className="setting-field">
            Name
            <input
              type="text"
              maxLength={lim.name}
              value={macro.name}
              disabled={busy}
              aria-label="Macro name"
              onChange={(e) => edit({ ...macro, name: e.target.value })}
            />
          </label>
          <ol className="hero84-steps" aria-label="Macro steps">
            {macro.steps.map((s, i) => (
              <li key={i}>
                <select
                  value={stepId(s)}
                  disabled={busy}
                  aria-label={`Step ${i + 1} key`}
                  onChange={(e) => {
                    const [kind, value] = e.target.value.split(":").map(Number);
                    setStep(i, { kind, value });
                  }}
                >
                  {AULA_HERO84_MACRO_KEYS.map(([n, kind, value]) => (
                    <option key={`${kind}:${value}`} value={`${kind}:${value}`}>
                      {n}
                    </option>
                  ))}
                </select>
                <select
                  value={s.down ? "down" : "up"}
                  disabled={busy}
                  aria-label={`Step ${i + 1} press or release`}
                  onChange={(e) =>
                    setStep(i, { down: e.target.value === "down" })
                  }
                >
                  <option value="down">Press</option>
                  <option value="up">Release</option>
                </select>
                <input
                  type="number"
                  min={0}
                  max={lim.delay}
                  value={s.delay}
                  disabled={busy}
                  aria-label={`Step ${i + 1} wait, ms`}
                  onChange={(e) =>
                    setStep(i, {
                      delay: Math.min(
                        lim.delay,
                        Math.max(0, Math.round(Number(e.target.value)) || 0),
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  className="console-read"
                  disabled={busy || macro.steps.length < 2}
                  aria-label={`Remove step ${i + 1}`}
                  onClick={() =>
                    edit({
                      ...macro,
                      steps: macro.steps.filter((_, j) => j !== i),
                    })
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="console-read"
            disabled={busy}
            onClick={() =>
              edit({
                ...macro,
                steps: [...macro.steps, { ...macro.steps.at(-1)! }],
              })
            }
          >
            Add step
          </button>
          <button
            type="button"
            className="console-read"
            disabled={busy || cur <= used || draft.length < 2}
            onClick={() => {
              setDraft(draft.filter((_, i) => i !== cur));
              setCur(Math.max(0, cur - 1));
            }}
          >
            Delete macro
          </button>
        </>
      )}
      <ApplyRow
        from={`${saved.length} macro${saved.length === 1 ? "" : "s"}`}
        to={`${draft.length} macro${draft.length === 1 ? "" : "s"}, ${bytes} of ${lim.bytes} bytes`}
        label="Apply macros"
        changed={changed && draft.length > 0 && bytes <= lim.bytes}
        busy={busy}
        onApply={() => onApply(draft)}
      />
      <p className="module-caption">
        A step presses or releases a key or a mouse button, then waits. BROKE
        does not record typing; add the steps by hand. Give a macro to a key
        under Key remap. A macro that a key plays, and any macro before it,
        cannot be deleted; at least one macro stays on the keyboard.
      </p>
    </ConsoleModule>
  );
}

type Hero84All = {
  main: AulaHero84State;
  map: AulaHero84Keymap | null;
  mapError: string;
};
type Hero84Any =
  | AulaHero84Change
  | { kind: "remap"; value: AulaHero84Remap }
  | { kind: "macros"; value: AulaHero84Macro[] }
  | { kind: "advanced"; value: AulaHero84AdvancedChange }
  | { kind: "resetLayer"; value: number };

type AdvancedKind = "TGL" | "MT" | "END" | "SOCD" | "DKS" | "MPT";
const ADVANCED_KINDS: { type: AdvancedKind; name: string; note: string }[] = [
  {
    type: "TGL",
    name: "Toggle (TGL)",
    note: "A tap keeps the action held until the next tap; holding the key past the hold time works as a normal press.",
  },
  {
    type: "MT",
    name: "Hold / tap (MT)",
    note: "One action when the key is held past the hold time, another when it is tapped.",
  },
  {
    type: "END",
    name: "On release (END)",
    note: "The key sends the action when it is released.",
  },
  {
    type: "SOCD",
    name: "SOCD pair",
    note: "Pairs this key with another and decides what is sent while both are down.",
  },
  {
    type: "DKS",
    name: "Dynamic keystroke (DKS)",
    note: "Up to four actions, each tapped or held across the four phases of a press: going down, bottoming out, lifting from the bottom and letting go.",
  },
  {
    type: "MPT",
    name: "Multi-point (MPT)",
    note: "Up to three actions, each sent when the key passes its own depth.",
  },
];
const depthText = (um: number) => `${(um / 1000).toFixed(um % 10 ? 3 : 2)} mm`;
type DksDraft = { action: number; marks: [number, number, number, number] };
const EMPTY_DKS: DksDraft[] = [0, 1, 2, 3].map((i) => ({
  action: i === 0 ? 0x04 : 0,
  marks: i === 0 ? [1, 0, 0, 0] : [0, 0, 0, 0],
}));

/** Catalog actions only, as AULA's advanced key editor takes them. */
function ActionSelect({
  label,
  value,
  busy,
  onChange,
}: {
  label: string;
  value: number;
  busy: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className="setting-field">
      {label}
      <select
        value={listed(value) ? String(value) : ""}
        disabled={busy}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {!listed(value) && <option value="">Pick an action</option>}
        {AULA_HERO84_ACTIONS.map((g) => (
          <optgroup key={g.group} label={g.group}>
            {g.items.map(([n, v]) => (
              <option key={v} value={String(v)}>
                {n}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

const advancedText = (a: AulaHero84Advanced | null) => {
  if (!a) return "None";
  if (a.type === "TGL") return `Toggle ${actionName(a.action)}, ${a.hold} ms`;
  if (a.type === "MT")
    return `Hold ${actionName(a.held)} after ${a.hold} ms, tap ${actionName(a.tapped)}`;
  if (a.type === "END") return `On release ${actionName(a.action)}`;
  if (a.type === "SOCD")
    return `SOCD ${keyLabel(a.keys[0])} + ${keyLabel(a.keys[1])}, ${
      AULA_HERO84_SOCD_MODES.find((m) => m.id === a.mode)?.name ??
      `mode ${a.mode}`
    }`;
  if (a.type === "DKS")
    return `DKS ${a.points.map(depthText).join(" / ")}: ${
      a.slots
        .filter((s) => s.action !== 0)
        .map((s) => actionName(s.action))
        .join(", ") || "no actions"
    }`;
  if (a.type === "MPT")
    return `MPT ${a.steps
      .map((s) => `${actionName(s.action)} at ${depthText(s.depth)}`)
      .join(", ")}`;
  return `Type ${a.code}, set in AULA's driver`;
};

function DepthRange({
  label,
  value,
  step,
  busy,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  busy: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className="via-range">
      {label} <b>{depthText(value)}</b>
      <input
        type="range"
        className="dpi-slider"
        min={AULA_HERO84_DEPTH.min}
        max={AULA_HERO84_DEPTH.max}
        step={step}
        value={value}
        disabled={busy}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

/** AULA's DKS editor as selects: one row per slot, one select per phase. */
function DksEditor({
  points,
  slots,
  step,
  busy,
  onPoints,
  onSlots,
}: {
  points: [number, number, number, number];
  slots: DksDraft[];
  step: number;
  busy: boolean;
  onPoints: (p: [number, number, number, number]) => void;
  onSlots: (s: DksDraft[]) => void;
}) {
  const setSlot = (i: number, s: DksDraft) =>
    onSlots(slots.map((x, j) => (j === i ? s : x)));
  return (
    <>
      {AULA_HERO84_DKS_PHASES.map((p, i) => (
        <DepthRange
          key={p}
          label={`${p} depth`}
          value={points[i]}
          step={step}
          busy={busy}
          onChange={(v) =>
            onPoints(points.map((x, j) => (j === i ? v : x)) as typeof points)
          }
        />
      ))}
      {slots.map((s, i) => (
        <div key={i} className="hero84-slot">
          <ActionSelect
            label={`DKS slot ${i + 1}`}
            value={s.action}
            busy={busy}
            onChange={(a) =>
              setSlot(i, { action: a, marks: a ? s.marks : [0, 0, 0, 0] })
            }
          />
          <div className="hero84-phases">
            {AULA_HERO84_DKS_PHASES.map((p, ph) => (
              <label key={p} className="setting-field">
                {p}
                <select
                  value={s.marks[ph]}
                  disabled={busy || s.action === 0}
                  aria-label={`DKS slot ${i + 1}, ${p}`}
                  onChange={(e) => {
                    const marks = [...s.marks] as DksDraft["marks"];
                    marks[ph] = Number(e.target.value);
                    setSlot(i, { ...s, marks });
                  }}
                >
                  {AULA_HERO84_DKS_MARKS.filter((m) => {
                    const marks = [...s.marks];
                    marks[ph] = m.id;
                    return dksMarksValid(marks);
                  }).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

/** Advanced Keys page of AULA's driver: TGL, MT, END, SOCD, DKS and MPT. */
function Hero84Advanced({
  map,
  step,
  busy,
  onApply,
}: {
  map: AulaHero84Keymap;
  /** Depth step in µm; DKS and MPT are not offered without it. */
  step: number | null;
  busy: boolean;
  onApply: (c: AulaHero84AdvancedChange, label: string) => void;
}) {
  const adv = map.advanced!;
  const [layer, setLayer] = useState(0);
  const [pos, setPos] = useState(1);
  const [type, setType] = useState<AdvancedKind>("MT");
  const [first, setFirst] = useState(0x00010000);
  const [second, setSecond] = useState(0x29);
  const [hold, setHold] = useState(AULA_HERO84_HOLD.default);
  const [other, setOther] = useState(45);
  const [mode, setMode] = useState(1);
  const [points, setPoints] = useState(
    AULA_HERO84_DKS_POINTS as [number, number, number, number],
  );
  const [slots, setSlots] = useState(EMPTY_DKS);
  const [mpt, setMpt] = useState(
    AULA_HERO84_MPT_DEPTHS.map((depth, i) => ({
      action: i === 0 ? 0x04 : 0,
      depth,
    })),
  );
  const kinds = ADVANCED_KINDS.filter(
    (x) => step || (x.type !== "DKS" && x.type !== "MPT"),
  );
  const cur = adv[layer][pos] ?? null;
  const where = `${keyLabel(pos)} on the ${AULA_HERO84_LAYERS[layer]} layer`;
  const mptSteps = mpt.filter((s) => s.action !== 0);
  const draft: AulaHero84AdvancedChange["set"] =
    type === "TGL"
      ? { type, action: first, hold }
      : type === "MT"
        ? { type, held: first, tapped: second, hold }
        : type === "END"
          ? { type, action: first }
          : type === "DKS"
            ? { type, points, slots }
            : type === "MPT"
              ? { type, steps: mptSteps }
              : { type, keys: [pos, other], mode };
  const ready =
    type === "DKS"
      ? slots.every((s) => dksMarksValid(s.marks)) &&
        slots.some((s) => s.action !== 0 && s.marks.some((m) => m))
      : type === "MPT"
        ? mptSteps.length > 0
        : listed(first) &&
          (type !== "MT" || listed(second)) &&
          (type !== "SOCD" || (other !== pos && !adv[layer][other]));
  const kind = kinds.find((x) => x.type === type) ?? kinds[0];
  const used = Object.keys(adv[layer]).length;
  return (
    <ConsoleModule
      index="17"
      title="Advanced keys"
      part={KEYS}
      value={`${used} on the ${AULA_HERO84_LAYERS[layer]} layer`}
    >
      <Segmented
        label="Advanced key layer"
        columns={3}
        value={layer}
        disabled={busy}
        onChange={setLayer}
        options={AULA_HERO84_LAYERS.map((n, v) => ({
          value: v,
          label: n,
          name: `Advanced keys on the ${n} layer`,
          live: false,
        }))}
      />
      <Hero84Map
        prefix="Advanced "
        picked={[pos]}
        busy={busy}
        onToggle={setPos}
      />
      <p className="console-note">{`${where}: ${advancedText(cur)}.`}</p>
      {cur ? (
        <ApplyRow
          from={advancedText(cur)}
          to="None"
          label="Remove advanced key"
          changed
          busy={busy}
          onApply={() =>
            onApply({ layer, pos, set: null }, `Advanced key on ${where}`)
          }
        />
      ) : (
        <>
          <Segmented
            label="Advanced key type"
            columns={2}
            value={kinds.indexOf(kind)}
            disabled={busy}
            onChange={(i) => setType(kinds[i].type)}
            options={kinds.map((x, i) => ({
              value: i,
              label: x.name,
              name: x.name,
              live: false,
            }))}
          />
          <p className="module-caption">{kind.note}</p>
          {type === "DKS" && step && (
            <DksEditor
              points={points}
              slots={slots}
              step={step}
              busy={busy}
              onPoints={setPoints}
              onSlots={setSlots}
            />
          )}
          {type === "MPT" &&
            step &&
            mpt.map((s, i) => (
              <div key={i} className="hero84-slot">
                <ActionSelect
                  label={`MPT action ${i + 1}`}
                  value={s.action}
                  busy={busy}
                  onChange={(action) =>
                    setMpt(mpt.map((x, j) => (j === i ? { ...x, action } : x)))
                  }
                />
                <DepthRange
                  label={`MPT depth ${i + 1}`}
                  value={s.depth}
                  step={step}
                  busy={busy}
                  onChange={(depth) =>
                    setMpt(mpt.map((x, j) => (j === i ? { ...x, depth } : x)))
                  }
                />
              </div>
            ))}
          {(type === "TGL" || type === "MT" || type === "END") && (
            <ActionSelect
              label={type === "MT" ? "When held" : "Action"}
              value={first}
              busy={busy}
              onChange={setFirst}
            />
          )}
          {type === "MT" && (
            <ActionSelect
              label="When tapped"
              value={second}
              busy={busy}
              onChange={setSecond}
            />
          )}
          {(type === "MT" || type === "TGL") && (
            <label className="via-range">
              Hold time <b>{`${hold} ms`}</b>
              <input
                type="range"
                className="dpi-slider"
                min={AULA_HERO84_HOLD.min}
                max={AULA_HERO84_HOLD.max}
                step={10}
                value={hold}
                disabled={busy}
                aria-label="Hold time"
                onChange={(e) => setHold(Number(e.target.value))}
              />
            </label>
          )}
          {type === "SOCD" && (
            <>
              <label className="setting-field">
                {`Second key (key 1 is ${keyLabel(pos)})`}
                <select
                  value={other}
                  disabled={busy}
                  aria-label="Second key"
                  onChange={(e) => setOther(Number(e.target.value))}
                >
                  {HERO84_ROWS.flat()
                    .filter(([, p]) => p !== pos)
                    .map(([n, p]) => (
                      <option key={p} value={p}>
                        {n}
                      </option>
                    ))}
                </select>
              </label>
              <Segmented
                label="When both are down"
                columns={2}
                value={mode}
                disabled={busy}
                onChange={setMode}
                options={AULA_HERO84_SOCD_MODES.map((m) => ({
                  value: m.id,
                  label: m.name,
                  name: `SOCD ${m.name.toLowerCase()}`,
                  live: false,
                }))}
              />
            </>
          )}
          <ApplyRow
            from="None"
            to={advancedText(draft)}
            label="Apply advanced key"
            changed={ready}
            busy={busy}
            onApply={() =>
              onApply({ layer, pos, set: draft }, `Advanced key on ${where}`)
            }
          />
        </>
      )}
      <p className="module-caption">
        A key takes one advanced function; remove it before setting another. DKS
        and MPT depths count in the rapid trigger step the keyboard reports
        {step ? ` (${step / 1000} mm)` : ""}. A DKS whose phases AULA&apos;s
        editor would not draw is shown and can be removed, not edited.
      </p>
    </ConsoleModule>
  );
}

/** Keymap read on its own, so the other settings work when it fails. */
async function hero84Keymap(hid: AulaHero84Hid) {
  try {
    return { map: await readAulaHero84Keymap(hid), mapError: "" };
  } catch (e) {
    return {
      map: null,
      mapError: e instanceof Error ? e.message : "The keyboard did not answer.",
    };
  }
}

/** AULA HERO84 HE by cable (aulaHero84.ts, aulaHero84Keymap.ts). */
export function AulaHero84Console({ device }: { device: Device }) {
  const [all, setAll] = useState<Hero84All | null>(null);
  const allRef = useRef<Hero84All | null>(null);
  allRef.current = all;
  const s = all?.main ?? null;
  /** null: every key (Global settings); else the keys picked on the map. */
  const [picked, setPicked] = useState<number[] | null>(null);
  const [sw, setSw] = useState(8);
  const [act, setAct] = useState(1500);
  const [rt, setRt] = useState(0);
  const [split, setSplit] = useState(false);
  const [press, setPress] = useState(300);
  const [release, setRelease] = useState(300);
  const [deadOn, setDeadOn] = useState(true);
  const [top, setTop] = useState(AULA_HERO84_DEAD_TOP_MIN);
  const [bottom, setBottom] = useState(0);
  const k = useKeyboard<Hero84All, Hero84Any>(
    device,
    aulaHero84Interface,
    async (hid: AulaHero84Hid) => ({
      main: await readAulaHero84(hid),
      ...(await hero84Keymap(hid)),
    }),
    async (hid: AulaHero84Hid, c) => {
      const was = allRef.current!;
      if (c.kind === "remap")
        return { ...was, map: await remapAulaHero84(hid, c.value) };
      if (c.kind === "macros")
        return { ...was, map: await saveAulaHero84Macros(hid, c.value) };
      if (c.kind === "advanced")
        return { ...was, map: await setAulaHero84Advanced(hid, c.value) };
      if (c.kind === "resetLayer")
        return { ...was, map: await resetAulaHero84Layer(hid, c.value) };
      const main = await applyAulaHero84(hid, c);
      // Keys and macros belong to the profile.
      return c.kind === "profile"
        ? { main, ...(await hero84Keymap(hid)) }
        : { ...was, main };
    },
    setAll,
  );
  const map = all?.map ?? null;
  const t = s?.travel ?? null;
  const targets = picked ?? AULA_HERO84_KEYS;
  const sum = t && targets.length ? summarizeHero84(t, targets) : null;
  const scopeKey = `${targets.join(",")}|${JSON.stringify(sum)}`;
  useEffect(() => {
    if (!sum) return;
    if (sum.switchId !== null) setSw(sum.switchId);
    if (sum.actuation !== null) setAct(sum.actuation);
    if (sum.rtMode !== null) setRt(sum.rtMode);
    if (sum.press) setPress(sum.press);
    if (sum.release) setRelease(sum.release);
    setSplit(!!sum.press && !!sum.release && sum.press !== sum.release);
    if (sum.deadOn !== null) setDeadOn(sum.deadOn);
    if (sum.deadTop !== null) setTop(sum.deadTop);
    if (sum.deadBottom !== null) setBottom(sum.deadBottom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey]);
  const keys = picked ?? undefined;
  const where = picked
    ? `${picked.length} key${picked.length === 1 ? "" : "s"}`
    : "all keys";
  const toggleKey = (pos: number) =>
    setPicked((p) =>
      !p ? [pos] : p.includes(pos) ? p.filter((x) => x !== pos) : [...p, pos],
    );
  const rtName = (m: number | null) =>
    m === null
      ? "Differs per key"
      : (AULA_HERO84_RT_MODES[m] ?? `Other (${m})`);
  const swName = (id: number | null) =>
    id === null
      ? "Differs per key"
      : (AULA_HERO84_SWITCHES.find((x) => x.id === id)?.name ??
        `Switch ID ${id}`);
  const onOff = (v: boolean | null) =>
    v === null ? "Differs per key" : v ? "On" : "Off";
  const pressNow = split ? press : release;
  return (
    <Shell
      title="AULA HERO84 HE"
      kicker="AULA · magnetic switches"
      live={!!s}
      busy={k.busy}
      error={k.error}
      done={k.done}
      onRetry={k.load}
    >
      <p className="console-note">
        Connect by cable. BROKE first reads the keyboard&apos;s model code and
        works only with the HERO84. The commands are those of AULA&apos;s web
        driver (hub.aulacn.com), as decoded by OpenAula; the lighting commands
        were run on a real HERO84 by hero84-rgb-studio. BROKE has not run them
        on a HERO84, so it keeps a change only if the keyboard reads it back.
      </p>
      {s && (
        <Choice
          index={1}
          title="Profile"
          part={PCB}
          current={s.profile}
          options={Array.from({ length: AULA_HERO84_PROFILES }, (_, i) => i)}
          show={(v) =>
            s.names?.[v] ? `${v + 1}: ${s.names[v]}` : `Profile ${v + 1}`
          }
          label="Apply profile"
          busy={k.busy}
          onApply={(v) => k.apply({ kind: "profile", value: v }, "Profile")}
        />
      )}
      {s?.firmware != null && (
        <p className="console-note">
          {`Firmware 0x${s.firmware.toString(16).padStart(4, "0")}, as AULA's driver reads it.`}
        </p>
      )}
      {s && !t && (
        <p className="console-note">
          The keyboard reports a travel unit BROKE does not know, so switches,
          actuation, rapid trigger and dead zones stay in the AULA driver.
        </p>
      )}
      {s && t && (
        <ConsoleModule
          index="02"
          title="Keys to set"
          part={KEYS}
          value={picked ? where : "Global settings"}
        >
          <Segmented
            label="Keys to set"
            columns={2}
            value={picked ? 1 : 0}
            disabled={k.busy}
            onChange={(v) => setPicked(v ? [] : null)}
            options={["Global settings", "Individual settings"].map(
              (name, v) => ({
                value: v,
                label: name,
                name,
                live: (picked !== null) === (v === 1),
              }),
            )}
          />
          <Hero84Map picked={picked} busy={k.busy} onToggle={toggleKey} />
          <p className="console-note">
            {picked
              ? picked.length
                ? `The settings below apply to the ${where} picked, in profile ${s.profile + 1}.`
                : "Pick keys on the map."
              : `The settings below apply to all 84 keys of profile ${s.profile + 1}. Click a key to set keys one by one.`}{" "}
            The keyboard counts travel in steps of {t.unit / 1000} mm.
          </p>
        </ConsoleModule>
      )}
      {s && t && sum && (
        <ConsoleModule
          index="03"
          title="Switch"
          part={KEYS}
          value={swName(sum.switchId)}
        >
          <Segmented
            label="Switch"
            columns={2}
            value={sw}
            disabled={k.busy}
            onChange={setSw}
            options={AULA_HERO84_SWITCHES.map((x) => ({
              value: x.id,
              label: x.name,
              name: `Switch ${x.name}`,
              live: sum.switchId === x.id,
            }))}
          />
          <p className="console-note">
            Pick the switches fitted in these keys. The keyboard uses the choice
            to turn magnet readings into travel. Turn the keyboard off before
            changing switches.
          </p>
          <ApplyRow
            from={swName(sum.switchId)}
            to={swName(sw)}
            label="Apply switch"
            changed={sum.switchId !== sw}
            busy={k.busy}
            onApply={() =>
              k.apply({ kind: "switch", value: sw, keys }, "Switch")
            }
          />
        </ConsoleModule>
      )}
      {s && t && sum && (
        <ConsoleModule
          index="04"
          title="Actuation point"
          part={KEYS}
          value={mmOf(sum.actuation, t.unit)}
        >
          <Distance
            label="Actuation"
            value={act}
            {...AULA_HERO84_TRAVEL.actuation}
            unit={t.unit}
            busy={k.busy}
            onChange={setAct}
          />
          <ApplyRow
            from={mmOf(sum.actuation, t.unit)}
            to={mmOf(act, t.unit)}
            label="Apply actuation"
            changed={sum.actuation !== act}
            busy={k.busy}
            onApply={() =>
              k.apply(
                { kind: "actuation", value: act, keys },
                "Actuation point",
              )
            }
          />
        </ConsoleModule>
      )}
      {s && t && sum && (
        <ConsoleModule
          index="05"
          title="Rapid trigger"
          part={KEYS}
          value={rtName(sum.rtMode)}
        >
          <Segmented
            label="Rapid trigger"
            columns={3}
            value={rt}
            disabled={k.busy}
            onChange={setRt}
            options={AULA_HERO84_RT_MODES.map((name, v) => ({
              value: v,
              label: name,
              name: `Rapid trigger ${name.toLowerCase()}`,
              live: sum.rtMode === v,
            }))}
          />
          {rt !== 0 && (
            <Segmented
              label="Press and release sensitivity"
              columns={2}
              value={split ? 1 : 0}
              disabled={k.busy}
              onChange={(v) => setSplit(v === 1)}
              options={["Same", "Separate"].map((name, v) => ({
                value: v,
                label: name,
                name: `${name} press and release sensitivity`,
                live: false,
              }))}
            />
          )}
          {rt !== 0 && split && (
            <Distance
              label="Press sensitivity"
              value={press}
              min={t.rtUnit}
              max={AULA_HERO84_TRAVEL.rapidTrigger.max}
              unit={t.rtUnit}
              busy={k.busy}
              onChange={setPress}
            />
          )}
          {rt !== 0 && (
            <Distance
              label={split ? "Release sensitivity" : "Sensitivity"}
              value={release}
              min={t.rtUnit}
              max={AULA_HERO84_TRAVEL.rapidTrigger.max}
              unit={t.rtUnit}
              busy={k.busy}
              onChange={setRelease}
            />
          )}
          <ApplyRow
            from={`${rtName(sum.rtMode)}${
              sum.rtMode
                ? `, ${mmOf(sum.press, t.rtUnit)} / ${mmOf(sum.release, t.rtUnit)}`
                : ""
            }`}
            to={`${rtName(rt)}${
              rt
                ? `, ${mmOf(pressNow, t.rtUnit)} / ${mmOf(release, t.rtUnit)}`
                : ""
            }`}
            label="Apply rapid trigger"
            changed={
              sum.rtMode !== rt ||
              (rt !== 0 && (sum.press !== pressNow || sum.release !== release))
            }
            busy={k.busy}
            onApply={() =>
              k.apply(
                {
                  kind: "rapidTrigger",
                  mode: rt,
                  press: pressNow,
                  release,
                  keys,
                },
                "Rapid trigger",
              )
            }
          />
        </ConsoleModule>
      )}
      {s && t && sum && (
        <ConsoleModule
          index="06"
          title="Dead zones"
          part={KEYS}
          value={
            sum.deadOn === false
              ? "Off"
              : `${mmOf(sum.deadTop, t.unit)} / ${mmOf(sum.deadBottom, t.unit)}`
          }
        >
          <Segmented
            label="Dead zones"
            columns={2}
            value={deadOn ? 1 : 0}
            disabled={k.busy}
            onChange={(v) => {
              setDeadOn(v === 1);
              if (v === 1 && top < AULA_HERO84_DEAD_TOP_MIN)
                setTop(AULA_HERO84_DEAD_TOP_MIN);
            }}
            options={[0, 1].map((v) => ({
              value: v,
              label: v ? "On" : "Off",
              name: `Dead zones ${v ? "on" : "off"}`,
              live: sum.deadOn === (v === 1),
            }))}
          />
          {deadOn && (
            <Distance
              label="Top dead zone"
              value={top}
              min={AULA_HERO84_DEAD_TOP_MIN}
              max={AULA_HERO84_TRAVEL.deadZone.max}
              unit={t.unit}
              busy={k.busy}
              onChange={setTop}
            />
          )}
          {deadOn && (
            <Distance
              label="Bottom dead zone"
              value={bottom}
              {...AULA_HERO84_TRAVEL.deadZone}
              unit={t.unit}
              busy={k.busy}
              onChange={setBottom}
            />
          )}
          <p className="console-note">
            The top dead zone guards against false presses, the bottom one
            against keys dropping out. Off, the keyboard uses the switch&apos;s
            own margins.
          </p>
          <ApplyRow
            from={`${onOff(sum.deadOn)}, ${mmOf(sum.deadTop, t.unit)} / ${mmOf(sum.deadBottom, t.unit)}`}
            to={`${deadOn ? "On" : "Off"}, ${mmOf(top, t.unit)} / ${mmOf(bottom, t.unit)}`}
            label="Apply dead zones"
            changed={
              sum.deadOn !== deadOn ||
              (deadOn && (sum.deadTop !== top || sum.deadBottom !== bottom))
            }
            busy={k.busy}
            onApply={() =>
              k.apply(
                {
                  kind: "deadZone",
                  enabled: deadOn,
                  top,
                  bottom,
                  keys,
                },
                "Dead zones",
              )
            }
          />
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={7}
          title="Response rate"
          part={PCB}
          current={s.hertz ?? 0}
          options={AULA_HERO84_RATES}
          columns={2}
          show={(v) => (v ? `${v} Hz` : "Unknown")}
          label="Apply response rate"
          busy={k.busy}
          onApply={(v) =>
            k.apply({ kind: "polling", value: v }, "Response rate")
          }
        />
      )}
      {s &&
        HERO84_TOGGLES.map((w, i) => (
          <Choice
            key={w.kind}
            index={i + 8}
            title={w.title}
            part={PCB}
            current={Number(s[w.kind])}
            options={[0, 1]}
            show={(v) => (v ? w.on : w.off)}
            label={`Apply ${w.title.toLowerCase()}`}
            busy={k.busy}
            onApply={(v) => k.apply({ kind: w.kind, value: v === 1 }, w.title)}
          />
        ))}
      {s && (
        <Lighting
          index="12"
          title="Key lighting"
          zone="keys"
          current={s.keys}
          busy={k.busy}
          onApply={(value) => k.apply({ kind: "keys", value }, "Key lighting")}
        />
      )}
      {s?.colors && (
        <Hero84Colors
          colors={s.colors}
          busy={k.busy}
          onApply={(value) => k.apply({ kind: "colors", value }, "Key colours")}
        />
      )}
      {s && !s.colors && (
        <p className="console-note">
          Pick Per-key Color in Key lighting to colour single keys.
        </p>
      )}
      {s && (
        <Lighting
          index="14"
          title="Side light bar"
          zone="side"
          current={s.side}
          busy={k.busy}
          onApply={(value) =>
            k.apply({ kind: "side", value }, "Side light bar")
          }
        />
      )}
      {s && map && (
        <Hero84Remap
          map={map}
          busy={k.busy}
          onApply={(value, label) => k.apply({ kind: "remap", value }, label)}
          onResetLayer={(value) =>
            k.apply(
              { kind: "resetLayer", value },
              `${AULA_HERO84_LAYERS[value]} layer reset`,
            )
          }
        />
      )}
      {s && map && map.macros && (
        <Hero84Macros
          map={map}
          busy={k.busy}
          onApply={(value) => k.apply({ kind: "macros", value }, "Macros")}
        />
      )}
      {s && map && map.advanced && (
        <Hero84Advanced
          map={map}
          step={s.travel?.rtUnit ?? null}
          busy={k.busy}
          onApply={(value, label) =>
            k.apply({ kind: "advanced", value }, label)
          }
        />
      )}
      {s?.names && (
        <Hero84Names
          names={s.names}
          current={s.profile}
          busy={k.busy}
          onApply={(profile, value) =>
            k.apply(
              { kind: "profileName", profile, value },
              `Profile ${profile + 1} name`,
            )
          }
        />
      )}
      {s && map && !map.advanced && (
        <p className="console-note">
          The keyboard did not answer the advanced key read, so advanced keys
          stay in the AULA driver.
        </p>
      )}
      {s && !map && all?.mapError && (
        <p className="console-note">
          {`The key layout could not be read (${all.mapError}), so key remapping and macros stay in the AULA driver.`}
        </p>
      )}
      {s && map && !map.macros && map.macroNote && (
        <p className="console-note">{map.macroNote}</p>
      )}
      {s && (
        <p className="console-note">
          Not here yet: calibration mode and the live travel view (they touch
          the stored sensor range), macro recording and rhythm lighting (it runs
          through a Windows service of AULA&apos;s driver). Use the AULA driver
          for those.
        </p>
      )}
    </Shell>
  );
}
