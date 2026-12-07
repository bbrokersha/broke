import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  ASUS_DEBOUNCE,
  ASUS_RATES,
  applyAsus,
  asusBrightnessMax,
  asusInterface,
  asusLedModes,
  readAsus,
  type AsusChange,
  type AsusHid,
  type AsusLed,
  type AsusState,
} from "@/services/hardware/asus";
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

/**
 * ASUS ROG / TUF mice described by libratbag. Everything shown is read
 * from the mouse; each change is sent, saved to the current profile and
 * read back.
 */
export function AsusConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<AsusState | null>(null);
  const [dpi, setDpi] = useState<number[]>([]);
  const [hz, setHz] = useState(1000);
  const [ms, setMs] = useState(8);
  const [snap, setSnap] = useState(0);
  const [leds, setLeds] = useState<AsusLed[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: AsusState) => {
    setS(x);
    setDpi(x.dpi.map((d) => d.x));
    if (x.rate) setHz(x.rate);
    if (x.debounce) setMs(x.debounce);
    setSnap(+x.snapping);
    setLeds(x.leds);
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, asusInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as AsusHid;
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
  const read = () => void run(async () => adopt(await readAsus(await raw())));
  const apply = (change: AsusChange, label: string) =>
    void run(async () => {
      adopt(await applyAsus(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);
  let n = 0;
  const idx = () => String(++n).padStart(2, "0");
  const range = s?.model.dpiRange;
  return (
    <section
      className="mouse-console"
      aria-label="ASUS controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={s ? "" : undefined} />
            ASUS · libratbag protocol
          </p>
          <h2>{s?.model.name ?? device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Every value is read from the mouse. Each change is sent, saved to the
        current profile and read back. Built from libratbag; not yet checked on
        a physical ASUS mouse by BROKE. Button remapping is not offered yet.
        {s && ` Firmware ${s.firmware}.`}
      </p>
      {s?.battery && (
        <ConsoleModule
          index={idx()}
          title="Battery"
          part="B02_GROUP_Battery"
          value={s.battery.percent}
          unit="%"
        >
          <p className="module-caption">
            {s.battery.charging ? "Charging" : "Not charging"}
          </p>
        </ConsoleModule>
      )}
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
          <p className="module-caption">
            The settings below belong to the current profile.
          </p>
        </ConsoleModule>
      )}
      {s && range && (
        <ConsoleModule
          index={idx()}
          title="Sensitivity"
          part={PART}
          value={s.activeDpi !== null ? s.dpi[s.activeDpi]?.x : undefined}
          unit={s.activeDpi !== null ? "DPI" : undefined}
        >
          {s.dpi.map((d, i) => (
            <div key={i}>
              <label className="via-range">
                Preset {i + 1}
                {s.activeDpi === i ? " (active)" : ""}
                {d.y !== d.x ? ` · Y ${d.y}` : ""}
                <input
                  type="number"
                  min={range[0]}
                  max={range[1]}
                  step={range[2]}
                  value={dpi[i] ?? d.x}
                  disabled={busy}
                  aria-label={`DPI preset ${i + 1}`}
                  onChange={(e) =>
                    setDpi((old) =>
                      old.map((v, j) => (j === i ? Number(e.target.value) : v)),
                    )
                  }
                />
              </label>
              <ApplyRow
                from={d.x}
                to={dpi[i]}
                label={`Apply preset ${i + 1}`}
                changed={dpi[i] !== d.x}
                busy={busy}
                onApply={() =>
                  apply({ kind: "dpi", index: i, dpi: dpi[i] }, "DPI")
                }
              />
            </div>
          ))}
          <p className="module-caption">
            {range[0]}–{range[1]} DPI in steps of {range[2]}.
            {s.dpi.some((d) => d.y !== d.x) &&
              " This mouse keeps X and Y apart; BROKE sets X, as libratbag does."}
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
            options={ASUS_RATES.map((r) => ({
              value: r,
              label: String(r),
              name: `${r} Hz`,
            }))}
          />
          <ApplyRow
            from={s.rate ?? "—"}
            to={hz}
            label="Apply rate"
            changed={hz !== s.rate}
            busy={busy}
            onApply={() => apply({ kind: "rate", hz }, "Report rate")}
          />
        </ConsoleModule>
      )}
      {s && (
        <ConsoleModule
          index={idx()}
          title="Button response"
          part={PART}
          value={s.debounce ?? "—"}
          unit={s.debounce ? "ms" : undefined}
        >
          <Segmented
            label="Button response"
            columns={4}
            value={ms}
            disabled={busy}
            onChange={setMs}
            options={ASUS_DEBOUNCE.map((v) => ({
              value: v,
              label: String(v),
              name: `${v} ms`,
            }))}
          />
          <ApplyRow
            from={s.debounce ?? "—"}
            to={ms}
            label="Apply response"
            changed={ms !== s.debounce}
            busy={busy}
            onApply={() => apply({ kind: "debounce", ms }, "Button response")}
          />
        </ConsoleModule>
      )}
      {s && (
        <ConsoleModule
          index={idx()}
          title="Angle snapping"
          part={PART}
          value={s.snapping ? "On" : "Off"}
        >
          <Segmented
            label="Angle snapping"
            value={snap}
            disabled={busy}
            onChange={setSnap}
            options={[
              { value: 0, label: "Off", name: "Angle snapping off" },
              { value: 1, label: "On", name: "Angle snapping on" },
            ]}
          />
          <ApplyRow
            from={s.snapping ? "On" : "Off"}
            to={snap ? "On" : "Off"}
            label="Apply snapping"
            changed={!!snap !== s.snapping}
            busy={busy}
            onApply={() =>
              apply({ kind: "snapping", on: !!snap }, "Angle snapping")
            }
          />
        </ConsoleModule>
      )}
      {s?.leds.map((led, i) => {
        const want = leds[i] ?? led;
        const top = asusBrightnessMax(s.model);
        const set = (patch: Partial<AsusLed>) =>
          setLeds((old) =>
            old.map((l, j) => (j === i ? { ...l, ...patch } : l)),
          );
        const changed =
          want.mode !== led.mode ||
          want.brightness !== led.brightness ||
          want.rgb.some((v, k) => v !== led.rgb[k]);
        const modes = asusLedModes(s.model);
        return (
          <ConsoleModule
            key={i}
            index={idx()}
            title={`Light ${i + 1}`}
            part={PART}
            value={modes.find((m) => m.index === led.mode)?.name ?? led.mode}
          >
            <label className="setting-field">
              Mode
              <select
                value={want.mode}
                disabled={busy}
                aria-label={`Light ${i + 1} mode`}
                onChange={(e) => set({ mode: Number(e.target.value) })}
              >
                {modes.map((m) => (
                  <option key={m.index} value={m.index}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="via-range">
              Brightness{" "}
              <b>
                {want.brightness} / {top}
              </b>
              <input
                type="range"
                className="dpi-slider"
                min={0}
                max={top}
                value={want.brightness}
                disabled={busy}
                aria-label={`Light ${i + 1} brightness`}
                onChange={(e) => set({ brightness: Number(e.target.value) })}
              />
            </label>
            <label className="via-range">
              Colour
              <input
                type="color"
                value={hex(want.rgb)}
                disabled={busy}
                aria-label={`Light ${i + 1} colour`}
                onChange={(e) => set({ rgb: rgbOf(e.target.value) })}
              />
            </label>
            <ApplyRow
              from={hex(led.rgb)}
              to={hex(want.rgb)}
              label={`Apply light ${i + 1}`}
              changed={changed}
              busy={busy}
              onApply={() =>
                apply({ kind: "led", index: i, ...want }, `Light ${i + 1}`)
              }
            />
          </ConsoleModule>
        );
      })}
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
