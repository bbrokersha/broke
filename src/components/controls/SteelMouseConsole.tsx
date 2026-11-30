import { useEffect, useRef, useState } from "react";
import { ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  readSteelBattery,
  sendSteelMouse,
  steelMouseInterface,
  steelMouseSpecFor,
  type RivalSetting,
  type RivalValue,
  type SteelMouseHid,
} from "@/services/hardware/steelseriesMice";
import type { Device } from "@/types/device";

const rgbOf = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];

/**
 * Any SteelSeries mouse described by rivalcfg. The controls are built
 * from the mouse's profile; these mice never report their settings, so
 * every change is sent (with the save command) and marked unconfirmed.
 */
export function SteelMouseConsole({ device }: { device: Device }) {
  const spec = steelMouseSpecFor(device)!;
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [battery, setBattery] = useState<
    { percent: number; charging: boolean } | null | undefined
  >(spec.battery ? undefined : null);
  const raw = async () => {
    const granted = await findGrantedHid(device.id, steelMouseInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as SteelMouseHid;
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
      setError(
        e instanceof Error ? e.message : "The mouse did not take the setting.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    if (spec.battery)
      void run(async () => setBattery(await readSteelBattery(await raw())));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);
  const send = (name: string, s: RivalSetting, value: RivalValue) =>
    void run(async () => {
      await sendSteelMouse(await raw(), name, value);
      setDone(
        `${s.label} sent and saved. This mouse does not report its settings, so it cannot be confirmed.`,
      );
    });
  let n = 0;
  const idx = () => String(++n).padStart(2, "0");
  return (
    <section
      className="mouse-console"
      aria-label="SteelSeries controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">SteelSeries · rivalcfg profile</p>
          <h2>
            {spec.models.find((m) => m.product_id === device.productId)?.name ??
              spec.name}
          </h2>
        </div>
      </header>
      <p className="console-note">
        These mice never report their settings, so BROKE cannot read them: each
        change is sent once with the mouse&rsquo;s save command. Built from
        rivalcfg; not yet checked on a physical SteelSeries mouse by BROKE.
        {spec.skipped.length > 0 &&
          ` Not offered yet: ${spec.skipped.join(", ")}.`}
      </p>
      {spec.battery && (
        <ConsoleModule
          index={idx()}
          title="Battery"
          part="B02_GROUP_Battery"
          value={
            battery === undefined
              ? undefined
              : battery === null
                ? "—"
                : battery.percent
          }
          unit={battery ? "%" : undefined}
        >
          {battery === null && (
            <p className="module-caption">
              No reading: the mouse may be asleep or off.
            </p>
          )}
          {battery && (
            <p className="module-caption">
              {battery.charging ? "Charging" : "Not charging"}
            </p>
          )}
        </ConsoleModule>
      )}
      {Object.entries(spec.settings).map(([name, s]) => (
        <ConsoleModule
          key={name}
          index={idx()}
          title={s.label}
          part="B02_GROUP_MainPCB"
          value="—"
        >
          <SettingInput
            setting={s}
            busy={busy}
            onSend={(v) => send(name, s, v)}
          />
        </ConsoleModule>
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

function SettingInput({
  setting: s,
  busy,
  onSend,
}: {
  setting: RivalSetting;
  busy: boolean;
  onSend: (v: RivalValue) => void;
}) {
  const [choice, setChoice] = useState(
    String(s.default ?? Object.keys(s.choices ?? {})[0] ?? ""),
  );
  const [color, setColor] = useState("#ff3300");
  const [off, setOff] = useState(false);
  const [num, setNum] = useState(Number(s.default ?? s.input_range?.[0] ?? 0));
  const [presets, setPresets] = useState(String(s.default ?? "800, 1600"));
  const [active, setActive] = useState(1);
  const sendRow = (value: () => RivalValue) => (
    <div className="apply-row">
      <span className="apply-diff">Not confirmed by the mouse</span>
      <button
        type="button"
        className="apply-button"
        disabled={busy}
        onClick={() => onSend(value())}
      >
        Send {s.label.toLowerCase()}
      </button>
    </div>
  );
  if (s.value_type === "choice") {
    const keys = Object.keys(s.choices ?? {});
    return (
      <>
        <label className="setting-field">
          {s.description ?? s.label}
          <select
            value={choice}
            disabled={busy}
            aria-label={s.label}
            onChange={(e) => setChoice(e.target.value)}
          >
            {keys.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        {sendRow(() => ({ kind: "choice", value: choice }))}
      </>
    );
  }
  if (s.value_type === "rgbcolor" || s.value_type === "reactive_rgbcolor")
    return (
      <>
        <label className="via-range">
          Colour
          <input
            type="color"
            value={color}
            disabled={busy || off}
            aria-label={s.label}
            onChange={(e) => setColor(e.target.value)}
          />
        </label>
        {s.value_type === "reactive_rgbcolor" && (
          <label className="via-toggle">
            <input
              type="checkbox"
              checked={off}
              disabled={busy}
              onChange={(e) => setOff(e.target.checked)}
            />
            Off
          </label>
        )}
        {sendRow(() => ({ kind: "color", rgb: off ? null : rgbOf(color) }))}
      </>
    );
  if (s.value_type === "range" || s.value_type === "range_choice") {
    const [min, max, step] = s.input_range ?? [0, 100, 1];
    return (
      <>
        <label className="via-range">
          {s.description ?? s.label} <b>{num}</b>
          <input
            type="range"
            className="dpi-slider"
            min={min}
            max={max}
            step={step}
            value={num}
            disabled={busy}
            aria-label={s.label}
            onChange={(e) => setNum(Number(e.target.value))}
          />
        </label>
        {sendRow(() => ({ kind: "number", value: num }))}
      </>
    );
  }
  if (
    s.value_type === "multidpi_range" ||
    s.value_type === "multidpi_range_choice"
  ) {
    const list = presets
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((v) => v);
    const [min, max] = s.input_range ?? [0, 0];
    return (
      <>
        <label className="via-range">
          DPI presets ({min}–{max}, up to {s.max_preset_count})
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
          value={Math.min(active, Math.max(1, list.length))}
          disabled={busy}
          onChange={setActive}
          options={list.map((d, i) => ({
            value: i + 1,
            label: String(d),
            name: `Preset ${i + 1}: ${d} DPI`,
          }))}
        />
        {sendRow(() => ({ kind: "dpi", presets: list, active }))}
      </>
    );
  }
  // "none": a plain action (e.g. a reset) with no value.
  return sendRow(() => ({ kind: "none" }));
}
