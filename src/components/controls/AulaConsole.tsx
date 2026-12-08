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
  applyAulaHero84,
  aulaHero84Interface,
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
  { kind: "debounce", title: "Magnetic debounce", off: "Off", on: "On" },
  {
    kind: "autoCalibration",
    title: "Automatic calibration",
    off: "Off",
    on: "On",
  },
];

/** AULA HERO84 HE by cable (aulaHero84.ts). */
export function AulaHero84Console({ device }: { device: Device }) {
  const [s, setS] = useState<AulaHero84State | null>(null);
  const k = useKeyboard<AulaHero84State, AulaHero84Change>(
    device,
    aulaHero84Interface,
    (hid) => readAulaHero84(hid as AulaHero84Hid),
    (hid, c) => applyAulaHero84(hid as AulaHero84Hid, c),
    setS,
  );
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
        works only with the HERO84. The commands come from AULA&apos;s own web
        driver, as decoded by OpenAula; nobody has run them on a HERO84 yet, so
        BROKE keeps a change only if the keyboard reads it back.
      </p>
      {s &&
        HERO84_SWITCHES.map((w, i) => (
          <Choice
            key={w.kind}
            index={i + 1}
            title={w.title}
            part={KEYS}
            current={Number(s[w.kind])}
            options={[0, 1]}
            show={(v) => (v ? w.on : w.off)}
            label={`Apply ${w.title.toLowerCase()}`}
            busy={k.busy}
            onApply={(v) => k.apply({ kind: w.kind, value: v === 1 }, w.title)}
          />
        ))}
      {s && (
        <ConsoleModule
          index="05"
          title="Polling rate"
          part={PCB}
          value={s.hertz ? `${s.hertz} Hz` : "Unknown"}
        />
      )}
      {s && (
        <p className="console-note">
          Polling is shown only: AULA&apos;s driver has no command to change it
          on this keyboard. Actuation and rapid trigger stay in the AULA driver
          until their travel unit is known.
        </p>
      )}
    </Shell>
  );
}
