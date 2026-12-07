import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  GEARHUB_ACTIONS,
  GEARHUB_CUSTOM,
  GEARHUB_DEBOUNCE,
  GEARHUB_DPI_STEP,
  GEARHUB_SLEEP,
  applyGearhub,
  gearhubInterface,
  gearhubLod,
  readGearhub,
  type GearhubChange,
  type GearhubHid,
  type GearhubState,
} from "@/services/hardware/gearhub";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const BOARD = "B02_GROUP_MainPCB";
const sleepText = (v: number) =>
  v === 0 ? "Never" : v < 60 ? `${v} s` : `${v / 60} min`;

/** GearHub-V5 mice (gearhub.ts): AJAZZ, Lingbao, Attack Shark. */
export function GearhubConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<GearhubState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [button, setButton] = useState(3);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: GearhubState) => {
    setS(x);
    const shown = x.stages[stage - 1] ? stage : 1;
    setStage(shown);
    setDpi(String(x.stages[shown - 1].x));
    setPick(x.buttons?.[button]?.action ?? "");
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, gearhubInterface);
    if (!granted || !gearhubInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as GearhubHid;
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
  const read = () =>
    void run(async () => adopt(await readGearhub(await raw())));
  const apply = (change: GearhubChange, label: string) =>
    void run(async () => {
      adopt(await applyGearhub(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const locked = busy || !s?.model.writes;
  const value = Number(dpi);
  const cur = s?.stages[stage - 1];
  const valid =
    !!s &&
    Number.isInteger(value) &&
    value >= GEARHUB_DPI_STEP &&
    value <= s.model.max &&
    value % GEARHUB_DPI_STEP === 0;
  const bound = s?.buttons?.[button];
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
            GearHub-V5 protocol
            {s && ` · ${s.link === "receiver" ? "2.4 GHz receiver" : "cable"}`}
          </p>
          <h2>{s ? s.model.name : "GearHub-V5 mouse"}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        {s && !s.model.writes
          ? `The source notes only read the ${s.model.name}, so BROKE shows its settings and does not change them.`
          : "Each change is written once and confirmed by reading the mouse again. Built from notes in which every setting here was written and read back on a physical mouse; not yet checked by BROKE. Macros, keyboard keys, stage colours and Bluetooth stay in the vendor app."}
        {s?.firmware && ` Firmware ${s.firmware}.`}
        {s?.battery != null && ` Battery ${s.battery}%.`}
      </p>

      {s && s.hertz !== null && (
        <Choice
          index={1}
          title="Polling rate"
          part={BOARD}
          current={s.hertz}
          options={s.rates}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={locked}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && cur && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={s.active ? s.stages[s.active - 1].x : cur.x}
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
            options={s.stages.map((st, i) => ({
              value: i + 1,
              label: st.x === st.y ? String(st.x) : `${st.x}/${st.y}`,
              name: `Stage ${i + 1}: ${st.x} DPI`,
              note: `Stage ${i + 1}`,
              live: s.active === i + 1,
            }))}
          />
          <ApplyRow
            from={s.active ? `Stage ${s.active}` : "Unknown stage"}
            to={`stage ${stage}`}
            label="Make this stage active"
            changed={s.active !== stage}
            busy={locked}
            onApply={() =>
              apply({ kind: "active", value: stage }, "Active stage")
            }
          />
          <label className="setting-field">
            Stage {stage} DPI
            <input
              type="number"
              min={GEARHUB_DPI_STEP}
              max={s.model.max}
              step={GEARHUB_DPI_STEP}
              value={dpi}
              disabled={locked}
              aria-label={`Stage ${stage} DPI`}
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={cur.x}
            to={dpi}
            label="Apply DPI"
            changed={valid && (value !== cur.x || value !== cur.y)}
            busy={locked}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `Stage ${stage} DPI`)
            }
          />
          <p className="module-caption">
            50–{s.model.max.toLocaleString("en")} in steps of 50; both axes get
            the same value.
          </p>
        </ConsoleModule>
      )}
      {s && s.lod !== null && (
        <Choice
          index={3}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod}
          options={gearhubLod(s.model)}
          show={(v) => `${v} mm`}
          label="Apply lift-off"
          busy={locked}
          onApply={(v) => apply({ kind: "lod", value: v }, "Lift-off distance")}
        />
      )}
      {s && s.debounce !== null && (
        <Choice
          index={4}
          title="Debounce"
          part="B02_GROUP_LeftButton"
          current={s.debounce}
          options={GEARHUB_DEBOUNCE}
          show={(v) => `${v} ms`}
          label="Apply debounce"
          busy={locked}
          onApply={(v) => apply({ kind: "debounce", value: v }, "Debounce")}
        />
      )}
      {s &&
        (
          [
            ["angleSnap", "Angle snapping"],
            ["ripple", "Ripple control"],
          ] as const
        ).map(([key, name], i) => (
          <Choice
            key={key}
            index={5 + i}
            title={name}
            part={SENSOR}
            current={Number(s[key])}
            options={[0, 1]}
            show={(v) => (v ? "On" : "Off")}
            label={`Apply ${name.toLowerCase()}`}
            busy={locked}
            onApply={(v) => apply({ kind: key, value: v === 1 }, name)}
          />
        ))}
      {s && (
        <Choice
          index={7}
          title="Sleep"
          part={BOARD}
          current={s.sleep}
          options={
            GEARHUB_SLEEP.includes(s.sleep)
              ? GEARHUB_SLEEP
              : [...GEARHUB_SLEEP, s.sleep].sort((a, b) => a - b)
          }
          show={sleepText}
          label="Apply sleep time"
          busy={locked}
          onApply={(v) => apply({ kind: "sleep", value: v }, "Sleep time")}
        />
      )}
      {s?.buttons && bound && (
        <ConsoleModule
          index="08"
          title="Buttons"
          part="B02_GROUP_LeftButton"
          value={bound.action}
        >
          <Segmented
            label="Button"
            columns={3}
            value={button}
            disabled={busy}
            onChange={(v) => {
              setButton(v);
              setPick(s.buttons![v].action);
            }}
            options={s.buttons.map((b, i) => ({
              value: i,
              label: b.name,
              name: `${b.name}: ${b.action}`,
              note: b.action,
            }))}
          />
          <label className="setting-field">
            {bound.name} does
            <select
              value={pick}
              disabled={locked}
              aria-label={`Action for ${bound.name}`}
              onChange={(e) => setPick(e.target.value)}
            >
              {bound.action === GEARHUB_CUSTOM && (
                <option value={GEARHUB_CUSTOM}>
                  Custom (set in the vendor app)
                </option>
              )}
              {GEARHUB_ACTIONS.map(([name]) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <ApplyRow
            from={bound.action}
            to={pick}
            label="Apply button"
            changed={pick !== bound.action && pick !== GEARHUB_CUSTOM}
            busy={locked}
            onApply={() =>
              apply(
                { kind: "button", index: button, action: pick },
                `${bound.name} button`,
              )
            }
          />
          <p className="module-caption">
            Left click must stay on at least one button.
          </p>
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
