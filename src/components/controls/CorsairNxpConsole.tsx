import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  NXP_DPI_MIN,
  NXP_DPI_STEP,
  NXP_LIFT,
  applyCorsairNxp,
  nxpInterface,
  nxpModelFor,
  readCorsairNxp,
  type NxpChange,
  type NxpHid,
  type NxpState,
} from "@/services/hardware/corsairNxp";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const stageName = (i: number) => (i === 0 ? "Sniper" : `Stage ${i}`);

/** Older Corsair RGB mice on the NXP protocol (corsairNxp.ts). */
export function CorsairNxpConsole({ device }: { device: Device }) {
  const model = nxpModelFor(device);
  const busyRef = useRef(false);
  const [s, setS] = useState<NxpState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [snap, setSnap] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: NxpState) => {
    setS(x);
    setDpi(String(x.stages[stage].dpi));
    setSnap(x.snap ? 1 : 0);
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, nxpInterface);
    if (!granted || !nxpInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as NxpHid;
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
    void run(async () => adopt(await readCorsairNxp(await raw())));
  const apply = (change: NxpChange, label: string) =>
    void run(async () => {
      adopt(await applyCorsairNxp(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const cur = s?.stages[stage];
  const on = !!s && (stage === 0 || !!(s.enabled & (1 << stage)));
  const validDpi =
    !!s &&
    Number.isInteger(value) &&
    value >= NXP_DPI_MIN &&
    value <= s.max &&
    value % NXP_DPI_STEP === 0;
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
            {s?.live
              ? `Corsair · live settings${s.firmware ? ` · firmware ${s.firmware}` : ""}`
              : "Corsair · hardware profile"}
          </p>
          <h2>{model?.name ?? "Corsair mouse"}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      {model?.live ? (
        <p className="console-note">
          Changes go to the mouse&apos;s live settings, then are read back. They
          last until the mouse is unplugged, and iCUE may replace them with its
          own profile. Built from OpenMouse, which checked these writes on the
          mouse; not yet checked by BROKE. Polling rate and lighting stay in
          iCUE.
        </p>
      ) : (
        <p className="console-note">
          Changes go to the profile stored in the mouse, then are read back.
          Built from ckb-next and OpenRGB; not yet checked by BROKE. Close
          Corsair iCUE first: while it runs, it controls the mouse. Polling rate
          and lighting stay in iCUE.
        </p>
      )}

      {s && cur && (
        <ConsoleModule
          index="01"
          title="Sensitivity"
          part={SENSOR}
          value={s.stages[s.current].dpi}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={3}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v].dpi));
            }}
            options={s.stages.map((x, i) => ({
              value: i,
              label: String(x.dpi),
              name: `${stageName(i)}: ${x.dpi} DPI${
                i > 0 && !(s.enabled & (1 << i)) ? ", off" : ""
              }`,
              note:
                i > 0 && !(s.enabled & (1 << i))
                  ? `${stageName(i)} · off`
                  : stageName(i),
              live: s.current === i,
            }))}
          />
          <label className="setting-field">
            {stageName(stage)} DPI
            <input
              type="number"
              min={NXP_DPI_MIN}
              max={s.max}
              step={NXP_DPI_STEP}
              value={dpi}
              disabled={busy}
              aria-label={`${stageName(stage)} DPI`}
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={String(cur.dpi)}
            to={dpi}
            label="Apply DPI"
            changed={
              validDpi &&
              (on || !s.live) &&
              (value !== cur.dpi || value !== cur.y)
            }
            busy={busy}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `${stageName(stage)} DPI`)
            }
          />
          {stage > 0 && (
            <ApplyRow
              from={on ? "On" : "Off"}
              to={on ? "off" : "on"}
              label={on ? "Turn this stage off" : "Turn this stage on"}
              changed={!on || s.current !== stage}
              busy={busy}
              onApply={() =>
                apply(
                  { kind: "enabled", stage, on: !on },
                  `${stageName(stage)} ${on ? "off" : "on"}`,
                )
              }
            />
          )}
          {stage > 0 && (
            <ApplyRow
              from={stageName(s.current)}
              to={stageName(stage).toLowerCase()}
              label={s.live ? "Switch to this stage" : "Start at this stage"}
              changed={on && s.current !== stage}
              busy={busy}
              onApply={() =>
                apply(
                  { kind: "current", value: stage },
                  s.live ? "Current stage" : "Starting stage",
                )
              }
            />
          )}
          <p className="module-caption">
            {NXP_DPI_MIN}–{s.max} in steps of {NXP_DPI_STEP}; X and Y together.
            The sniper stage works while its button is held.
            {s.live && " Turn a stage on before changing its DPI."}
          </p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={2}
          title="Lift height"
          part={SENSOR}
          current={s.lift ?? 0}
          options={Array.from(
            { length: NXP_LIFT.max - NXP_LIFT.min + 1 },
            (_, i) => NXP_LIFT.min + i,
          )}
          show={(v) => (v ? `Lift ${v}` : "Not set")}
          label="Apply lift height"
          busy={busy}
          onApply={(v) => apply({ kind: "lift", value: v }, "Lift height")}
        />
      )}
      {s && (
        <ConsoleModule
          index="03"
          title="Angle snapping"
          part={SENSOR}
          value={s.snap ? "On" : "Off"}
        >
          <Segmented
            label="Angle snapping"
            columns={2}
            value={snap}
            disabled={busy}
            onChange={setSnap}
            options={["Off", "On"].map((n, i) => ({
              value: i,
              label: n,
              name: `Angle snapping ${n.toLowerCase()}`,
              live: (s.snap ? 1 : 0) === i,
            }))}
          />
          <ApplyRow
            from={s.snap ? "On" : "Off"}
            to={snap ? "on" : "off"}
            label="Apply angle snapping"
            changed={(s.snap ? 1 : 0) !== snap}
            busy={busy}
            onApply={() =>
              apply({ kind: "snap", on: snap === 1 }, "Angle snapping")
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
