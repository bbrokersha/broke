import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import { findGrantedHid, getHid } from "@/services/browser";
import {
  applyAtk,
  atkInterface,
  atkModelName,
  debounceSteps,
  pollingCodes,
  readAtk,
  sensorModes,
  sleepSteps,
  validAtkDpi,
  type AtkChange,
  type AtkHid,
  type AtkReading,
} from "@/services/hardware/atk";
import type { Device } from "@/types/device";

const PART = "B02_GROUP_MainPCB";
const rates = Object.keys(pollingCodes).map(Number);
const sleepName = (t: number) =>
  t < 6 ? `${t * 10} s` : `${Math.round((t * 10) / 60)} min`;
const onOff = (v: boolean) => (v ? "On" : "Off");

/**
 * ATK / VXE mouse panel (ff04 family). Reads when opened; each change is
 * one block write confirmed by reading back (atk.ts). Built from
 * community-reverse-engineered sources, not yet checked on a physical
 * ATK/VXE mouse — said so in the panel.
 */
export function AtkConsole({ device }: { device: Device }) {
  const task = useRef<AbortController | null>(null);
  const raw = useRef<AtkHid | null>(null);
  const [r, setR] = useState<AtkReading | null>(null);
  const [hertz, setHertz] = useState(1000);
  const [active, setActive] = useState(1);
  const [stage, setStage] = useState(1);
  const [dx, setDx] = useState("");
  const [dy, setDy] = useState("");
  const [debounce, setDebounce] = useState(8);
  const [toggles, setToggles] = useState({
    motionSync: 0,
    angleSnap: 0,
    ripple: 0,
  });
  const [sleep, setSleep] = useState(6);
  const [sensor, setSensor] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: AtkReading) => {
    setR(x);
    setHertz(x.hertz);
    setActive(x.active);
    setStage((s) => Math.min(s, x.stages));
    const st = x.dpi[Math.min(stage, x.stages) - 1];
    setDx(String(st.x));
    setDy(String(st.y));
    setDebounce(x.debounce);
    setToggles({
      motionSync: +x.motionSync,
      angleSnap: +x.angleSnap,
      ripple: +x.ripple,
    });
    setSleep(x.sleep);
    setSensor(x.sensor);
  };
  const run = async (
    work: (hid: AtkHid, signal: AbortSignal) => Promise<void>,
  ) => {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setError("");
    setDone("");
    try {
      const granted = await findGrantedHid(device.id, atkInterface);
      if (controller.signal.aborted) return;
      if (!granted)
        throw new Error(
          "Device permission is no longer available. Connect the mouse again.",
        );
      raw.current = granted as AtkHid;
      await work(raw.current, controller.signal);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof Error ? e.message : "The mouse operation failed.",
        );
    } finally {
      if (task.current === controller) {
        task.current = null;
        setBusy(false);
      }
    }
  };
  const read = () =>
    void run(async (hid, signal) => {
      const x = await readAtk(hid, signal);
      if (!signal.aborted) adopt(x);
    });
  const apply = (change: AtkChange, label: string) =>
    void run(async (hid, signal) => {
      if (!r) return;
      try {
        const s = await applyAtk(hid, r, change, signal);
        if (signal.aborted) return;
        adopt({ ...r, ...s });
        setDone(`${label} applied and read back from the mouse.`);
      } catch (e) {
        setR(null);
        throw e;
      }
    });
  useEffect(() => {
    const disconnect = (event: Event) => {
      if ((event as Event & { device: unknown }).device !== raw.current) return;
      task.current?.abort();
      task.current = null;
      setR(null);
      setBusy(false);
      setError("Mouse disconnected. Reconnect and read again.");
    };
    getHid()?.addEventListener("disconnect", disconnect);
    read();
    return () => {
      task.current?.abort();
      task.current = null;
      getHid()?.removeEventListener("disconnect", disconnect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pickStage = (s: number) => {
    setStage(s);
    if (r) {
      setDx(String(r.dpi[s - 1].x));
      setDy(String(r.dpi[s - 1].y));
    }
  };
  const x = Number(dx),
    y = Number(dy);
  const cur = r?.dpi[stage - 1];
  const dpiChanged =
    !!cur && validAtkDpi(x) && validAtkDpi(y) && (x !== cur.x || y !== cur.y);
  const toggle = (
    key: "motionSync" | "angleSnap" | "ripple",
    title: string,
    index: string,
    note: string,
  ) => (
    <ConsoleModule
      index={index}
      title={title}
      part={PART}
      value={r ? onOff(r[key]) : undefined}
    >
      {r && (
        <>
          <p className="module-caption">{note}</p>
          <Segmented
            label={title}
            value={toggles[key]}
            disabled={busy}
            onChange={(v) => setToggles((t) => ({ ...t, [key]: v }))}
            options={[0, 1].map((v) => ({
              value: v,
              label: onOff(!!v),
              name: `${title} ${onOff(!!v).toLowerCase()}`,
              live: +r[key] === v,
            }))}
          />
          <ApplyRow
            from={onOff(r[key])}
            to={onOff(!!toggles[key])}
            label={`Apply ${title.toLowerCase()}`}
            changed={toggles[key] !== +r[key]}
            busy={busy}
            onApply={() =>
              apply({ kind: key, value: toggles[key] === 1 }, title)
            }
          />
        </>
      )}
    </ConsoleModule>
  );
  return (
    <section
      className="mouse-console"
      aria-label="ATK controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={r ? "" : undefined} />
            ATK · VXE
          </p>
          <h2>{atkModelName(device) ?? device.name}</h2>
        </div>
        <button
          type="button"
          className="console-read"
          disabled={busy}
          onClick={read}
        >
          {busy ? "Working…" : "Read all"}
        </button>
      </header>
      <p className="console-note">
        Read when this panel opens; each change is written once and confirmed by
        reading the mouse again. The protocol comes from community reverse
        engineering of the ATK hub and has not yet been checked on a physical
        ATK/VXE mouse by BROKE. Use a cable or the 2.4 GHz receiver — not
        Bluetooth.
      </p>

      <ConsoleModule
        index="01"
        title="Battery"
        part="B02_GROUP_Battery"
        value={r?.battery ? `${r.battery.percent}` : r ? "—" : undefined}
        unit={r?.battery ? "%" : undefined}
      >
        {r && (
          <p className="module-caption">
            {r.battery
              ? r.battery.charging
                ? "Charging"
                : "Not charging"
              : "This connection did not report a battery."}
          </p>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="02"
        title="Polling rate"
        part={PART}
        value={r ? `${r.hertz}` : undefined}
        unit="Hz"
      >
        {r && (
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
                live: h === r.hertz,
                level: rates.indexOf(h) / (rates.length - 1),
              }))}
            />
            <p className="module-caption">
              Above 1000 Hz needs the high-rate receiver.
            </p>
            <ApplyRow
              from={`${r.hertz} Hz`}
              to={`${hertz} Hz`}
              label="Apply polling rate"
              changed={hertz !== r.hertz}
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
        part="B02_GROUP_Sensor"
        value={
          r
            ? `${r.dpi[r.active - 1].x}${r.dpi[r.active - 1].y !== r.dpi[r.active - 1].x ? ` / ${r.dpi[r.active - 1].y}` : ""}`
            : undefined
        }
        unit="DPI"
      >
        {r && (
          <>
            <Segmented
              label="Active DPI stage"
              columns={Math.min(r.stages, 4)}
              value={active}
              disabled={busy}
              onChange={(v) => {
                setActive(v);
                pickStage(v);
              }}
              options={r.dpi.map((d, i) => ({
                value: i + 1,
                label: `${d.x}`,
                name: `Stage ${i + 1}: ${d.x} / ${d.y} DPI`,
                note: `Stage ${i + 1}`,
                live: i + 1 === r.active,
              }))}
            />
            <ApplyRow
              from={`Stage ${r.active}`}
              to={`stage ${active}`}
              label="Apply DPI stage"
              changed={active !== r.active}
              busy={busy}
              onApply={() =>
                apply({ kind: "active", value: active }, "DPI stage")
              }
            />
            <fieldset className="dpi-editor" disabled={busy}>
              <legend className="module-caption">
                Edit stage {stage} (50–30,000, steps of 50)
              </legend>
              <div className="dpi-fields">
                <label>
                  X
                  <input
                    type="number"
                    min={50}
                    max={30000}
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
                    max={30000}
                    step={50}
                    value={dy}
                    aria-label="Y sensitivity"
                    onChange={(e) => setDy(e.target.value)}
                  />
                </label>
              </div>
            </fieldset>
            <ApplyRow
              from={cur ? `${cur.x} / ${cur.y}` : ""}
              to={`${dx} / ${dy}`}
              label="Apply DPI values"
              changed={dpiChanged}
              busy={busy}
              onApply={() =>
                apply({ kind: "dpi", stage, x, y }, `Stage ${stage} DPI`)
              }
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="04"
        title="Debounce"
        part="B02_GROUP_LeftButton"
        value={r ? `${r.debounce}` : undefined}
        unit="ms"
      >
        {r && (
          <>
            <Segmented
              label="Debounce"
              columns={debounceSteps.length}
              value={debounce}
              disabled={busy}
              onChange={setDebounce}
              options={debounceSteps.map((ms) => ({
                value: ms,
                label: String(ms),
                name: `${ms} ms`,
                live: ms === r.debounce,
              }))}
            />
            <ApplyRow
              from={`${r.debounce} ms`}
              to={`${debounce} ms`}
              label="Apply debounce"
              changed={debounce !== r.debounce}
              busy={busy}
              onApply={() =>
                apply({ kind: "debounce", value: debounce }, "Debounce")
              }
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="05"
        title="Sensor mode"
        part="B02_GROUP_Sensor"
        value={r ? sensorModes[r.sensor] : undefined}
      >
        {r && (
          <>
            <Segmented
              label="Sensor mode"
              value={sensor}
              disabled={busy}
              onChange={setSensor}
              options={sensorModes.map((name, v) => ({
                value: v,
                label: name,
                name: `Sensor ${name}`,
                live: v === r.sensor,
              }))}
            />
            <ApplyRow
              from={sensorModes[r.sensor]}
              to={sensorModes[sensor]}
              label="Apply sensor mode"
              changed={sensor !== r.sensor}
              busy={busy}
              onApply={() =>
                apply({ kind: "sensor", value: sensor }, "Sensor mode")
              }
            />
          </>
        )}
      </ConsoleModule>

      {toggle(
        "motionSync",
        "Motion sync",
        "06",
        "Aligns sensor reports with USB polling.",
      )}
      {toggle(
        "angleSnap",
        "Angle snapping",
        "07",
        "Straightens near-straight movements.",
      )}
      {toggle(
        "ripple",
        "Ripple control",
        "08",
        "Smooths sensor jitter at high DPI.",
      )}

      <ConsoleModule
        index="09"
        title="Sleep"
        part="B02_GROUP_Battery"
        value={r ? sleepName(r.sleep) : undefined}
      >
        {r && (
          <>
            <Segmented
              label="Sleep after"
              columns={4}
              value={sleep}
              disabled={busy}
              onChange={setSleep}
              options={sleepSteps.map((t) => ({
                value: t,
                label: sleepName(t),
                name: `Sleep after ${sleepName(t)}`,
                live: t === r.sleep,
              }))}
            />
            <ApplyRow
              from={sleepName(r.sleep)}
              to={sleepName(sleep)}
              label="Apply sleep time"
              changed={sleep !== r.sleep}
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

/** Newer ATK/VXE models: recognised, but their protocol is not known. */
export function AtkUnsupported({ device }: { device: Device }) {
  return (
    <section className="mouse-console" aria-label="ATK controls">
      <header className="console-head">
        <div>
          <p className="console-kicker">ATK · VXE · newer protocol</p>
          <h2>{atkModelName(device) ?? device.name}</h2>
        </div>
      </header>
      <p className="console-note">
        This model uses the newer ATK settings interface (usage page 0xFF05).
        Its commands are not documented anywhere BROKE can verify, so nothing is
        sent to it. Use the official ATK hub for its settings for now.
      </p>
      <a
        className="console-link"
        href="https://hub.atk.pro/"
        target="_blank"
        rel="noreferrer"
      >
        Open hub.atk.pro ↗
      </a>
    </section>
  );
}
