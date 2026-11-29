import { useRef, useState } from "react";
import { ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  sendSteelMouse,
  steelMouseInterface,
  steelMouseSpecFor,
  type SteelMouseHid,
  type SteelMouseSetting,
} from "@/services/hardware/steelseriesMice";
import type { Device } from "@/types/device";

/**
 * SteelSeries mice described by rivalcfg. These mice never report their
 * settings, so nothing can be read: every change is sent (with the save
 * command) and marked unconfirmed.
 */
export function SteelMouseConsole({ device }: { device: Device }) {
  const spec = steelMouseSpecFor(device)!;
  const busyRef = useRef(false);
  const [presets, setPresets] = useState("800, 1600, 3200");
  const [active, setActive] = useState(1);
  const [hz, setHz] = useState(1000);
  const [zone, setZone] = useState(0);
  const [color, setColor] = useState("#ff3300");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const send = (s: SteelMouseSetting, label: string) =>
    void (async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setError("");
      setDone("");
      try {
        const granted = await findGrantedHid(device.id, steelMouseInterface);
        if (!granted)
          throw new Error(
            "Device permission is no longer available. Connect the mouse again.",
          );
        await sendSteelMouse(granted as SteelMouseHid, s);
        setDone(
          `${label} sent and saved. This mouse does not report settings, so it cannot be confirmed.`,
        );
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : "The mouse did not take the setting.",
        );
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    })();
  const list = presets
    .split(",")
    .map((v) => Number(v.trim()))
    .filter((v) => v);
  const row = (label: string, onSend: () => void) => (
    <div className="apply-row">
      <span className="apply-diff">Not confirmed by the mouse</span>
      <button
        type="button"
        className="apply-button"
        disabled={busy}
        onClick={onSend}
      >
        {label}
      </button>
    </div>
  );
  return (
    <section
      className="mouse-console"
      aria-label="SteelSeries controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">SteelSeries · rivalcfg profile</p>
          <h2>{spec.name}</h2>
        </div>
      </header>
      <p className="console-note">
        This mouse never reports its settings, so BROKE cannot read them: each
        change is sent once with the mouse&rsquo;s save command. Built from
        rivalcfg; not yet checked on a physical SteelSeries mouse by BROKE.
      </p>
      <ConsoleModule
        index="01"
        title="Sensitivity"
        part="B02_GROUP_Sensor"
        value="—"
      >
        <label className="via-range">
          DPI presets (200–8500, steps of 100; up to {spec.dpi.maxPresets})
          <input
            type="text"
            value={presets}
            disabled={busy}
            aria-label="DPI presets"
            onChange={(e) => setPresets(e.target.value)}
          />
        </label>
        <Segmented
          label="Active preset"
          value={active}
          disabled={busy}
          onChange={setActive}
          options={list.map((d, i) => ({
            value: i + 1,
            label: String(d),
            name: `Preset ${i + 1}: ${d} DPI`,
          }))}
        />
        {row("Send DPI presets", () =>
          send({ kind: "dpi", presets: list, active }, "DPI presets"),
        )}
      </ConsoleModule>
      <ConsoleModule
        index="02"
        title="Polling rate"
        part="B02_GROUP_MainPCB"
        value="—"
      >
        <Segmented
          label="Polling rate"
          value={hz}
          disabled={busy}
          onChange={setHz}
          options={Object.keys(spec.polling.choices)
            .map(Number)
            .map((h) => ({ value: h, label: String(h), name: `${h} Hz` }))}
        />
        {row("Send polling rate", () =>
          send({ kind: "polling", hz }, "Polling rate"),
        )}
      </ConsoleModule>
      <ConsoleModule
        index="03"
        title="Lighting"
        part="B02_GROUP_MainPCB"
        value="—"
      >
        <Segmented
          label="Light zone"
          value={zone}
          disabled={busy}
          onChange={setZone}
          options={spec.zones.map((z, i) => ({
            value: i,
            label: z.name,
            name: z.name,
          }))}
        />
        <label className="via-range">
          Colour
          <input
            type="color"
            value={color}
            disabled={busy}
            aria-label="Zone colour"
            onChange={(e) => setColor(e.target.value)}
          />
        </label>
        {row("Send colour", () =>
          send(
            {
              kind: "color",
              zone,
              rgb: [1, 3, 5].map((i) =>
                parseInt(color.slice(i, i + 2), 16),
              ) as [number, number, number],
            },
            `${spec.zones[zone].name} colour`,
          ),
        )}
      </ConsoleModule>
      <div
        className="console-status"
        data-state={error ? "error" : done ? "ok" : undefined}
      >
        {busy && <p role="status">Sending to the mouse…</p>}
        {!busy && done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
