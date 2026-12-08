import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  AMKETTE_EFFECTS,
  amketteInterface,
  amketteWireless,
  applyAmkette,
  readAmkette,
  type AmketteChange,
  type AmketteEffect,
  type AmketteHid,
  type AmketteState,
} from "@/services/hardware/amkette";
import type { Device } from "@/types/device";

const PCB = "B02_GROUP_MainPCB";
const BRIGHTNESS = ["25%", "50%", "75%", "100%"];

/** Amkette XS Flow series, cable and receiver (amkette.ts). */
export function AmketteConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<AmketteState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [effect, setEffect] = useState<AmketteEffect>("Steady");
  const [brightness, setBrightness] = useState(4);
  const [speed, setSpeed] = useState(3);
  const wireless = amketteWireless(device);
  const adopt = (x: AmketteState) => {
    setS(x);
    if (x.effect) setEffect(x.effect);
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, amketteInterface);
    if (!granted || !amketteInterface(granted))
      throw new Error(
        "This device does not share Amkette's settings interface. Connect the mouse again; a Ryunix Kyu Pro MX1 on the same ids is not changed by BROKE.",
      );
    return granted as unknown as AmketteHid;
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
    void run(async () => adopt(await readAmkette(await raw())));
  const apply = (change: AmketteChange, label: string) =>
    void run(async () => {
      adopt(await applyAmkette(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const battery =
    s && ` · ${s.battery}%${s.charging ? " charging" : s.full ? " full" : ""}`;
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
            Amkette · {wireless ? "2.4 GHz receiver" : "cable"}
            {battery}
          </p>
          <h2>Amkette {s?.model ?? "XS series"}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is written, then confirmed by the mouse&apos;s own status
        report. Built from notes in which these settings were written and
        confirmed on a physical XS Flow 2 Speed; not yet checked by BROKE. The
        mouse does not report DPI values, lift-off, sleep or buttons, so those
        stay on Amkette&apos;s page.
        {wireless &&
          " Polling rate is changed over the cable: over the receiver it was not checked."}
        {s && !s.linked && " The mouse is off or asleep: move it to wake it."}
      </p>

      {s && (
        <ConsoleModule
          index="01"
          title="DPI stage"
          part="B02_GROUP_Sensor"
          value={`Stage ${s.stage}`}
        >
          <p className="module-caption">
            The stage the mouse reports. Stage values are set on Amkette&apos;s
            page: the mouse never reports them, so BROKE could not confirm a
            change.
          </p>
        </ConsoleModule>
      )}
      {s && !wireless && (
        <Choice
          index={2}
          title="Polling rate"
          part={PCB}
          current={s.hertz}
          options={s.rates}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && s.lighting && (
        <ConsoleModule
          index="03"
          title="Lighting"
          part={PCB}
          value={s.effect ?? "Unknown"}
        >
          <Segmented
            label="Effect"
            columns={3}
            value={AMKETTE_EFFECTS.findIndex((e) => e.name === effect)}
            disabled={busy}
            onChange={(i) => setEffect(AMKETTE_EFFECTS[i].name)}
            options={AMKETTE_EFFECTS.map((e, i) => ({
              value: i,
              label: e.name,
              name: `Lighting: ${e.name}`,
              live: e.name === s.effect,
            }))}
          />
          {effect === "Steady" && (
            <Segmented
              label="Brightness"
              columns={4}
              value={brightness}
              disabled={busy}
              onChange={setBrightness}
              options={BRIGHTNESS.map((b, i) => ({
                value: i + 1,
                label: b,
                name: `Brightness ${b}`,
              }))}
            />
          )}
          {effect === "Breathe" && (
            <Segmented
              label="Effect speed"
              columns={3}
              value={speed}
              disabled={busy}
              onChange={setSpeed}
              options={[1, 2, 3].map((v) => ({
                value: v,
                label: String(v),
                name: `Speed ${v}`,
              }))}
            />
          )}
          <ApplyRow
            from={s.effect ?? "Unknown"}
            to={effect}
            label="Apply lighting"
            changed
            busy={busy}
            onApply={() =>
              apply({ kind: "light", effect, brightness, speed }, "Lighting")
            }
          />
          <p className="module-caption">
            Breathe takes the colour of the active DPI stage. The effect is
            confirmed by the mouse; brightness and speed are sent with it but
            the mouse does not report them back.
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
