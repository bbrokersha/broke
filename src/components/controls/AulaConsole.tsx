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
  AULA_HERO84_EFFECTS,
  AULA_HERO84_NO_COLOR,
  AULA_HERO84_NO_SPEED,
  AULA_HERO84_PROFILES,
  AULA_HERO84_RT_MODES,
  AULA_HERO84_SIDE_MODES,
  AULA_HERO84_SPEED,
  AULA_HERO84_TRAVEL,
  applyAulaHero84,
  aulaHero84Interface,
  type AulaHero84Light,
  readAulaHero84,
  type AulaHero84Change,
  type AulaHero84Hid,
  type AulaHero84State,
  type AulaHero84Toggle,
} from "@/services/hardware/aulaHero84";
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

const HERO84_SWITCHES: {
  kind: AulaHero84Toggle;
  title: string;
  off: string;
  on: string;
}[] = [
  { kind: "winLock", title: "Windows key lock", off: "Off", on: "Locked" },
  { kind: "mac", title: "System mode", off: "Windows", on: "Mac" },
  {
    kind: "combo",
    title: "Key combination optimisation",
    off: "Off",
    on: "On",
  },
  {
    kind: "autoCalibration",
    title: "Automatic calibration",
    off: "Off",
    on: "On",
  },
];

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

/** AULA HERO84 HE by cable (aulaHero84.ts). */
export function AulaHero84Console({ device }: { device: Device }) {
  const [s, setS] = useState<AulaHero84State | null>(null);
  const [act, setAct] = useState(1500);
  const [rt, setRt] = useState(0);
  const [press, setPress] = useState(300);
  const [release, setRelease] = useState(300);
  const [top, setTop] = useState(0);
  const [bottom, setBottom] = useState(0);
  const adopt = (x: AulaHero84State) => {
    setS(x);
    const t = x.travel;
    if (!t) return;
    if (t.actuation !== null) setAct(t.actuation);
    if (t.rtMode !== null) setRt(t.rtMode);
    if (t.press) setPress(t.press);
    if (t.release) setRelease(t.release);
    if (t.deadTop !== null) setTop(t.deadTop);
    if (t.deadBottom !== null) setBottom(t.deadBottom);
  };
  const k = useKeyboard<AulaHero84State, AulaHero84Change>(
    device,
    aulaHero84Interface,
    (hid) => readAulaHero84(hid as AulaHero84Hid),
    (hid, c) => applyAulaHero84(hid as AulaHero84Hid, c),
    adopt,
  );
  const t = s?.travel ?? null;
  const rtName = (m: number | null) =>
    m === null
      ? "Differs per key"
      : (AULA_HERO84_RT_MODES[m] ?? `Other (${m})`);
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
          show={(v) => `Profile ${v + 1}`}
          label="Apply profile"
          busy={k.busy}
          onApply={(v) => k.apply({ kind: "profile", value: v }, "Profile")}
        />
      )}
      {s && !t && (
        <p className="console-note">
          The keyboard reports a travel unit BROKE does not know, so actuation,
          rapid trigger and dead zones stay in the AULA driver.
        </p>
      )}
      {s && t && (
        <p className="console-note">
          Travel settings below apply to all 84 keys of profile {s.profile + 1}.
          The keyboard counts travel in steps of {t.unit / 1000} mm.
        </p>
      )}
      {s && t && (
        <ConsoleModule
          index="02"
          title="Actuation point"
          part={KEYS}
          value={mmOf(t.actuation, t.unit)}
        >
          <Distance
            label="Actuation, all keys"
            value={act}
            {...AULA_HERO84_TRAVEL.actuation}
            unit={t.unit}
            busy={k.busy}
            onChange={setAct}
          />
          <ApplyRow
            from={mmOf(t.actuation, t.unit)}
            to={mmOf(act, t.unit)}
            label="Apply actuation"
            changed={t.actuation !== act}
            busy={k.busy}
            onApply={() =>
              k.apply({ kind: "actuation", value: act }, "Actuation point")
            }
          />
        </ConsoleModule>
      )}
      {s && t && (
        <ConsoleModule
          index="03"
          title="Rapid trigger"
          part={KEYS}
          value={rtName(t.rtMode)}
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
              live: t.rtMode === v,
            }))}
          />
          {rt !== 0 && (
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
              label="Release sensitivity"
              value={release}
              min={t.rtUnit}
              max={AULA_HERO84_TRAVEL.rapidTrigger.max}
              unit={t.rtUnit}
              busy={k.busy}
              onChange={setRelease}
            />
          )}
          <ApplyRow
            from={`${rtName(t.rtMode)}${
              t.rtMode
                ? `, ${mmOf(t.press, t.rtUnit)} / ${mmOf(t.release, t.rtUnit)}`
                : ""
            }`}
            to={`${rtName(rt)}${
              rt
                ? `, ${mmOf(press, t.rtUnit)} / ${mmOf(release, t.rtUnit)}`
                : ""
            }`}
            label="Apply rapid trigger"
            changed={
              t.rtMode !== rt ||
              (rt !== 0 && (t.press !== press || t.release !== release))
            }
            busy={k.busy}
            onApply={() =>
              k.apply(
                { kind: "rapidTrigger", mode: rt, press, release },
                "Rapid trigger",
              )
            }
          />
        </ConsoleModule>
      )}
      {s && t && (
        <ConsoleModule
          index="04"
          title="Dead zones"
          part={KEYS}
          value={`${mmOf(t.deadTop, t.unit)} / ${mmOf(t.deadBottom, t.unit)}`}
        >
          <Distance
            label="Top dead zone"
            value={top}
            {...AULA_HERO84_TRAVEL.deadZone}
            unit={t.unit}
            busy={k.busy}
            onChange={setTop}
          />
          <Distance
            label="Bottom dead zone"
            value={bottom}
            {...AULA_HERO84_TRAVEL.deadZone}
            unit={t.unit}
            busy={k.busy}
            onChange={setBottom}
          />
          <ApplyRow
            from={`${mmOf(t.deadTop, t.unit)} / ${mmOf(t.deadBottom, t.unit)}`}
            to={`${mmOf(top, t.unit)} / ${mmOf(bottom, t.unit)}`}
            label="Apply dead zones"
            changed={t.deadTop !== top || t.deadBottom !== bottom}
            busy={k.busy}
            onApply={() =>
              k.apply({ kind: "deadZone", top, bottom }, "Dead zones")
            }
          />
        </ConsoleModule>
      )}
      {s &&
        HERO84_SWITCHES.map((w, i) => (
          <Choice
            key={w.kind}
            index={i + 5}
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
          index="09"
          title="Key lighting"
          zone="keys"
          current={s.keys}
          busy={k.busy}
          onApply={(value) => k.apply({ kind: "keys", value }, "Key lighting")}
        />
      )}
      {s && (
        <Lighting
          index="10"
          title="Side light bar"
          zone="side"
          current={s.side}
          busy={k.busy}
          onApply={(value) =>
            k.apply({ kind: "side", value }, "Side light bar")
          }
        />
      )}
      {s && (
        <p className="console-note">
          Polling rate is not offered: AULA&apos;s two drivers number its levels
          in opposite orders, and nothing shows which one this keyboard uses.
          Per-key values, macros and remapping stay in the AULA driver.
        </p>
      )}
    </Shell>
  );
}
