import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import {
  LogitechKeyboardModules,
  moduleCount,
} from "./LogitechKeyboardModules";
import { LogitechProfilesModule } from "./LogitechProfilesModule";
import { findGrantedHid } from "@/services/browser";
import {
  applyLogi,
  hidppInterface,
  readLogi,
  type LogiChange,
  type LogiHid,
  type LogiState,
} from "@/services/hardware/logitech";
import {
  applyProfile,
  readProfiles,
  type LogiProfiles,
  type ProfileChange,
} from "@/services/hardware/logitechProfiles";
import {
  storedLedEffect,
  type SaveLedEffect,
} from "@/services/hardware/logitechLighting";
import type { Device } from "@/types/device";

const PART = "B02_GROUP_MainPCB";
const onOff = (v: boolean) => (v ? "On" : "Off");

/**
 * Logitech HID++ 2.0 panel. Shows only the features the device itself
 * lists; reads when opened; each change is sent once and read back.
 */
export function LogitechConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<LogiState | null>(null);
  const [profiles, setProfiles] = useState<LogiProfiles | null>(null);
  const [dpi, setDpi] = useState(0);
  const [lod, setLod] = useState(0);
  const [hz, setHz] = useState(0);
  const [freespin, setFreespin] = useState(0);
  const [threshold, setThreshold] = useState(10);
  const [hires, setHires] = useState(0);
  const [invert, setInvert] = useState(0);
  const [onboard, setOnboard] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: LogiState) => {
    setS(x);
    if (x.dpi) {
      setDpi(x.dpi.value);
      if (x.dpi.lod !== null) setLod(x.dpi.lod);
    }
    if (x.rate) setHz(x.rate.hz);
    if (x.smartShift) {
      setFreespin(+x.smartShift.freespin);
      setThreshold(x.smartShift.threshold);
    }
    if (x.wheel) {
      setHires(+x.wheel.hires);
      setInvert(+x.wheel.invert);
    }
    if (x.onboard) setOnboard(+x.onboard.onboard);
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, hidppInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the device again.",
      );
    return granted as LogiHid;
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
  const read = () => void run(async () => adopt(await readLogi(await raw())));
  const apply = (change: LogiChange, label: string) =>
    void run(async () => {
      try {
        const next = await applyLogi(await raw(), change);
        adopt(next);
        const unconfirmed =
          next.lighting?.sendOnly &&
          (change.kind === "ledEffect" || change.kind === "ledColors");
        setDone(
          unconfirmed
            ? `${label} sent. The mouse does not report its lighting, so it cannot be confirmed.`
            : `${label} applied and read back from the device.`,
        );
      } catch (e) {
        setS(null);
        throw e;
      }
    });
  const loadProfiles = () =>
    void run(async () => setProfiles(await readProfiles(await raw())));
  const applyP = (
    change: ProfileChange | (() => ProfileChange),
    label: string,
  ) =>
    void run(async () => {
      const limits = {
        dpis: s?.dpi?.choices ?? [],
        ratesMs: (s?.rate?.choices ?? [])
          .filter((hz) => 1000 % hz === 0)
          .map((hz) => 1000 / hz),
      };
      const next = await applyProfile(
        await raw(),
        typeof change === "function" ? change() : change,
        limits,
      );
      setProfiles(next);
      setDone(`${label} written and read back from the mouse.`);
    });
  const saveLighting: SaveLedEffect = (zone, id, values) =>
    applyP(
      () => ({
        kind: "lighting",
        effect: storedLedEffect(s!.lighting!, zone, id, values),
      }),
      "Lighting",
    );
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);
  let n = 0;
  const idx = () => String(++n).padStart(2, "0");
  /** Keeps `count` numbers for a component that shows several modules. */
  const take = (count: number) => {
    const first = n + 1;
    n += count;
    return first;
  };
  return (
    <section
      className="mouse-console"
      aria-label="Logitech controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={s ? "" : undefined} />
            Logitech · HID++ 2.0
          </p>
          <h2>{s?.name ?? device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Only the features this device reports are shown. Each change is sent
        once and read back. Built from Solaar, libratbag and OpenRGB. On a
        physical device BROKE has checked only a G102 LIGHTSYNC: reading it,
        taking control of its lighting and saving Off to its memory.
      </p>
      {s?.battery && (
        <ConsoleModule
          index={idx()}
          title="Battery"
          part="B02_GROUP_Battery"
          value={s.battery.percent ?? "—"}
          unit={s.battery.percent ? "%" : undefined}
        >
          <p className="module-caption">{s.battery.status}</p>
        </ConsoleModule>
      )}
      {s?.dpi && (
        <ConsoleModule
          index={idx()}
          title="Sensitivity"
          part="B02_GROUP_Sensor"
          value={s.dpi.value}
          unit="DPI"
        >
          <label className="via-range">
            DPI <b>{dpi}</b>
            <input
              type="range"
              className="dpi-slider"
              min={0}
              max={s.dpi.choices.length - 1}
              value={Math.max(0, s.dpi.choices.indexOf(dpi))}
              disabled={busy}
              aria-label="DPI"
              onChange={(e) => setDpi(s.dpi!.choices[Number(e.target.value)])}
            />
          </label>
          <ApplyRow
            from={`${s.dpi.value}`}
            to={`${dpi}`}
            label="Apply DPI"
            changed={dpi !== s.dpi.value}
            busy={busy}
            onApply={() => apply({ kind: "dpi", value: dpi }, "DPI")}
          />
          {s.dpi.lod !== null && (
            <>
              <Segmented
                label="Lift-off distance"
                columns={3}
                value={lod}
                disabled={busy}
                onChange={setLod}
                options={["Low", "Medium", "High"].map((label, value) => ({
                  value,
                  label,
                  name: `${label} lift-off distance`,
                  live: value === s.dpi!.lod,
                }))}
              />
              <ApplyRow
                from={["Low", "Medium", "High"][s.dpi.lod]}
                to={["Low", "Medium", "High"][lod]}
                label="Apply lift-off distance"
                changed={lod !== s.dpi.lod}
                busy={busy}
                onApply={() =>
                  apply({ kind: "lod", value: lod }, "Lift-off distance")
                }
              />
            </>
          )}
        </ConsoleModule>
      )}
      {s?.rate && (
        <ConsoleModule
          index={idx()}
          title="Report rate"
          part={PART}
          value={s.rate.hz}
          unit="Hz"
        >
          <Segmented
            label="Report rate"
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
            label="Apply report rate"
            changed={hz !== s.rate.hz}
            busy={busy}
            onApply={() => apply({ kind: "rate", hz }, "Report rate")}
          />
        </ConsoleModule>
      )}
      {s?.smartShift && (
        <ConsoleModule
          index={idx()}
          title="SmartShift"
          part="B02_GROUP_Wheel"
          value={
            s.smartShift.freespin
              ? "Free spin"
              : `Shift at ${s.smartShift.threshold}`
          }
        >
          <Segmented
            label="Wheel mode"
            value={freespin}
            disabled={busy}
            onChange={setFreespin}
            options={[
              {
                value: 0,
                label: "Ratchet + shift",
                name: "Ratchet with SmartShift",
                live: !s.smartShift.freespin,
              },
              {
                value: 1,
                label: "Free spin",
                name: "Always free spin",
                live: s.smartShift.freespin,
              },
            ]}
          />
          {!freespin && (
            <label className="via-range">
              Shift to free spin at speed <b>{threshold}</b>
              <input
                type="range"
                className="dpi-slider"
                min={1}
                max={50}
                value={Math.min(threshold, 50)}
                disabled={busy}
                aria-label="SmartShift threshold"
                onChange={(e) => setThreshold(Number(e.target.value))}
              />
            </label>
          )}
          <ApplyRow
            from={
              s.smartShift.freespin ? "Free spin" : `${s.smartShift.threshold}`
            }
            to={freespin ? "Free spin" : `${threshold}`}
            label="Apply SmartShift"
            changed={
              freespin !== +s.smartShift.freespin ||
              (!freespin && threshold !== s.smartShift.threshold)
            }
            busy={busy}
            onApply={() =>
              apply(
                { kind: "smartShift", freespin: !!freespin, threshold },
                "SmartShift",
              )
            }
          />
        </ConsoleModule>
      )}
      {s?.wheel && (
        <ConsoleModule
          index={idx()}
          title="Scroll wheel"
          part="B02_GROUP_Wheel"
          value={s.wheel.hires ? "High resolution" : "Standard"}
        >
          <Segmented
            label="Wheel resolution"
            value={hires}
            disabled={busy}
            onChange={setHires}
            options={[
              {
                value: 0,
                label: "Standard",
                name: "Standard resolution",
                live: !s.wheel.hires,
              },
              {
                value: 1,
                label: "High resolution",
                name: "High resolution",
                live: s.wheel.hires,
              },
            ]}
          />
          {s.wheel.canInvert && (
            <Segmented
              label="Scroll direction"
              value={invert}
              disabled={busy}
              onChange={setInvert}
              options={[
                {
                  value: 0,
                  label: "Standard",
                  name: "Standard direction",
                  live: !s.wheel.invert,
                },
                {
                  value: 1,
                  label: "Inverted",
                  name: "Inverted direction",
                  live: s.wheel.invert,
                },
              ]}
            />
          )}
          <ApplyRow
            from={`${s.wheel.hires ? "Hi-res" : "Standard"} · ${s.wheel.invert ? "inverted" : "normal"}`}
            to={`${hires ? "Hi-res" : "Standard"} · ${invert ? "inverted" : "normal"}`}
            label="Apply wheel"
            changed={hires !== +s.wheel.hires || invert !== +s.wheel.invert}
            busy={busy}
            onApply={() =>
              apply(
                { kind: "wheel", hires: !!hires, invert: !!invert },
                "Wheel",
              )
            }
          />
        </ConsoleModule>
      )}
      {s && (
        <LogitechKeyboardModules
          s={s}
          busy={busy}
          apply={apply}
          save={s.lighting?.savable && s.onboard ? saveLighting : undefined}
          first={take(moduleCount(s))}
        />
      )}
      {s?.onboard && (
        <ConsoleModule
          index={idx()}
          title="Onboard memory"
          part={PART}
          value={s.onboard.onboard ? "Onboard" : "Host"}
        >
          <p className="module-caption">
            In onboard mode the mouse uses the profile saved in it, and DPI or
            report rate set here may not apply. Host mode lets BROKE change them
            (until the mouse is switched off).
          </p>
          <Segmented
            label="Profile mode"
            value={onboard}
            disabled={busy}
            onChange={setOnboard}
            options={[
              {
                value: 1,
                label: "Onboard",
                name: "Onboard profiles",
                live: s.onboard.onboard,
              },
              {
                value: 0,
                label: "Host",
                name: "Host mode",
                live: !s.onboard.onboard,
              },
            ]}
          />
          <ApplyRow
            from={onOff(s.onboard.onboard)}
            to={onOff(!!onboard)}
            label="Apply profile mode"
            changed={onboard !== +s.onboard.onboard}
            busy={busy}
            onApply={() =>
              apply({ kind: "onboard", onboard: !!onboard }, "Profile mode")
            }
          />
        </ConsoleModule>
      )}
      {s?.onboard && (
        <LogitechProfilesModule
          s={s}
          profiles={profiles}
          busy={busy}
          index={idx()}
          load={loadProfiles}
          apply={applyP}
        />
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
