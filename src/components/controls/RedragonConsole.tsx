import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  REDRAGON_EFFECTS,
  REDRAGON_LOD,
  REDRAGON_RATES,
  applyRedragon,
  readRedragon,
  redragonActions,
  redragonInterface,
  redragonModelFor,
  redragonSnap,
  type RedragonChange,
  type RedragonHid,
  type RedragonState,
} from "@/services/hardware/redragon";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const PCB = "B02_GROUP_MainPCB";
const show = (v: number | null) => (v === null ? "—" : String(v));

/** Redragon Holtek wired mice (redragon.ts). */
export function RedragonConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<RedragonState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [button, setButton] = useState(0);
  const [pick, setPick] = useState("");
  const [color, setColor] = useState("#ff0000");
  const adopt = (x: RedragonState) => {
    setS(x);
    const b = x.buttons?.[button] ?? x.buttons?.[0];
    if (b) setPick(b.action);
    if (x.light?.color) setColor(x.light.color);
    setDpi(String(x.stages[stage - 1] ?? ""));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, redragonInterface);
    if (!granted || !redragonInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as RedragonHid;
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
    void run(async () => adopt(await readRedragon(await raw())));
  const apply = (change: RedragonChange, label: string) =>
    void run(async () => {
      adopt(await applyRedragon(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const model = s?.model ?? redragonModelFor(device);
  const value = Number(dpi);
  const cur = s?.stages[stage - 1] ?? null;
  const snapped =
    s && Number.isFinite(value) && value > 0
      ? s.model.labels[redragonSnap(s.model, value)]
      : null;
  const min = model?.labels[0] ?? 0;
  const max = model?.labels[model.labels.length - 1] ?? 0;
  const bound = s?.buttons?.[button];
  const actions = s ? redragonActions(s.model) : [];
  const light = s?.light;
  const effect = REDRAGON_EFFECTS.find((e) => e.name === light?.mode);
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
            Redragon · cable
          </p>
          <h2>Redragon {model?.name ?? device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is written, then read back from the mouse. Built from notes
        in which these settings were written and read back on physical Redragon
        mice; not yet checked by BROKE. Stages, polling and lift-off belong to
        the active profile. Macros stay in the Redragon software.
        {s && !s.buttons && " So do buttons on this model."}
        {s && !s.light && " Lighting is not changed here on this model."}
      </p>

      {s && (
        <Choice
          index={1}
          title="Onboard profile"
          part={PCB}
          current={s.profile}
          options={[1, 2, 3, 4, 5]}
          show={(v) => `Profile ${v}`}
          label="Switch profile"
          busy={busy}
          onApply={(v) => apply({ kind: "profile", value: v }, "Profile")}
        />
      )}
      {s && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={s.stages[s.active - 1] ?? 0}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={3}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v - 1] ?? ""));
            }}
            options={s.stages.map((v, i) => ({
              value: i + 1,
              label: show(v),
              name: `Stage ${i + 1}: ${show(v)} DPI`,
              note: `Stage ${i + 1}`,
              live: s.active === i + 1,
            }))}
          />
          <ApplyRow
            from={`Stage ${s.active}`}
            to={`stage ${stage}`}
            label="Make this stage active"
            changed={s.active !== stage}
            busy={busy}
            onApply={() =>
              apply({ kind: "active", value: stage }, "Active stage")
            }
          />
          <label className="setting-field">
            Stage {stage} DPI
            <input
              type="number"
              min={min}
              max={max}
              value={dpi}
              disabled={busy}
              aria-label={`Stage ${stage} DPI`}
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={show(cur)}
            to={snapped === null ? dpi : String(snapped)}
            label="Apply DPI"
            changed={
              snapped !== null &&
              value >= min &&
              value <= max &&
              snapped !== cur
            }
            busy={busy}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `Stage ${stage} DPI`)
            }
          />
          <p className="module-caption">
            {min.toLocaleString("en-US")}–{max.toLocaleString("en-US")}; the
            value snaps to the nearest step the Redragon software offers. Both
            axes get the same value.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={3}
          title="Polling rate"
          part={PCB}
          current={s.hertz}
          options={REDRAGON_RATES.map(([hz]) => hz)}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && s.lod !== null && (
        <Choice
          index={4}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod}
          options={[0, 1, 2]}
          show={(v) => REDRAGON_LOD[v]}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) => apply({ kind: "lod", value: v }, "Lift-off distance")}
        />
      )}

      {s?.buttons && bound && (
        <ConsoleModule
          index="05"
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
              disabled={busy}
              aria-label={`Action for ${bound.name}`}
              onChange={(e) => setPick(e.target.value)}
            >
              {!actions.includes(bound.action) && (
                <option value={bound.action}>{bound.action}</option>
              )}
              {actions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <ApplyRow
            from={bound.action}
            to={pick}
            label="Apply button"
            changed={pick !== bound.action && actions.includes(pick)}
            busy={busy}
            onApply={() =>
              apply(
                { kind: "button", index: button, action: pick },
                `${bound.name} button`,
              )
            }
          />
          <p className="module-caption">
            Buttons belong to the active profile. Left click must stay on at
            least one button. Macros and other vendor actions are shown and left
            as they are.
          </p>
        </ConsoleModule>
      )}
      {s && light && (
        <ConsoleModule
          index="06"
          title="Lighting"
          part={PCB}
          value={light.mode ?? "Unknown"}
        >
          <Segmented
            label="Effect"
            columns={3}
            value={REDRAGON_EFFECTS.findIndex((e) => e.name === light.mode)}
            disabled={busy}
            onChange={(i) =>
              apply(
                { kind: "light", mode: REDRAGON_EFFECTS[i].name },
                "Lighting effect",
              )
            }
            options={REDRAGON_EFFECTS.filter(
              (e) => e.write || e.name === light.mode,
            ).map((e) => ({
              value: REDRAGON_EFFECTS.indexOf(e),
              label: e.name,
              name: `Lighting: ${e.name}`,
              live: e.name === light.mode,
            }))}
          />
          {effect?.write && effect.color && (
            <>
              <label className="setting-field">
                Colour
                <input
                  type="color"
                  value={color}
                  disabled={busy}
                  aria-label="Lighting colour"
                  onChange={(e) => setColor(e.target.value)}
                />
              </label>
              <ApplyRow
                from={light.color ?? "—"}
                to={color}
                label="Apply colour"
                changed={color.toLowerCase() !== light.color}
                busy={busy}
                onApply={() =>
                  apply(
                    { kind: "light", mode: effect.name, color },
                    "Lighting colour",
                  )
                }
              />
            </>
          )}
          {effect?.write && effect.speed && light.speed !== null && (
            <Choice
              index={7}
              title="Effect speed"
              part={PCB}
              current={light.speed}
              options={[1, 2, 3, 4, 5, 6, 7, 8]}
              show={String}
              label="Apply speed"
              busy={busy}
              onApply={(v) =>
                apply(
                  { kind: "light", mode: effect.name, speed: v },
                  "Effect speed",
                )
              }
            />
          )}
          {effect?.write && light.brightness !== null && (
            <Choice
              index={8}
              title="Brightness"
              part={PCB}
              current={light.brightness}
              options={[1, 2, 3]}
              show={(v) => ["Low", "Medium", "High"][v - 1]}
              label="Apply brightness"
              busy={busy}
              onApply={(v) =>
                apply(
                  { kind: "light", mode: effect.name, brightness: v },
                  "Brightness",
                )
              }
            />
          )}
          <p className="module-caption">
            Lighting is shared by all profiles. Each effect keeps its own
            colour, speed and brightness. Flash is shown but set only in the
            Redragon software.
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
