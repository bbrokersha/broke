import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  viaInterface,
  viaKeyLabel,
  viaKeycodes,
  withVia,
  type ViaHid,
} from "@/services/hardware/via";
import {
  fetchDefinition,
  showIf,
  type ViaControl,
  type ViaDefinition,
} from "@/services/hardware/viaDefinitions";
import type { Device } from "@/types/device";

const PART = "B03_GRP_KEYCAPS";
const width = (c: ViaControl) =>
  c.type === "color"
    ? 2
    : c.type === "range" && (c.options as [number, number])[1] > 255
      ? 2
      : 1;
const toNumber = (c: ViaControl, bytes: number[]) =>
  width(c) === 2 ? (bytes[0] << 8) | bytes[1] : bytes[0];
const toBytes = (c: ViaControl, v: number) =>
  width(c) === 2 ? [(v >> 8) & 0xff, v & 0xff] : [v & 0xff];
// Brightness is rescaled by the firmware; allow its rounding on read back.
const close = (c: ViaControl, a: number, b: number) =>
  c.type === "range" ? Math.abs(a - b) <= 3 : a === b;
const hsl = (hs: number) =>
  `hsl(${Math.round((((hs >> 8) & 0xff) / 255) * 360)} ${Math.round(((hs & 0xff) / 255) * 100)}% 50%)`;

/**
 * Any VIA keyboard: keymap per layer and the keyboard's own settings
 * menus, both from its official VIA definition. Every key change and
 * setting is sent once and read back before it is shown as applied.
 */
export function ViaConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [def, setDef] = useState<ViaDefinition | null | undefined>(undefined);
  const [protocol, setProtocol] = useState(0);
  const [layers, setLayers] = useState(0);
  const [layer, setLayer] = useState(0);
  const [keymap, setKeymap] = useState<number[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [code, setCode] = useState(0);
  const [values, setValues] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const raw = async () => {
    const granted = await findGrantedHid(device.id, viaInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the keyboard again.",
      );
    return granted as ViaHid;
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
      setError(e instanceof Error ? e.message : "The keyboard did not answer.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const controls = def?.menus.flatMap((m) => m.controls) ?? [];
  const load = (d: ViaDefinition, which = layer) =>
    run(async () => {
      await withVia(await raw(), async (s) => {
        setProtocol(s.protocol);
        setLayers(s.layers);
        setKeymap(await s.readLayer(which, d.rows, d.cols));
        const read: Record<string, number> = {};
        for (const c of d.menus.flatMap((m) => m.controls))
          try {
            read[c.key] = toNumber(
              c,
              await s.getValue(c.channel, c.id, width(c)),
            );
          } catch {
            // A menu item the firmware does not answer stays unavailable.
          }
        setValues(read);
        setDraft(read);
      });
    });
  useEffect(() => {
    if (device.vendorId === null || device.productId === null) return;
    fetchDefinition(device.vendorId, device.productId)
      .then((d) => {
        setDef(d);
        if (d) void load(d, 0);
      })
      .catch(() => {
        setDef(null);
        setError(
          "Could not reach usevia.app for this keyboard's layout. Check the connection and reload.",
        );
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);
  const changeLayer = (next: number) => {
    setLayer(next);
    setPicked(null);
    if (def) void load(def, next);
  };
  const index = (row: number, col: number) => row * (def?.cols ?? 0) + col;
  const pickedKey = def && picked !== null ? def.keys[picked] : null;
  const current =
    pickedKey && keymap ? keymap[index(pickedKey.row, pickedKey.col)] : null;
  const applyKey = () =>
    run(async () => {
      if (!pickedKey || current === null || !def) return;
      await withVia(await raw(), async (s) => {
        const actual = await s.setKey(
          layer,
          pickedKey.row,
          pickedKey.col,
          current,
          code,
        );
        setKeymap((old) => {
          const next = [...(old ?? [])];
          next[index(pickedKey.row, pickedKey.col)] = actual;
          return next;
        });
      });
      setDone("Key applied and read back from the keyboard.");
    });
  const applyControl = (c: ViaControl) =>
    run(async () => {
      const value = draft[c.key];
      await withVia(await raw(), async (s) => {
        await s.setValue(c.channel, c.id, toBytes(c, value));
        const back = toNumber(c, await s.getValue(c.channel, c.id, width(c)));
        if (!close(c, back, value))
          throw new Error(
            `${c.label}: the keyboard did not confirm the change. Nothing was saved.`,
          );
        await s.save(c.channel);
        setValues((v) => ({ ...v, [c.key]: back }));
        setDraft((v) => ({ ...v, [c.key]: back }));
      });
      setDone(`${c.label} applied, read back and saved on the keyboard.`);
    });

  if (def === undefined)
    return (
      <section className="mouse-console" aria-label="VIA keyboard">
        <p className="console-note">
          Loading this keyboard&rsquo;s layout from usevia.app…
        </p>
      </section>
    );
  if (def === null)
    return (
      <section className="mouse-console" aria-label="VIA keyboard">
        <header className="console-head">
          <div>
            <p className="console-kicker">VIA · raw HID</p>
            <h2>{device.name}</h2>
          </div>
        </header>
        <p className="console-note">
          {error ||
            "This keyboard speaks VIA, but VIA does not list its model, so its key layout is unknown. Nothing is sent to it."}
        </p>
      </section>
    );
  const scale = 100 / def.width;
  return (
    <section
      className="mouse-console via-console"
      aria-label="VIA keyboard"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={keymap ? "" : undefined} />
            VIA {protocol ? `· protocol ${protocol}` : ""}
          </p>
          <h2>{def.name}</h2>
        </div>
        <button
          type="button"
          className="console-read"
          disabled={busy}
          onClick={() => void load(def)}
        >
          {busy ? "Working…" : "Read again"}
        </button>
      </header>
      <p className="console-note">
        Layout and settings menus come from this model&rsquo;s official VIA
        definition (usevia.app receives only the model id). Each change is sent
        once and read back.
      </p>

      <ConsoleModule
        index="01"
        title="Keymap"
        part={PART}
        value={keymap ? `Layer ${layer}` : undefined}
      >
        {layers > 0 && (
          <div className="eq-presets" role="group" aria-label="Layer">
            {Array.from({ length: layers }, (_, i) => (
              <button
                key={i}
                type="button"
                disabled={busy}
                aria-pressed={i === layer}
                onClick={() => changeLayer(i)}
              >
                Layer {i}
              </button>
            ))}
          </div>
        )}
        {keymap && (
          <div
            className="via-keymap"
            role="group"
            aria-label="Keymap"
            style={{ aspectRatio: `${def.width} / ${def.height}` }}
          >
            {def.keys.map((k, i) => {
              const kc = keymap[index(k.row, k.col)];
              return (
                <button
                  key={i}
                  type="button"
                  className="via-key"
                  aria-pressed={picked === i}
                  aria-label={`Row ${k.row}, column ${k.col}: ${viaKeyLabel(kc, protocol)}`}
                  disabled={busy}
                  style={{
                    left: `${k.x * scale}%`,
                    top: `${(k.y / def.height) * 100}%`,
                    width: `${k.w * scale}%`,
                    height: `${(k.h / def.height) * 100}%`,
                  }}
                  onClick={() => {
                    setPicked(i);
                    setCode(kc);
                  }}
                >
                  {viaKeyLabel(kc, protocol)}
                </button>
              );
            })}
          </div>
        )}
        {pickedKey && current !== null && (
          <>
            <label className="setting-field via-pick">
              New assignment for row {pickedKey.row}, column {pickedKey.col}
              <select
                value={code}
                disabled={busy}
                onChange={(e) => setCode(Number(e.target.value))}
              >
                {!viaKeycodes.some((k) => k.code === current) && (
                  <option value={current}>
                    {viaKeyLabel(current, protocol)} (current)
                  </option>
                )}
                {viaKeycodes.map((k) => (
                  <option key={k.code} value={k.code}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            <ApplyRow
              from={viaKeyLabel(current, protocol)}
              to={viaKeyLabel(code, protocol)}
              label="Apply key"
              changed={code !== current}
              busy={busy}
              onApply={() => void applyKey()}
            />
          </>
        )}
      </ConsoleModule>

      {def.menus.map((menu, m) => (
        <ConsoleModule
          key={menu.label + m}
          index={String(m + 2).padStart(2, "0")}
          title={menu.label}
          part={PART}
          value={undefined}
        >
          {menu.controls
            .filter((c) => c.key in values && showIf(c.showIf, values))
            .map((c) => (
              <div key={c.key} className="via-control">
                <ViaInput
                  control={c}
                  value={draft[c.key]}
                  disabled={busy}
                  onChange={(v) => setDraft((d) => ({ ...d, [c.key]: v }))}
                />
                <ApplyRow
                  from={describe(c, values[c.key])}
                  to={describe(c, draft[c.key])}
                  label={`Apply ${c.label.toLowerCase()}`}
                  changed={draft[c.key] !== values[c.key]}
                  busy={busy}
                  onApply={() => void applyControl(c)}
                />
              </div>
            ))}
          {!menu.controls.some((c) => c.key in values) && (
            <p className="module-caption">
              The keyboard did not answer for these settings.
            </p>
          )}
        </ConsoleModule>
      ))}

      <div
        className="console-status"
        data-state={error ? "error" : done ? "ok" : undefined}
      >
        {busy && <p role="status">Talking to the keyboard…</p>}
        {!busy && done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}

function describe(c: ViaControl, v: number | undefined) {
  if (v === undefined) return "—";
  if (c.type === "toggle") return v ? "On" : "Off";
  if (c.type === "dropdown")
    return (
      (c.options as [string, number][]).find(([, n]) => n === v)?.[0] ??
      String(v)
    );
  if (c.type === "color") return `hue ${(v >> 8) & 0xff} · sat ${v & 0xff}`;
  return String(v);
}

function ViaInput({
  control: c,
  value,
  disabled,
  onChange,
}: {
  control: ViaControl;
  value: number;
  disabled: boolean;
  onChange: (v: number) => void;
}) {
  if (c.type === "dropdown")
    return (
      <label className="setting-field">
        {c.label}
        <select
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
        >
          {(c.options as [string, number][]).map(([name, n]) => (
            <option key={n} value={n}>
              {name}
            </option>
          ))}
        </select>
      </label>
    );
  if (c.type === "toggle")
    return (
      <label className="via-toggle">
        <input
          type="checkbox"
          checked={!!value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked ? 1 : 0)}
        />
        {c.label}
      </label>
    );
  if (c.type === "color") {
    const hue = (value >> 8) & 0xff,
      sat = value & 0xff;
    return (
      <div className="via-color">
        <span className="via-swatch" style={{ background: hsl(value) }} />
        <label>
          {c.label} hue
          <input
            type="range"
            min={0}
            max={255}
            value={hue}
            disabled={disabled}
            onChange={(e) => onChange((Number(e.target.value) << 8) | sat)}
          />
        </label>
        <label>
          Saturation
          <input
            type="range"
            min={0}
            max={255}
            value={sat}
            disabled={disabled}
            onChange={(e) => onChange((hue << 8) | Number(e.target.value))}
          />
        </label>
      </div>
    );
  }
  const [min, max] = c.options as [number, number];
  return (
    <label className="via-range">
      {c.label} <b>{value}</b>
      <input
        type="range"
        className="dpi-slider"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
