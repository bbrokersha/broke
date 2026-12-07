import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import type { AtkHid } from "@/services/hardware/atk";
import {
  ATK_NK_DEBOUNCE,
  ATK_NK_LIFT,
  ATK_NK_RATE_CODES,
  ATK_NK_SLEEP,
  applyAtkNk,
  atkNkInterface,
  atkNkName,
  liftMm,
  readAtkNk,
  validNkDpi,
  type NkChange,
  type NkState,
} from "@/services/hardware/atkNk";
import type { Device } from "@/types/device";

const PART = "B02_GROUP_MainPCB";
const SENSOR = "B02_GROUP_Sensor";
const rates = Object.keys(ATK_NK_RATE_CODES)
  .map(Number)
  .sort((a, b) => a - b);
const sleepName = (s: number) => (s < 60 ? `${s} s` : `${s / 60} min`);
const onOff = (v: boolean) => (v ? "On" : "Off");
const TOGGLES = [
  ["motionSync", "Motion sync", "Aligns sensor reports with USB polling."],
  ["angleSnap", "Angle snapping", "Straightens near-straight movements."],
  ["ripple", "Ripple control", "Smooths sensor jitter at high DPI."],
] as const;

/**
 * Newer ATK / VXE mice (0xFF05, atkNk.ts), by cable or through their
 * receiver. Each change is one command confirmed by reading everything back.
 */
export function AtkNkConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<NkState | null>(null);
  const [hertz, setHertz] = useState(1000);
  const [active, setActive] = useState(0);
  const [dx, setDx] = useState("");
  const [dy, setDy] = useState("");
  const [lift, setLift] = useState(6);
  const [debounce, setDebounce] = useState(4);
  const [sleep, setSleep] = useState(120);
  const [toggles, setToggles] = useState({
    motionSync: false,
    angleSnap: false,
    ripple: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const pick = (state: NkState, index: number) => {
    setActive(index);
    setDx(String(state.stages[index].x));
    setDy(String(state.stages[index].y));
  };
  const adopt = (x: NkState) => {
    setS(x);
    setHertz(x.hertz ?? 1000);
    pick(x, x.active);
    setLift(x.lift);
    setDebounce(x.debounce);
    setSleep(x.sleep);
    setToggles({
      motionSync: x.motionSync,
      angleSnap: x.angleSnap,
      ripple: x.ripple,
    });
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, atkNkInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as AtkHid;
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
  const read = () => void run(async () => adopt(await readAtkNk(await raw())));
  const apply = (change: NkChange, label: string) =>
    void run(async () => {
      adopt(await applyAtkNk(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const current = s?.stages[active];
  const x = Number(dx);
  const y = Number(dy);
  const dpiChanged =
    !!current &&
    validNkDpi(x) &&
    validNkDpi(y) &&
    (x !== current.x || y !== current.y);
  const maxHz = s?.link?.maxHz ?? 8000;
  const canLift = !!s && ATK_NK_LIFT.includes(s.lift);
  return (
    <section
      className="mouse-console"
      aria-label="ATK controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={s ? "" : undefined} />
            ATK · VXE · 0xFF05
          </p>
          <h2>{s?.model ?? atkNkName(device) ?? device.name}</h2>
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
        Each change is one command, confirmed by reading the mouse again. Built
        from community notes on ATK Hub; not yet checked on a physical mouse by
        BROKE. Buttons, pairing and firmware stay in ATK Hub.
        {s &&
          ` Firmware ${s.firmware}${
            s.receiverFirmware ? `, receiver ${s.receiverFirmware}` : ""
          }.`}
        {s?.link &&
          ` Connected ${s.link.wired ? "by cable" : "through the receiver"}.`}
      </p>

      <ConsoleModule
        index="01"
        title="Battery"
        part="B02_GROUP_Battery"
        value={s ? s.battery.percent : undefined}
        unit="%"
      >
        {s && (
          <p className="module-caption">
            {s.battery.charging ? "Charging" : "Not charging"}
          </p>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="02"
        title="Polling rate"
        part={PART}
        value={s ? (s.hertz ?? "—") : undefined}
        unit="Hz"
      >
        {s && (
          <>
            <Segmented
              label="Polling rate"
              columns={4}
              value={hertz}
              disabled={busy}
              onChange={setHertz}
              options={rates.map((h) => ({
                value: h,
                label: h >= 1000 ? `${h / 1000}K` : String(h),
                name: `${h} Hz`,
                live: h === s.hertz,
                disabled: h > maxHz,
              }))}
            />
            <p className="module-caption">
              This connection carries up to {maxHz} Hz.
            </p>
            <ApplyRow
              from={`${s.hertz ?? "—"} Hz`}
              to={`${hertz} Hz`}
              label="Apply polling rate"
              changed={hertz !== s.hertz && hertz <= maxHz}
              busy={busy}
              onApply={() =>
                apply({ kind: "hertz", value: hertz }, "Polling rate")
              }
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="03"
        title="Sensitivity"
        part={SENSOR}
        value={s ? s.stages[s.active].x : undefined}
        unit="DPI"
      >
        {s && current && (
          <>
            <Segmented
              label="DPI stage"
              columns={Math.min(s.stages.length, 4)}
              value={active}
              disabled={busy}
              onChange={(i) => pick(s, i)}
              options={s.stages.map((d, i) => ({
                value: i,
                label: String(d.x),
                name: `Stage ${i + 1}: ${d.x} / ${d.y} DPI`,
                note: `Stage ${i + 1}`,
                live: i === s.active,
              }))}
            />
            <ApplyRow
              from={`Stage ${s.active + 1}`}
              to={`stage ${active + 1}`}
              label="Apply DPI stage"
              changed={active !== s.active}
              busy={busy}
              onApply={() =>
                apply({ kind: "active", value: active }, "DPI stage")
              }
            />
            <fieldset className="dpi-editor" disabled={busy}>
              <legend className="module-caption">
                Edit stage {active + 1} (50–26,000, steps of 50)
              </legend>
              <div className="dpi-fields">
                <label>
                  X
                  <input
                    type="number"
                    min={50}
                    max={26000}
                    step={50}
                    value={dx}
                    aria-label="X sensitivity"
                    onChange={(e) => setDx(e.target.value)}
                  />
                </label>
                <label>
                  Y
                  <input
                    type="number"
                    min={50}
                    max={26000}
                    step={50}
                    value={dy}
                    aria-label="Y sensitivity"
                    onChange={(e) => setDy(e.target.value)}
                  />
                </label>
              </div>
            </fieldset>
            <ApplyRow
              from={`${current.x} / ${current.y}`}
              to={`${dx} / ${dy}`}
              label="Apply DPI values"
              changed={dpiChanged}
              busy={busy}
              onApply={() =>
                apply(
                  { kind: "dpi", stage: active, x, y },
                  `Stage ${active + 1} DPI`,
                )
              }
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="04"
        title="Lift-off distance"
        part={SENSOR}
        value={
          s ? (canLift ? liftMm(s.lift).toFixed(1) : `level ${s.lift}`) : null
        }
        unit={canLift ? "mm" : undefined}
      >
        {s && canLift && (
          <>
            <Segmented
              label="Lift-off distance"
              columns={4}
              value={lift}
              disabled={busy}
              onChange={setLift}
              options={ATK_NK_LIFT.map((l) => ({
                value: l,
                label: liftMm(l).toFixed(1),
                name: `${liftMm(l).toFixed(1)} mm`,
                live: l === s.lift,
              }))}
            />
            <ApplyRow
              from={`${liftMm(s.lift).toFixed(1)} mm`}
              to={`${liftMm(lift).toFixed(1)} mm`}
              label="Apply lift-off"
              changed={lift !== s.lift}
              busy={busy}
              onApply={() =>
                apply({ kind: "lift", value: lift }, "Lift-off distance")
              }
            />
          </>
        )}
        {s && !canLift && (
          <p className="module-caption">
            What this level means depends on the sensor, which the mouse does
            not report. Change it in ATK Hub.
          </p>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="05"
        title="Debounce"
        part="B02_GROUP_LeftButton"
        value={s ? s.debounce : undefined}
        unit="ms"
      >
        {s && (
          <>
            <Segmented
              label="Debounce"
              columns={4}
              value={debounce}
              disabled={busy}
              onChange={setDebounce}
              options={ATK_NK_DEBOUNCE.map((ms) => ({
                value: ms,
                label: String(ms),
                name: `${ms} ms`,
                live: ms === s.debounce,
              }))}
            />
            <ApplyRow
              from={`${s.debounce} ms`}
              to={`${debounce} ms`}
              label="Apply debounce"
              changed={debounce !== s.debounce}
              busy={busy}
              onApply={() =>
                apply({ kind: "debounce", value: debounce }, "Debounce")
              }
            />
          </>
        )}
      </ConsoleModule>

      {TOGGLES.map(([key, title, note], i) => (
        <ConsoleModule
          key={key}
          index={`0${6 + i}`}
          title={title}
          part={SENSOR}
          value={s ? onOff(s[key]) : undefined}
        >
          {s && (
            <>
              <p className="module-caption">{note}</p>
              <Segmented
                label={title}
                value={+toggles[key]}
                disabled={busy}
                onChange={(v) => setToggles((t) => ({ ...t, [key]: !!v }))}
                options={[0, 1].map((v) => ({
                  value: v,
                  label: onOff(!!v),
                  name: `${title} ${onOff(!!v).toLowerCase()}`,
                  live: +s[key] === v,
                }))}
              />
              <ApplyRow
                from={onOff(s[key])}
                to={onOff(toggles[key])}
                label={`Apply ${title.toLowerCase()}`}
                changed={toggles[key] !== s[key]}
                busy={busy}
                onApply={() => apply({ kind: key, value: toggles[key] }, title)}
              />
            </>
          )}
        </ConsoleModule>
      ))}

      <ConsoleModule
        index="09"
        title="Sleep"
        part="B02_GROUP_Battery"
        value={s ? sleepName(s.sleep) : undefined}
      >
        {s && (
          <>
            <Segmented
              label="Sleep after"
              columns={4}
              value={sleep}
              disabled={busy}
              onChange={setSleep}
              options={ATK_NK_SLEEP.map((t) => ({
                value: t,
                label: sleepName(t),
                name: `Sleep after ${sleepName(t)}`,
                live: t === s.sleep,
              }))}
            />
            <ApplyRow
              from={sleepName(s.sleep)}
              to={sleepName(sleep)}
              label="Apply sleep time"
              changed={sleep !== s.sleep}
              busy={busy}
              onApply={() =>
                apply({ kind: "sleep", value: sleep }, "Sleep time")
              }
            />
          </>
        )}
      </ConsoleModule>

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
