import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  CORSAIR_BRIGHTNESS,
  CORSAIR_LOD,
  applyCorsair,
  corsairInterface,
  corsairName,
  readCorsair,
  type CorsairChange,
  type CorsairHid,
  type CorsairState,
} from "@/services/hardware/corsair";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const BOARD = "B02_GROUP_MainPCB";

/** Corsair Bragi mice (corsair.ts). */
export function CorsairConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<CorsairState | null>(null);
  const [dx, setDx] = useState("");
  const [dy, setDy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: CorsairState) => {
    setS(x);
    setDx(x.dpi ? String(x.dpi.x) : "");
    setDy(x.dpi ? String(x.dpi.y) : "");
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, corsairInterface);
    if (!granted || !corsairInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as CorsairHid;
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
    void run(async () => adopt(await readCorsair(await raw())));
  const apply = (change: CorsairChange, label: string) =>
    void run(async () => {
      adopt(await applyCorsair(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const x = Number(dx),
    y = Number(dy);
  const ok = (v: number) =>
    !!s && Number.isInteger(v) && v >= s.dpiMin && v <= s.dpiMax;
  const w = !!s?.writable;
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
            Corsair · Bragi protocol
          </p>
          <h2>Corsair {s?.name ?? corsairName(device) ?? device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Close iCUE first: while it runs the mouse is in software mode and its
        replies can be mixed with ours. Each change is one command, confirmed by
        reading the mouse again. Built from notes in which the SCIMITAR RGB
        ELITE was checked on hardware; not yet checked by BROKE. Polling rate,
        buttons and lighting effects stay in iCUE.
        {s?.firmware && ` Firmware ${s.firmware}.`}
      </p>
      {s && !w && (
        <p className="module-caption">
          {s.mode === "software"
            ? "iCUE has the mouse in software mode, so BROKE only reads it. Close iCUE and read again."
            : "BROKE only reads this mouse: its writes have not been checked on hardware."}
        </p>
      )}

      {s?.battery && (
        <ConsoleModule
          index="01"
          title="Battery"
          part="B02_GROUP_Battery"
          value={s.battery.percent}
          unit="%"
        >
          {s.battery.state && (
            <p className="module-caption">{s.battery.state}</p>
          )}
        </ConsoleModule>
      )}
      {s?.hertz && (
        <ConsoleModule
          index="02"
          title="Polling rate"
          part={BOARD}
          value={s.hertz}
          unit="Hz"
        >
          <p className="module-caption">
            Read only: changing it makes the mouse reconnect. Set it in iCUE.
          </p>
        </ConsoleModule>
      )}
      {s?.dpi && (
        <ConsoleModule
          index="03"
          title="Sensitivity"
          part={SENSOR}
          value={s.dpi.x === s.dpi.y ? s.dpi.x : `${s.dpi.x} / ${s.dpi.y}`}
          unit="DPI"
        >
          {w && (
            <>
              <div className="dpi-fields">
                <label>
                  X
                  <input
                    type="number"
                    min={s.dpiMin}
                    max={s.dpiMax}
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
                    min={s.dpiMin}
                    max={s.dpiMax}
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
                changed={ok(x) && ok(y) && (x !== s.dpi.x || y !== s.dpi.y)}
                busy={busy}
                onApply={() => apply({ kind: "dpi", x, y }, "DPI")}
              />
            </>
          )}
          <p className="module-caption">
            {s.dpiMin}–{s.dpiMax.toLocaleString("en-US")}. The live DPI; the
            mouse goes back to its stored stage after a replug.
          </p>
        </ConsoleModule>
      )}
      {s?.lod &&
        (w ? (
          <Choice
            index={4}
            title="Lift-off distance"
            part={SENSOR}
            current={CORSAIR_LOD.indexOf(s.lod)}
            options={[0, 1, 2]}
            show={(v) => CORSAIR_LOD[v]}
            label="Apply lift-off"
            busy={busy}
            onApply={(v) =>
              apply({ kind: "lod", value: CORSAIR_LOD[v] }, "Lift-off distance")
            }
          />
        ) : (
          <ConsoleModule
            index="04"
            title="Lift-off distance"
            part={SENSOR}
            value={s.lod}
          />
        ))}
      {s &&
        s.angleSnap !== null &&
        (w ? (
          <Choice
            index={5}
            title="Angle snapping"
            part={SENSOR}
            current={Number(s.angleSnap)}
            options={[0, 1]}
            show={(v) => (v ? "On" : "Off")}
            label="Apply angle snapping"
            busy={busy}
            onApply={(v) =>
              apply({ kind: "angleSnap", value: v === 1 }, "Angle snapping")
            }
          />
        ) : (
          <ConsoleModule
            index="05"
            title="Angle snapping"
            part={SENSOR}
            value={s.angleSnap ? "On" : "Off"}
          />
        ))}
      {s &&
        s.brightness !== null &&
        (w && CORSAIR_BRIGHTNESS.includes(s.brightness) ? (
          <Choice
            index={6}
            title="Lighting brightness"
            part={BOARD}
            current={s.brightness}
            options={CORSAIR_BRIGHTNESS}
            show={(v) => `${v}%`}
            label="Apply brightness"
            busy={busy}
            onApply={(v) =>
              apply({ kind: "brightness", value: v }, "Brightness")
            }
          />
        ) : (
          <ConsoleModule
            index="06"
            title="Lighting brightness"
            part={BOARD}
            value={s.brightness}
            unit="%"
          />
        ))}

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
