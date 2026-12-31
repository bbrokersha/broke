import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import {
  RazerDockModule,
  RazerLogoModule,
  RazerStagesModule,
} from "./RazerMouseModules";
import { findGrantedHid } from "@/services/browser";
import {
  applyRazer,
  razerInterface,
  readRazer,
  sendRazerEffect,
  type RazerChange,
  type RazerEffect,
  type RazerHid,
  type RazerState,
} from "@/services/hardware/razer";
import type { Device } from "@/types/device";

const PART = "B02_GROUP_MainPCB";
const idleSteps = [60, 120, 180, 300, 600, 900];
/** Battery levels are 0 to 255; OpenRazer: 0x3F = 25 %, 0x0C = 5 %. */
const asPercent = (v: number) => Math.round((v / 255) * 100);
const asLevel = (percent: number) => Math.floor((percent * 255) / 100);
const minutes = (s: number) => (s % 60 ? `${s} s` : `${s / 60} min`);

/**
 * Razer panel (OpenRazer protocol). Shows what the device answers to;
 * settings are read back after each change; lighting effects are sent
 * only (Razer devices do not report them).
 */
export function RazerConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<RazerState | null>(null);
  const [dx, setDx] = useState("");
  const [dy, setDy] = useState("");
  const [hz, setHz] = useState(0);
  const [idle, setIdle] = useState(300);
  const [low, setLow] = useState(15);
  const [bright, setBright] = useState<Record<number, number>>({});
  const [effect, setEffect] = useState(1);
  const [color, setColor] = useState("#00ff66");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: RazerState) => {
    setS(x);
    if (x.dpi) {
      setDx(String(x.dpi.x));
      setDy(String(x.dpi.y));
    }
    if (x.rate) setHz(x.rate.hz);
    if (x.idle !== null) setIdle(x.idle);
    if (x.lowBattery !== null) setLow(asPercent(x.lowBattery));
    setBright(Object.fromEntries(x.leds.map((l) => [l.id, l.brightness])));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, razerInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the device again.",
      );
    return granted as RazerHid;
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
      setError(e instanceof Error ? e.message : "The device did not answer.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const read = () => void run(async () => adopt(await readRazer(await raw())));
  const apply = (change: RazerChange, label: string) =>
    void run(async () => {
      try {
        adopt(await applyRazer(await raw(), change));
        setDone(`${label} applied and read back from the device.`);
      } catch (e) {
        setS(null);
        throw e;
      }
    });
  const send = (effects: RazerEffect[]) =>
    void run(async () => {
      await sendRazerEffect(await raw(), effects);
      setDone(
        "Lighting effect sent. Razer devices do not report the effect back, so it cannot be confirmed.",
      );
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);
  const maxDpi = s?.model?.dpiMax ?? 50000;
  const x = Number(dx),
    y = Number(dy);
  const validDpi = (v: number) =>
    Number.isInteger(v) && v >= 100 && v <= maxDpi;
  let n = 0;
  const idx = () => String(++n).padStart(2, "0");
  const led = s?.leds[0];
  return (
    <section
      className="mouse-console"
      aria-label="Razer controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={s ? "" : undefined} />
            Razer {s ? `· firmware ${s.firmware}` : ""}
          </p>
          <h2>{s?.model?.name ?? device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Only what this device answers to is shown. Each setting is read back
        after it is sent. Built from OpenRazer; not yet checked on a physical
        Razer device by BROKE.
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
      {s?.dpi && (
        <ConsoleModule
          index={idx()}
          title="Sensitivity"
          part="B02_GROUP_Sensor"
          value={s.dpi.x === s.dpi.y ? s.dpi.x : `${s.dpi.x} / ${s.dpi.y}`}
          unit="DPI"
        >
          <div className="dpi-fields">
            <label>
              X
              <input
                type="number"
                min={100}
                max={maxDpi}
                step={50}
                value={dx}
                disabled={busy}
                aria-label="X sensitivity"
                onChange={(e) => setDx(e.target.value)}
              />
            </label>
            <label>
              Y
              <input
                type="number"
                min={100}
                max={maxDpi}
                step={50}
                value={dy}
                disabled={busy}
                aria-label="Y sensitivity"
                onChange={(e) => setDy(e.target.value)}
              />
            </label>
          </div>
          <ApplyRow
            from={`${s.dpi.x} / ${s.dpi.y}`}
            to={`${dx} / ${dy}`}
            label="Apply DPI"
            changed={
              validDpi(x) && validDpi(y) && (x !== s.dpi.x || y !== s.dpi.y)
            }
            busy={busy}
            onApply={() => apply({ kind: "dpi", x, y }, "DPI")}
          />
        </ConsoleModule>
      )}
      {s?.stages && (
        <RazerStagesModule
          key={JSON.stringify(s.stages)}
          index={idx()}
          stages={s.stages}
          max={maxDpi}
          busy={busy}
          onApply={(next) => apply({ kind: "stages", ...next }, "DPI stages")}
        />
      )}
      {s?.rate && (
        <ConsoleModule
          index={idx()}
          title="Polling rate"
          part={PART}
          value={s.rate.hz}
          unit="Hz"
        >
          <Segmented
            label="Polling rate"
            columns={Math.min(s.rate.choices.length, 4)}
            value={hz}
            disabled={busy}
            onChange={setHz}
            options={s.rate.choices.map((h) => ({
              value: h,
              label: h >= 1000 ? `${h / 1000}K` : String(h),
              name: `${h} Hz`,
              live: h === s.rate!.hz,
            }))}
          />
          <ApplyRow
            from={`${s.rate.hz} Hz`}
            to={`${hz} Hz`}
            label="Apply polling rate"
            changed={hz !== s.rate.hz}
            busy={busy}
            onApply={() => apply({ kind: "rate", hz }, "Polling rate")}
          />
        </ConsoleModule>
      )}
      {s?.idle !== null && s?.idle !== undefined && (
        <ConsoleModule
          index={idx()}
          title="Sleep"
          part="B02_GROUP_Battery"
          value={minutes(s.idle)}
        >
          <Segmented
            label="Sleep after"
            columns={3}
            value={idle}
            disabled={busy}
            onChange={setIdle}
            options={idleSteps.map((t) => ({
              value: t,
              label: minutes(t),
              name: `Sleep after ${minutes(t)}`,
              live: t === s.idle,
            }))}
          />
          <ApplyRow
            from={minutes(s.idle)}
            to={minutes(idle)}
            label="Apply sleep time"
            changed={idle !== s.idle}
            busy={busy}
            onApply={() => apply({ kind: "idle", seconds: idle }, "Sleep time")}
          />
        </ConsoleModule>
      )}
      {s?.lowBattery !== null && s?.lowBattery !== undefined && (
        <ConsoleModule
          index={idx()}
          title="Low-battery warning"
          part="B02_GROUP_Battery"
          value={asPercent(s.lowBattery)}
          unit="%"
        >
          <label className="via-range">
            Warn at <b>{low}%</b>
            <input
              type="range"
              className="dpi-slider"
              min={5}
              max={25}
              value={low}
              disabled={busy}
              aria-label="Low-battery warning level"
              onChange={(e) => setLow(Number(e.target.value))}
            />
          </label>
          <ApplyRow
            from={`${asPercent(s.lowBattery)}%`}
            to={`${low}%`}
            label="Apply warning level"
            changed={low !== asPercent(s.lowBattery)}
            busy={busy}
            onApply={() =>
              apply(
                { kind: "lowBattery", value: asLevel(low) },
                "Low-battery warning",
              )
            }
          />
        </ConsoleModule>
      )}
      {s?.leds.map((l) => (
        <ConsoleModule
          key={l.id}
          index={idx()}
          title={`${l.name} brightness`}
          part={PART}
          value={Math.round((l.brightness / 255) * 100)}
          unit="%"
        >
          <label className="via-range">
            Brightness <b>{Math.round(((bright[l.id] ?? 0) / 255) * 100)}%</b>
            <input
              type="range"
              className="dpi-slider"
              min={0}
              max={255}
              value={bright[l.id] ?? 0}
              disabled={busy}
              aria-label={`${l.name} brightness`}
              onChange={(e) =>
                setBright((b) => ({ ...b, [l.id]: Number(e.target.value) }))
              }
            />
          </label>
          <ApplyRow
            from={`${l.brightness}`}
            to={`${bright[l.id]}`}
            label={`Apply ${l.name.toLowerCase()} brightness`}
            changed={bright[l.id] !== l.brightness}
            busy={busy}
            onApply={() =>
              apply(
                { kind: "brightness", led: l.id, value: bright[l.id] },
                `${l.name} brightness`,
              )
            }
          />
        </ConsoleModule>
      ))}
      {s?.model && led && (
        <RazerLogoModule index={idx()} led={led.id} busy={busy} onSend={send} />
      )}
      {s?.model?.dock && (
        <RazerDockModule index={idx()} busy={busy} onSend={send} />
      )}
      {led && !s?.model && (
        <ConsoleModule
          index={idx()}
          title="Lighting effect"
          part={PART}
          value="—"
        >
          <p className="module-caption">
            Sent to every light; the device does not report its effect, so this
            cannot be confirmed.
          </p>
          <Segmented
            label="Effect"
            value={effect}
            disabled={busy}
            onChange={setEffect}
            options={[
              { value: 0, label: "Off", name: "Lights off" },
              { value: 1, label: "Static", name: "Static colour" },
              { value: 2, label: "Spectrum", name: "Spectrum cycling" },
            ]}
          />
          {effect === 1 && (
            <label className="via-range">
              Colour
              <input
                type="color"
                value={color}
                disabled={busy}
                aria-label="Static colour"
                onChange={(e) => setColor(e.target.value)}
              />
            </label>
          )}
          <div className="apply-row">
            <span className="apply-diff">Not confirmed by the device</span>
            <button
              type="button"
              className="apply-button"
              disabled={busy}
              onClick={() => {
                const rgb = [1, 3, 5].map((i) =>
                  parseInt(color.slice(i, i + 2), 16),
                ) as [number, number, number];
                send(
                  s!.leds.map((l): RazerEffect =>
                    effect === 0
                      ? { kind: "off", led: l.id }
                      : effect === 2
                        ? { kind: "spectrum", led: l.id }
                        : { kind: "static", led: l.id, rgb },
                  ),
                );
              }}
            >
              Send effect
            </button>
          </div>
        </ConsoleModule>
      )}
      <div
        className="console-status"
        data-state={error ? "error" : done ? "ok" : undefined}
      >
        {busy && <p role="status">Talking to the device…</p>}
        {!busy && done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
