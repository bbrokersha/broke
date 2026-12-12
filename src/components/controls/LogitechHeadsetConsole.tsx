import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  EQ_PRESETS,
  applyCenturion,
  isCenturionHeadset,
  readCenturion,
  type CenturionHid,
  type HeadsetChange,
  type HeadsetState,
} from "@/services/hardware/logitechCenturion";
import type { Device } from "@/types/device";

const PART = "headphones";
const hz = (f: number) => (f >= 1000 ? `${f / 1000}k` : `${f}`);
const db = (g: number) => `${g > 0 ? "+" : ""}${g}`;
const same = (a: number[], b: number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Logitech G PRO X 2 LIGHTSPEED panel. Shows what the headset itself
 * reports; every change is sent once and read back.
 */
export function LogitechHeadsetConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<HeadsetState | null>(null);
  const [sidetone, setSidetone] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [gains, setGains] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: HeadsetState) => {
    setS(x);
    if (x.sidetone) setSidetone(x.sidetone.percent);
    if (x.autoSleep) setMinutes(x.autoSleep.minutes);
    if (x.eq) setGains(x.eq.bands.map((b) => b.gain));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, isCenturionHeadset);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the device again.",
      );
    return granted as CenturionHid;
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
      setError(e instanceof Error ? e.message : "The headset did not answer.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const read = () =>
    void run(async () => adopt(await readCenturion(await raw())));
  const apply = (change: HeadsetChange, label: string) =>
    void run(async () => {
      try {
        adopt(await applyCenturion(await raw(), change));
        setDone(`${label} applied and read back from the headset.`);
      } catch (e) {
        setS(null);
        throw e;
      }
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);
  let n = 0;
  const idx = () => String(++n).padStart(2, "0");
  const eq = s?.eq;
  const preset = EQ_PRESETS.findIndex((p) => same(p.gains, gains));
  return (
    <section
      className="mouse-console"
      aria-label="Logitech headset controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={s ? "" : undefined} />
            Logitech · LIGHTSPEED headset
          </p>
          <h2>{device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Only what the headset reports is shown. Each change is sent once and
        read back. Built from HeadsetControl and Solaar; not yet checked on a
        physical headset by BROKE. Close Logitech G HUB first.
      </p>
      {s?.battery && (
        <ConsoleModule
          index={idx()}
          title="Battery"
          part={PART}
          value={s.battery.percent}
          unit="%"
        >
          <p className="module-caption">{s.battery.status}</p>
        </ConsoleModule>
      )}
      {s?.sidetone && (
        <ConsoleModule
          index={idx()}
          title="Sidetone"
          part={PART}
          value={s.sidetone.percent}
          unit="%"
        >
          <label className="via-range">
            Level <b>{sidetone}</b>
            <input
              type="range"
              className="dpi-slider"
              min={0}
              max={100}
              value={sidetone}
              disabled={busy}
              aria-label="Sidetone"
              onChange={(e) => setSidetone(Number(e.target.value))}
            />
          </label>
          <ApplyRow
            from={`${s.sidetone.percent} %`}
            to={`${sidetone} %`}
            label="Apply sidetone"
            changed={sidetone !== s.sidetone.percent}
            busy={busy}
            onApply={() =>
              apply({ kind: "sidetone", percent: sidetone }, "Sidetone")
            }
          />
        </ConsoleModule>
      )}
      {s?.autoSleep && (
        <ConsoleModule
          index={idx()}
          title="Auto sleep"
          part={PART}
          value={s.autoSleep.minutes === 0 ? "Off" : s.autoSleep.minutes}
          unit={s.autoSleep.minutes === 0 ? undefined : "min"}
        >
          <label className="via-range">
            Minutes idle <b>{minutes}</b>
            <input
              type="range"
              className="dpi-slider"
              min={0}
              max={90}
              value={Math.min(minutes, 90)}
              disabled={busy}
              aria-label="Auto sleep minutes"
              onChange={(e) => setMinutes(Number(e.target.value))}
            />
          </label>
          <ApplyRow
            from={s.autoSleep.minutes ? `${s.autoSleep.minutes} min` : "Off"}
            to={minutes ? `${minutes} min` : "Off"}
            label="Apply auto sleep"
            changed={minutes !== s.autoSleep.minutes}
            busy={busy}
            onApply={() => apply({ kind: "autoSleep", minutes }, "Auto sleep")}
          />
        </ConsoleModule>
      )}
      {eq && (
        <ConsoleModule
          index={idx()}
          title="Equalizer"
          part={PART}
          value={
            EQ_PRESETS.find((p) =>
              same(
                p.gains,
                eq.bands.map((b) => b.gain),
              ),
            )?.name ?? "Custom"
          }
        >
          {eq.bands.length === 5 && (
            <Segmented
              label="Equalizer preset"
              columns={3}
              value={preset}
              disabled={busy}
              onChange={(i) => i >= 0 && setGains(EQ_PRESETS[i].gains)}
              options={EQ_PRESETS.map((p, i) => ({
                value: i,
                label: p.name,
                name: `${p.name} preset`,
                live: same(
                  p.gains,
                  eq.bands.map((b) => b.gain),
                ),
              }))}
            />
          )}
          {eq.bands.map((b, i) => (
            <label className="via-range" key={b.frequency}>
              {hz(b.frequency)} Hz <b>{db(gains[i] ?? 0)} dB</b>
              <input
                type="range"
                className="dpi-slider"
                min={eq.min}
                max={eq.max}
                value={gains[i] ?? 0}
                disabled={busy}
                aria-label={`${hz(b.frequency)} Hz gain`}
                onChange={(e) =>
                  setGains(
                    gains.map((g, j) => (j === i ? Number(e.target.value) : g)),
                  )
                }
              />
            </label>
          ))}
          <ApplyRow
            from={eq.bands.map((b) => db(b.gain)).join(" ")}
            to={gains.map(db).join(" ")}
            label="Apply equalizer"
            changed={
              !same(
                gains,
                eq.bands.map((b) => b.gain),
              )
            }
            busy={busy}
            onApply={() => apply({ kind: "eq", gains }, "Equalizer")}
          />
        </ConsoleModule>
      )}
      <div
        className="console-status"
        data-state={error ? "error" : done ? "ok" : undefined}
      >
        {busy && <p role="status">Talking to the headset…</p>}
        {!busy && done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
