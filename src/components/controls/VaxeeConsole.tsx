import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  VAXEE_CLICK,
  applyVaxee,
  readVaxee,
  validVaxeeDpi,
  vaxeeInterface,
  type VaxeeChange,
  type VaxeeHid,
  type VaxeeState,
} from "@/services/hardware/vaxee";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";

/** VAXEE wireless mice and receivers (vaxee.ts). */
export function VaxeeConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<VaxeeState | null>(null);
  const [stage, setStage] = useState(0);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: VaxeeState) => {
    setS(x);
    setStage(x.active);
    setDpi(String(x.stages[x.active]));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, vaxeeInterface);
    if (!granted || !vaxeeInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as VaxeeHid;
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
  const read = () => void run(async () => adopt(await readVaxee(await raw())));
  const apply = (change: VaxeeChange, label: string) =>
    void run(async () => {
      adopt(await applyVaxee(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const onOff = (v: number) => (v ? "On" : "Off");
  return (
    <section
      className="mouse-console"
      aria-label="Mouse controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={s ? "" : undefined} />
            VAXEE · Control Center protocol
          </p>
          <h2>
            {s ? `${s.name}${s.receiver ? " · receiver" : ""}` : device.name}
          </h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is one command, confirmed by reading the mouse again. Built
        from notes on VAXEE Control Center; not yet checked on this mouse by
        BROKE. Profiles and buttons stay in Control Center.
        {s && ` Firmware ${s.firmware}.`}
      </p>

      {s && s.battery !== null && (
        <ConsoleModule
          index="01"
          title="Battery"
          part="B02_GROUP_Battery"
          value={s.battery}
          unit="%"
        >
          <p className="module-caption">
            {s.charging ? "Charging" : "Not charging"}; reported in steps of 5%.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={s.stages[s.active]}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={4}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v]));
            }}
            options={s.stages.map((d, i) => ({
              value: i,
              label: String(d),
              name: `Stage ${i + 1}: ${d} DPI`,
              note: `Stage ${i + 1}`,
              live: i === s.active,
            }))}
          />
          <ApplyRow
            from={`Stage ${s.active + 1}`}
            to={`stage ${stage + 1}`}
            label="Apply DPI stage"
            changed={stage !== s.active}
            busy={busy}
            onApply={() => apply({ kind: "stage", value: stage }, "DPI stage")}
          />
          <label className="setting-field">
            Stage {stage + 1} DPI
            <input
              type="number"
              min={100}
              max={26000}
              step={50}
              value={dpi}
              disabled={busy}
              aria-label="Stage DPI"
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={s.stages[stage]}
            to={dpi}
            label="Apply DPI value"
            changed={validVaxeeDpi(value) && value !== s.stages[stage]}
            busy={busy}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `Stage ${stage + 1} DPI`)
            }
          />
          <p className="module-caption">100–26000 in steps of 50.</p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={3}
          title="Polling rate"
          part="B02_GROUP_MainPCB"
          current={s.hertz}
          options={s.rates}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && (
        <Choice
          index={4}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod === "low" ? 1 : 2}
          options={[1, 2]}
          show={(v) => (v === 1 ? "Low" : "High")}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "lod", value: v === 1 ? "low" : "high" }, "Lift-off")
          }
        />
      )}
      {s && s.clickMs !== null && (
        <Choice
          index={5}
          title="Click latency"
          part="B02_GROUP_MainPCB"
          current={s.clickMs}
          options={VAXEE_CLICK}
          show={(v) => `${v} ms`}
          label="Apply click latency"
          busy={busy}
          onApply={(v) => apply({ kind: "clickMs", value: v }, "Click latency")}
        />
      )}
      {s && s.competitive !== null && (
        <Choice
          index={6}
          title="Tracking mode"
          part={SENSOR}
          current={Number(s.competitive)}
          options={s.receiver ? [1, 0] : [1]}
          show={(v) => (v ? "Competitive" : "Standard (up to 1000 Hz)")}
          label="Apply tracking mode"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "competitive", value: v === 1 }, "Tracking mode")
          }
        />
      )}
      {s && s.motionSync !== null && (
        <Choice
          index={7}
          title="Motion sync"
          part={SENSOR}
          current={Number(s.motionSync)}
          options={[0, 1]}
          show={onOff}
          label="Apply motion sync"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "motionSync", value: v === 1 }, "Motion sync")
          }
        />
      )}
      {s && s.stable !== null && (
        <Choice
          index={8}
          title="Trajectory"
          part={SENSOR}
          current={Number(s.stable)}
          options={[0, 1]}
          show={(v) => (v ? "Stable" : "Smooth")}
          label="Apply trajectory"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "stable", value: v === 1 }, "Trajectory")
          }
        />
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
