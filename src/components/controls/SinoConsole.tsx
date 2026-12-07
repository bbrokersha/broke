import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  SINO_DEBOUNCE,
  SINO_RATES,
  applySino,
  readSino,
  sinoInterface,
  type SinoChange,
  type SinoHid,
  type SinoLed,
  type SinoState,
} from "@/services/hardware/sinowealth";
import type { Device } from "@/types/device";

const PART = "B02_GROUP_MainPCB";
const hex = (rgb: number[]) =>
  "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
const rgbOf = (h: string) =>
  [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
const MODES: SinoLed["mode"][] = ["off", "static", "breathing", "cycle"];
const MODE_NAME: Record<string, string> = {
  off: "Off",
  static: "Static",
  breathing: "Breathing",
  cycle: "Colour cycle",
  other: "Another effect",
};

/**
 * SinoWealth-based mice described by libratbag (Glorious Model O / D and
 * others). Settings are read from the mouse's configuration block; each
 * change rewrites the block and is read back.
 */
export function SinoConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<SinoState | null>(null);
  const [slots, setSlots] = useState<(number | null)[]>([]);
  const [active, setActive] = useState(0);
  const [hz, setHz] = useState(1000);
  const [ms, setMs] = useState(8);
  const [led, setLed] = useState<SinoLed | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: SinoState) => {
    setS(x);
    setSlots(x.dpi.map((d) => d?.x ?? null));
    setActive(x.activeDpi ?? 0);
    if (x.rate) setHz(x.rate);
    if (x.debounce) setMs(x.debounce);
    setLed(
      x.led && x.led.mode !== "other"
        ? { ...x.led, speed: x.led.speed || 2 }
        : x.led
          ? { mode: "static", rgb: [255, 0, 0], brightness: 4, speed: 2 }
          : null,
    );
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, sinoInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as SinoHid;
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
      setError(e instanceof Error ? e.message : "The mouse did not answer.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const read = () => void run(async () => adopt(await readSino(await raw())));
  const apply = (change: SinoChange, label: string) =>
    void run(async () => {
      adopt(await applySino(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);
  let n = 0;
  const idx = () => String(++n).padStart(2, "0");
  const dpiChanged =
    !!s &&
    (active !== s.activeDpi ||
      slots.some((v, i) => v !== (s.dpi[i]?.x ?? null)));
  return (
    <section
      className="mouse-console"
      aria-label="SinoWealth controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={s ? "" : undefined} />
            SinoWealth · libratbag protocol
          </p>
          <h2>{s?.model.name ?? device.name}</h2>
        </div>
        {error && !busy && (
          <button
            type="button"
            className="console-read"
            onClick={read}
          >
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Read from the mouse&rsquo;s settings block; each change rewrites the
        block and is read back. Built from libratbag; not yet checked on a
        physical mouse by BROKE. Buttons and macros are not offered yet.
        {s && ` Firmware ${s.firmware}.`}
        {s &&
          s.blockSize === null &&
          " This browser did not report the block's size, so changes are disabled."}
      </p>
      {s && s.profile.count > 1 && (
        <ConsoleModule
          index={idx()}
          title="Profile"
          part={PART}
          value={s.profile.current + 1}
        >
          <Segmented
            label="Profile"
            value={s.profile.current}
            disabled={busy}
            onChange={(i) => apply({ kind: "profile", index: i }, "Profile")}
            options={Array.from({ length: s.profile.count }, (_, i) => ({
              value: i,
              label: String(i + 1),
              name: `Profile ${i + 1}`,
            }))}
          />
        </ConsoleModule>
      )}
      {s && (
        <ConsoleModule
          index={idx()}
          title="Sensitivity"
          part={PART}
          value={s.activeDpi !== null ? s.dpi[s.activeDpi]?.x : undefined}
          unit={s.activeDpi !== null ? "DPI" : undefined}
        >
          {slots.map((v, i) => (
            <label className="via-range" key={i}>
              <span>
                <input
                  type="checkbox"
                  checked={v !== null}
                  disabled={busy}
                  aria-label={`Slot ${i + 1} on`}
                  onChange={(e) =>
                    setSlots((old) =>
                      old.map((x, j) =>
                        j === i ? (e.target.checked ? 800 : null) : x,
                      ),
                    )
                  }
                />{" "}
                Slot {i + 1}
                {active === i ? " (active)" : ""}
              </span>
              {v !== null && (
                <input
                  type="number"
                  min={100}
                  max={s.maxDpi}
                  step={100}
                  value={v}
                  disabled={busy}
                  aria-label={`DPI slot ${i + 1}`}
                  onChange={(e) =>
                    setSlots((old) =>
                      old.map((x, j) => (j === i ? Number(e.target.value) : x)),
                    )
                  }
                />
              )}
            </label>
          ))}
          <label className="setting-field">
            Active slot
            <select
              value={active}
              disabled={busy}
              aria-label="Active DPI slot"
              onChange={(e) => setActive(Number(e.target.value))}
            >
              {slots.map((v, i) =>
                v === null ? null : (
                  <option key={i} value={i}>
                    Slot {i + 1}: {v}
                  </option>
                ),
              )}
            </select>
          </label>
          <ApplyRow
            from="read values"
            to="new slots"
            label="Apply DPI"
            changed={dpiChanged && s.blockSize !== null}
            busy={busy}
            onApply={() => apply({ kind: "dpi", slots, active }, "DPI")}
          />
          <p className="module-caption">
            100–{s.maxDpi} DPI in steps of 100 for this sensor.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <ConsoleModule
          index={idx()}
          title="Report rate"
          part={PART}
          value={s.rate ?? "—"}
          unit={s.rate ? "Hz" : undefined}
        >
          <Segmented
            label="Report rate"
            value={hz}
            disabled={busy}
            onChange={setHz}
            options={SINO_RATES.map((r) => ({
              value: r,
              label: String(r),
              name: `${r} Hz`,
            }))}
          />
          <ApplyRow
            from={s.rate ?? "—"}
            to={hz}
            label="Apply rate"
            changed={hz !== s.rate && s.blockSize !== null}
            busy={busy}
            onApply={() => apply({ kind: "rate", hz }, "Report rate")}
          />
        </ConsoleModule>
      )}
      {s && s.debounce !== null && (
        <ConsoleModule
          index={idx()}
          title="Debounce"
          part={PART}
          value={s.debounce}
          unit="ms"
        >
          <Segmented
            label="Debounce"
            columns={4}
            value={ms}
            disabled={busy}
            onChange={setMs}
            options={SINO_DEBOUNCE.map((v) => ({
              value: v,
              label: String(v),
              name: `${v} ms`,
            }))}
          />
          <ApplyRow
            from={s.debounce}
            to={ms}
            label="Apply debounce"
            changed={ms !== s.debounce}
            busy={busy}
            onApply={() => apply({ kind: "debounce", ms }, "Debounce")}
          />
        </ConsoleModule>
      )}
      {s?.led && led && (
        <ConsoleModule
          index={idx()}
          title="Lights"
          part={PART}
          value={MODE_NAME[s.led.mode]}
        >
          <Segmented
            label="Light mode"
            columns={4}
            value={MODES.indexOf(led.mode)}
            disabled={busy}
            onChange={(i) => setLed({ ...led, mode: MODES[i] })}
            options={MODES.map((m, i) => ({
              value: i,
              label: MODE_NAME[m],
              name: `Light ${MODE_NAME[m]}`,
            }))}
          />
          {(led.mode === "static" || led.mode === "breathing") && (
            <label className="via-range">
              Colour
              <input
                type="color"
                value={hex(led.rgb)}
                disabled={busy}
                aria-label="Light colour"
                onChange={(e) => setLed({ ...led, rgb: rgbOf(e.target.value) })}
              />
            </label>
          )}
          {(led.mode === "breathing" || led.mode === "cycle") && (
            <>
              <label className="via-range">
                Brightness <b>{led.brightness} / 4</b>
                <input
                  type="range"
                  className="dpi-slider"
                  min={0}
                  max={4}
                  value={led.brightness}
                  disabled={busy}
                  aria-label="Light brightness"
                  onChange={(e) =>
                    setLed({ ...led, brightness: Number(e.target.value) })
                  }
                />
              </label>
              <label className="via-range">
                Speed <b>{led.speed} / 3</b>
                <input
                  type="range"
                  className="dpi-slider"
                  min={1}
                  max={3}
                  value={led.speed}
                  disabled={busy}
                  aria-label="Light speed"
                  onChange={(e) =>
                    setLed({ ...led, speed: Number(e.target.value) })
                  }
                />
              </label>
            </>
          )}
          <ApplyRow
            from={MODE_NAME[s.led.mode]}
            to={MODE_NAME[led.mode]}
            label="Apply lights"
            changed={s.blockSize !== null}
            busy={busy}
            onApply={() =>
              apply(
                {
                  kind: "led",
                  mode: led.mode as "off" | "static" | "breathing" | "cycle",
                  rgb: led.rgb,
                  brightness: led.brightness,
                  speed: led.speed || 2,
                },
                "Lights",
              )
            }
          />
        </ConsoleModule>
      )}
      <div
        className="console-status"
        data-state={error ? "error" : done ? "ok" : undefined}
      >
        {busy && <p role="status">Talking to the mouse…</p>}
        {!busy && done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
