import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  EGG_BUTTONS,
  EGG_DEBOUNCE,
  EGG_RATES,
  applyEgg,
  eggInterface,
  eggLimits,
  eggModelFor,
  readEgg,
  validEggDpi,
  type EggChange,
  type EggHid,
  type EggState,
} from "@/services/hardware/endgame";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";

/** Endgame Gear wired 8K mice (endgame.ts). */
export function EggConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<EggState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [button, setButton] = useState(0);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: EggState) => {
    setS(x);
    const next = x.stages[stage - 1] ? stage : 1;
    setStage(next);
    setDpi(String(x.stages[next - 1].x));
    setFilter(String(x.debounce[button] ?? ""));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, eggInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as EggHid;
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
  const read = () => void run(async () => adopt(await readEgg(await raw())));
  const apply = (change: EggChange, label: string) =>
    void run(async () => {
      adopt(await applyEgg(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const current = s?.stages[stage - 1];
  const limits = s ? eggLimits(s.model, s.glassOn) : null;
  const clicks = s?.debounce[button] ?? null;
  const wanted = filter === "" ? NaN : Number(filter);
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
            Endgame Gear · onboard memory
          </p>
          <h2>
            {s?.model.name ?? eggModelFor(device)?.name ?? "Endgame Gear mouse"}
          </h2>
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
        Each change is confirmed by reading the mouse again. Built from the
        OpenMouse project’s protocol notes; not yet checked on this mouse by
        BROKE. Buttons, GX modes, glass mode and LEDs stay in Endgame Gear’s
        tool.
      </p>

      {s && current && limits && (
        <ConsoleModule
          index="01"
          title="Sensitivity"
          part={SENSOR}
          value={current.x}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={Math.min(s.stages.length, 4)}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v - 1].x));
            }}
            options={s.stages.map((d, i) => ({
              value: i + 1,
              label: String(d.x),
              name: `Stage ${i + 1}: ${d.x} / ${d.y} DPI`,
              note: `Stage ${i + 1}`,
            }))}
          />
          <label className="setting-field">
            Stage {stage} DPI
            <input
              type="number"
              min={limits.min}
              max={limits.max}
              value={dpi}
              disabled={busy}
              aria-label="Stage DPI"
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={current.x}
            to={dpi}
            label="Apply DPI value"
            changed={
              validEggDpi(s.model, value) &&
              (value !== current.x || value !== current.y)
            }
            busy={busy}
            onApply={() => apply({ kind: "dpi", stage, value }, "DPI value")}
          />
          <p className="module-caption">
            {limits.min}–{limits.max}; X and Y together. The mouse does not
            report which stage is in use.
          </p>
        </ConsoleModule>
      )}
      {s && !s.glassOn && s.hertz !== null && (
        <Choice
          index={2}
          title="Polling rate"
          part="B02_GROUP_MainPCB"
          current={s.hertz}
          options={EGG_RATES}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && !s.model.sync8k && (
        <p className="console-note">
          On this model, 8000 Hz also switches motion sync off.
        </p>
      )}
      {s?.glassOn && (
        <p className="console-note">
          Glass mode is on, so the mouse manages the polling rate.
        </p>
      )}
      {s && s.lod !== null && limits && (
        <Choice
          index={3}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod}
          options={limits.lod}
          show={(v) => `${v} mm`}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) => apply({ kind: "lod", value: v }, "Lift-off distance")}
        />
      )}
      {s &&
        (
          [
            ["motionSync", "Motion sync"],
            ["angleSnap", "Angle snapping"],
            ["ripple", "Ripple control"],
            ["slamclick", "Slamclick filter"],
          ] as const
        ).map(([key, name], i) => (
          <Choice
            key={key}
            index={4 + i}
            title={name}
            part={SENSOR}
            current={Number(s[key])}
            options={[0, 1]}
            show={(v) => (v ? "On" : "Off")}
            label={`Apply ${name.toLowerCase()}`}
            busy={busy}
            onApply={(v) => apply({ kind: key, value: v === 1 }, name)}
          />
        ))}
      {s && (
        <ConsoleModule
          index="08"
          title="Click filter"
          part="B02_GROUP_MainPCB"
          value={clicks ?? "GX"}
          unit={clicks === null ? undefined : "ms"}
        >
          <Segmented
            label="Mouse button"
            columns={3}
            value={button}
            disabled={busy}
            onChange={(v) => {
              setButton(v);
              setFilter(String(s.debounce[v] ?? ""));
            }}
            options={s.debounce.map((ms, i) => ({
              value: i,
              label: EGG_BUTTONS[i],
              name: `${EGG_BUTTONS[i]} button`,
              note: ms === null ? "GX mode" : `${ms} ms`,
            }))}
          />
          {clicks === null ? (
            <p className="module-caption">
              This button is in GX mode, so its filter is left as it is.
            </p>
          ) : (
            <>
              <label className="setting-field">
                {EGG_BUTTONS[button]} filter, ms
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={filter}
                  disabled={busy}
                  aria-label="Click filter time"
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
              <ApplyRow
                from={clicks}
                to={filter}
                label="Apply click filter"
                changed={EGG_DEBOUNCE.includes(wanted) && wanted !== clicks}
                busy={busy}
                onApply={() =>
                  apply(
                    { kind: "debounce", button, value: wanted },
                    `${EGG_BUTTONS[button]} click filter`,
                  )
                }
              />
              <p className="module-caption">0–25 ms.</p>
            </>
          )}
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
