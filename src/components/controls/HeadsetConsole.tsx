import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import { findGrantedHid, getHid } from "@/services/browser";
import {
  applyNova,
  novaInterface,
  readNova,
  sendNova,
  type HeadsetChange,
  type HeadsetHid,
  type HeadsetReading,
  type HeadsetSend,
} from "@/services/hardware/arctis";
import type { Device } from "@/types/device";

const PART = "headphones";
/** Starting points for the equalizer; gains in dB for the ten bands. */
const presets: { name: string; gains: number[] }[] = [
  { name: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: "Bass", gains: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] },
  { name: "Voice", gains: [-2, -2, -1, 0, 1, 3, 4, 3, 1, 0] },
  { name: "Bright", gains: [0, 0, 0, 0, 0, 1, 2, 3, 4, 4] },
];
const autoOff = [0, 5, 10, 15, 30, 60, 90];
const lightNames = ["Off", "Low", "Medium", "High"];
const hz = (f: number) => (f >= 1000 ? `${f / 1000}k` : `${f}`);
const db = (g: number) => `${g > 0 ? "+" : ""}${g}`;
const sidetoneName = (v: number) => (v === 0 ? "Off" : `${v} / 10`);

/**
 * Arctis Nova 5 panel. Reads the base station when opened. Readable
 * settings (EQ, mic, sidetone, limiter) are applied one at a time and
 * confirmed by reading back; the mic-mute light and auto-off are sent only,
 * because the base station never reports them.
 */
export function HeadsetConsole({ device }: { device: Device }) {
  const task = useRef<AbortController | null>(null);
  const raw = useRef<HeadsetHid | null>(null);
  const [reading, setReading] = useState<HeadsetReading | null>(null);
  const [gains, setGains] = useState<number[]>([]);
  const [mic, setMic] = useState(0);
  const [sidetone, setSidetone] = useState(0);
  const [limiter, setLimiter] = useState(0);
  const [light, setLight] = useState(2);
  const [minutes, setMinutes] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (r: HeadsetReading) => {
    setReading(r);
    setGains(r.eq.map((b) => b.gain));
    setMic(r.mic);
    setSidetone(r.sidetone);
    setLimiter(r.limiter ? 1 : 0);
  };
  const run = async (
    work: (device: HeadsetHid, signal: AbortSignal) => Promise<void>,
  ) => {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setError("");
    setDone("");
    try {
      const granted = await findGrantedHid(device.id, novaInterface);
      if (controller.signal.aborted) return;
      if (!granted)
        throw new Error(
          "Device permission is no longer available. Connect the headset again.",
        );
      raw.current = granted as HeadsetHid;
      await work(raw.current, controller.signal);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof Error ? e.message : "The headset operation failed.",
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
      const r = await readNova(hid, signal);
      if (!signal.aborted) adopt(r);
    });
  const apply = (change: HeadsetChange, label: string) =>
    void run(async (hid, signal) => {
      if (!reading) return;
      try {
        const settings = await applyNova(hid, reading, change, signal);
        if (signal.aborted) return;
        adopt({ ...reading, ...settings });
        setDone(`${label} applied and read back from the headset.`);
      } catch (e) {
        // Whatever the headset holds now is unknown: drop shown values.
        setReading(null);
        throw e;
      }
    });
  const send = (setting: HeadsetSend, label: string) =>
    void run(async (hid, signal) => {
      await sendNova(hid, setting, signal);
      if (!signal.aborted)
        setDone(
          `${label} sent. The headset does not report this setting, so it cannot be confirmed.`,
        );
    });
  useEffect(() => {
    const disconnect = (event: Event) => {
      if ((event as Event & { device: unknown }).device !== raw.current) return;
      task.current?.abort();
      task.current = null;
      setReading(null);
      setBusy(false);
      setError("Base station disconnected. Plug it in and read again.");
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
  const r = reading;
  const mix = r ? r.game - r.chat : 0;
  const eqChanged = !!r && gains.some((g, i) => g !== r.eq[i].gain);
  return (
    <section
      className="mouse-console headset-console"
      aria-label="Arctis Nova 5 controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={r ? "" : undefined} />
            SteelSeries · Base station
          </p>
          <h2>Arctis Nova 5</h2>
        </div>
        <button
          type="button"
          className="console-read"
          disabled={busy}
          onClick={read}
        >
          {busy ? "Working…" : "Read again"}
        </button>
      </header>
      <p className="console-note">
        Read when this panel opens. Each change is sent once and confirmed by
        reading the headset again.
      </p>

      <ConsoleModule
        index="01"
        title="Battery"
        part={PART}
        value={r ? `${r.battery}` : undefined}
        unit="%"
      >
        {r && (
          <>
            <div
              className="battery-meter"
              aria-hidden="true"
              style={{ ["--level" as string]: r.battery / 100 }}
            >
              {Array.from({ length: 20 }, (_, i) => (
                <i
                  key={i}
                  style={{ ["--i" as string]: i }}
                  data-on={i < Math.round(r.battery / 5) ? "" : undefined}
                />
              ))}
            </div>
            <p className="module-caption">
              {r.charging ? "Charging" : "Not charging"}
            </p>
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="02"
        title="ChatMix"
        part={PART}
        value={
          r ? (mix === 0 ? "Balanced" : mix > 0 ? "Game" : "Chat") : undefined
        }
      >
        {r && (
          <>
            <div className="chatmix" aria-hidden="true">
              <span>Game {r.game}</span>
              <span className="chatmix-track">
                <i style={{ ["--mix" as string]: (mix + 100) / 200 }} />
              </span>
              <span>Chat {r.chat}</span>
            </div>
            <p className="module-caption">
              Set with the dial on the headset; shown here as read.
            </p>
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="03"
        title="Equalizer"
        part={PART}
        value={
          r
            ? (presets.find((p) => p.gains.every((g, i) => g === r.eq[i].gain))
                ?.name ?? "Custom")
            : undefined
        }
      >
        {r && (
          <>
            <div className="eq-presets" role="group" aria-label="EQ presets">
              {presets.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  disabled={busy}
                  aria-pressed={p.gains.every((g, i) => g === gains[i])}
                  onClick={() => setGains(p.gains)}
                >
                  {p.name}
                </button>
              ))}
              <button
                type="button"
                disabled={busy || !eqChanged}
                onClick={() => setGains(r.eq.map((b) => b.gain))}
              >
                Undo
              </button>
            </div>
            <fieldset className="eq" disabled={busy}>
              <legend className="sr-only">Equalizer bands</legend>
              {r.eq.map((band, i) => (
                <label
                  key={i}
                  className="eq-band"
                  data-changed={gains[i] !== band.gain ? "" : undefined}
                >
                  <span className="eq-value">{db(gains[i])}</span>
                  <input
                    type="range"
                    min={-10}
                    max={10}
                    step={0.5}
                    value={gains[i]}
                    aria-label={`${hz(band.frequency)} Hz gain, dB`}
                    aria-valuetext={`${db(gains[i])} dB`}
                    onChange={(e) =>
                      setGains((old) =>
                        old.map((g, j) =>
                          j === i ? Number(e.target.value) : g,
                        ),
                      )
                    }
                  />
                  <span className="eq-freq">{hz(band.frequency)}</span>
                </label>
              ))}
            </fieldset>
            <ApplyRow
              from="Stored curve"
              to="new curve"
              label="Apply equalizer"
              changed={eqChanged}
              busy={busy}
              onApply={() => apply({ kind: "eq", gains }, "Equalizer")}
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="04"
        title="Microphone"
        part={PART}
        value={r ? `${r.mic}` : undefined}
        unit="/ 15"
      >
        {r && (
          <>
            <input
              type="range"
              className="dpi-slider"
              min={0}
              max={15}
              step={1}
              value={mic}
              disabled={busy}
              aria-label="Microphone volume"
              onChange={(e) => setMic(Number(e.target.value))}
            />
            <ApplyRow
              from={`${r.mic}`}
              to={`${mic}`}
              label="Apply microphone volume"
              changed={mic !== r.mic}
              busy={busy}
              onApply={() =>
                apply({ kind: "mic", value: mic }, "Microphone volume")
              }
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="05"
        title="Sidetone"
        part={PART}
        value={r ? sidetoneName(r.sidetone) : undefined}
      >
        {r && (
          <>
            <p className="module-caption">
              How much of your own voice you hear through the microphone.
            </p>
            <Segmented
              label="Sidetone"
              columns={11}
              value={sidetone}
              disabled={busy}
              onChange={setSidetone}
              options={Array.from({ length: 11 }, (_, v) => ({
                value: v,
                label: String(v),
                name: sidetoneName(v),
                live: v === r.sidetone,
                level: v / 10,
              }))}
            />
            <ApplyRow
              from={sidetoneName(r.sidetone)}
              to={sidetoneName(sidetone)}
              label="Apply sidetone"
              changed={sidetone !== r.sidetone}
              busy={busy}
              onApply={() =>
                apply({ kind: "sidetone", value: sidetone }, "Sidetone")
              }
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="06"
        title="Volume limiter"
        part={PART}
        value={r ? (r.limiter ? "On" : "Off") : undefined}
      >
        {r && (
          <>
            <Segmented
              label="Volume limiter"
              value={limiter}
              disabled={busy}
              onChange={setLimiter}
              options={[
                {
                  value: 0,
                  label: "Off",
                  name: "Limiter off",
                  live: !r.limiter,
                },
                { value: 1, label: "On", name: "Limiter on", live: r.limiter },
              ]}
            />
            <ApplyRow
              from={r.limiter ? "On" : "Off"}
              to={limiter ? "On" : "Off"}
              label="Apply volume limiter"
              changed={limiter !== (r.limiter ? 1 : 0)}
              busy={busy}
              onApply={() =>
                apply(
                  { kind: "limiter", value: limiter === 1 },
                  "Volume limiter",
                )
              }
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule index="07" title="Mic mute light" part={PART} value="—">
        <p className="module-caption">
          The headset does not report this setting: choose a level and send it.
        </p>
        <Segmented
          label="Mic mute light"
          value={light}
          disabled={busy || !r}
          onChange={setLight}
          options={lightNames.map((name, v) => ({
            value: v,
            label: name,
            name: `Light ${name}`,
          }))}
        />
        <div className="apply-row">
          <span className="apply-diff">Not confirmed by the headset</span>
          <button
            type="button"
            className="apply-button"
            disabled={busy || !r}
            onClick={() =>
              send({ kind: "micLight", level: light }, "Mic mute light")
            }
          >
            Send mic light
          </button>
        </div>
      </ConsoleModule>

      <ConsoleModule index="08" title="Auto-off" part={PART} value="—">
        <p className="module-caption">
          Switch the headset off after this long without sound. Not reported by
          the headset.
        </p>
        <Segmented
          label="Auto-off"
          columns={autoOff.length}
          value={minutes}
          disabled={busy || !r}
          onChange={setMinutes}
          options={autoOff.map((m) => ({
            value: m,
            label: m === 0 ? "Never" : `${m}m`,
            name: m === 0 ? "Never switch off" : `${m} minutes`,
          }))}
        />
        <div className="apply-row">
          <span className="apply-diff">Not confirmed by the headset</span>
          <button
            type="button"
            className="apply-button"
            disabled={busy || !r}
            onClick={() => send({ kind: "autoOff", minutes }, "Auto-off")}
          >
            Send auto-off
          </button>
        </div>
      </ConsoleModule>

      <div
        className="console-status"
        data-state={error ? "error" : done ? "ok" : undefined}
      >
        {busy && <p role="status">Talking to the base station…</p>}
        {!busy && done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
