import { useEffect, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented, SendRow } from "./console";
import type { LogiChange, LogiState } from "@/services/hardware/logitech";
import {
  BLOCKABLE,
  FIELD_RANGE,
  directionNames,
  effectDefaults,
  effectFields,
  periodRange,
  storableEffect,
  type FieldKey,
  type LedZone,
  type SaveLedEffect,
} from "@/services/hardware/logitechLighting";

const PART = "B03_GRP_KEYCAPS";
const MOUSE_PART = "B02_GROUP_MainPCB";
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
const LOCATION: Record<number, string> = {
  0: "Zone",
  1: "Keys",
  2: "Logo",
  3: "Left side",
  4: "Right side",
  5: "All LEDs",
  6: "Keys 1",
  7: "Keys 2",
  8: "Keys 3",
  9: "Keys 4",
  10: "Keys 5",
  11: "Keys 6",
};
const FIELD_LABEL: Record<FieldKey, string> = {
  color: "Colour",
  period: "Period",
  speed: "Speed",
  intensity: "Intensity",
  saturation: "Saturation",
  direction: "Direction",
};
type Values = Partial<Record<FieldKey, number>>;

function Zone({
  zone,
  only,
  mouse,
  busy,
  apply,
  save,
}: {
  zone: LedZone;
  /** The device has no other zone. */
  only: boolean;
  mouse: boolean;
  busy: boolean;
  apply: (c: LogiChange, label: string) => void;
  save?: SaveLedEffect;
}) {
  const place = LOCATION[zone.location] ?? `Zone ${zone.index + 1}`;
  // A single zone lights the whole mouse, whatever part the mouse names.
  const title = !mouse ? place : only ? "Mouse" : place.replace("Keys", "Main");
  // Only effects whose parameters are known can be written.
  const known = zone.effects.filter(
    (e) => e.id === 0 || effectFields(e.id).length,
  );
  /** Null on a device that does not report its effect. */
  const cur = zone.current;
  const [id, setId] = useState(
    () => cur?.id ?? known.find((e) => e.id)?.id ?? 0,
  );
  const [values, setValues] = useState<Values>(
    () => cur?.values ?? effectDefaults(id),
  );
  useEffect(() => {
    if (!zone.current) return; // keep the draft: nothing was read
    setId(zone.current.id);
    setValues(zone.current.values);
  }, [zone]);
  const pick = (next: number) => {
    setId(next);
    setValues(cur && next === cur.id ? cur.values : effectDefaults(next));
  };
  const fields = effectFields(id);
  const changed =
    !!cur && (id !== cur.id || fields.some((f) => values[f] !== cur.values[f]));
  const name = (e: number) => zone.effects.find((x) => x.id === e)?.name ?? "—";
  const chosen = () => {
    const sent: Values = {};
    for (const f of fields) sent[f] = values[f];
    return sent;
  };
  const send = () =>
    apply(
      { kind: "ledEffect", zone: zone.index, id, values: chosen() },
      `${title} lighting`,
    );
  if (!known.length) return null;
  return (
    <>
      <Segmented
        label={`${title} effect`}
        columns={known.length > 4 && mouse ? 3 : Math.min(known.length, 4)}
        value={id}
        disabled={busy}
        onChange={pick}
        options={known.map((e) => ({
          value: e.id,
          label: e.name,
          name: `${title} ${e.name}`,
          live: e.id === cur?.id,
        }))}
      />
      {fields.map((f) => {
        if (f === "color")
          return (
            <label className="via-range" key={f}>
              Colour
              <input
                type="color"
                value={hex(values.color ?? 0xffffff)}
                disabled={busy}
                aria-label={`${title} colour`}
                onChange={(e) =>
                  setValues({
                    ...values,
                    color: parseInt(e.target.value.slice(1), 16),
                  })
                }
              />
            </label>
          );
        if (f === "direction")
          return (
            <Segmented
              key={f}
              label={`${title} direction`}
              columns={Math.min(Object.keys(directionNames(id)).length, 3)}
              value={values.direction ?? 1}
              disabled={busy}
              onChange={(v) => setValues({ ...values, direction: v })}
              options={Object.entries(directionNames(id)).map(([v, label]) => ({
                value: Number(v),
                label,
                name: `${title} ${label}`,
                live: id === cur?.id && Number(v) === cur.values.direction,
              }))}
            />
          );
        const [lo, hi] = f === "period" ? periodRange(id) : FIELD_RANGE[f];
        return (
          <label className="via-range" key={f}>
            {FIELD_LABEL[f]} <b>{values[f] ?? lo}</b>
            <input
              type="range"
              className="dpi-slider"
              min={lo}
              max={hi}
              step={f === "period" && hi > 1000 ? 100 : 1}
              value={values[f] ?? lo}
              disabled={busy}
              aria-label={`${title} ${FIELD_LABEL[f].toLowerCase()}`}
              onChange={(e) =>
                setValues({ ...values, [f]: Number(e.target.value) })
              }
            />
          </label>
        );
      })}
      {cur ? (
        <ApplyRow
          from={name(cur.id)}
          to={name(id)}
          label={`Apply ${title.toLowerCase()} lighting`}
          changed={changed}
          busy={busy}
          onApply={send}
        />
      ) : (
        <SendRow
          label={`Send ${title.toLowerCase()} lighting`}
          busy={busy}
          onSend={send}
        />
      )}
      {save && !storableEffect(id) && (
        <p className="module-caption">
          {name(id)} cannot be saved to the mouse: how a profile stores it is
          not documented.
        </p>
      )}
      {save && storableEffect(id) && (
        <>
          <p className="module-caption">
            To keep this effect after the mouse is plugged in again, save it to
            the profile in its memory. BROKE reads the profile back.
          </p>
          <div className="apply-row">
            <span className="apply-diff">{name(id)}</span>
            <button
              type="button"
              className="apply-button"
              disabled={busy}
              onClick={() => save(zone.index, id, chosen())}
            >
              Save to mouse memory
            </button>
          </div>
        </>
      )}
    </>
  );
}

/** One colour for each LED of a G102 / G203 Lightsync. */
function LedColors({
  busy,
  index,
  apply,
}: {
  busy: boolean;
  index: string;
  apply: (c: LogiChange, label: string) => void;
}) {
  const [colors, setColors] = useState([0xff0000, 0x00ff00, 0x0000ff]);
  return (
    <ConsoleModule
      index={index}
      title="LED colours"
      part={MOUSE_PART}
      value="—"
    >
      <p className="module-caption">
        A still colour for each of the three LEDs. If the mouse keeps playing an
        effect, send Static first.
      </p>
      {["Left", "Centre", "Right"].map((side, i) => (
        <label className="via-range" key={side}>
          {side}
          <input
            type="color"
            value={hex(colors[i])}
            disabled={busy}
            aria-label={`${side} LED colour`}
            onChange={(e) =>
              setColors(
                colors.map((c, j) =>
                  j === i ? parseInt(e.target.value.slice(1), 16) : c,
                ),
              )
            }
          />
        </label>
      ))}
      <SendRow
        label="Send LED colours"
        busy={busy}
        onSend={() => apply({ kind: "ledColors", colors }, "LED colours")}
      />
    </ConsoleModule>
  );
}

/** How many modules `LogitechKeyboardModules` shows for this device. */
export const moduleCount = (s: LogiState) =>
  [s.lighting, s.lighting?.leds, s.brightness, s.keyBlock].filter(Boolean)
    .length;

/** Lighting, brightness and key blocking: what HID++ 2.0 devices report. */
export function LogitechKeyboardModules({
  s,
  busy,
  apply,
  save,
  first,
}: {
  s: LogiState;
  busy: boolean;
  apply: (c: LogiChange, label: string) => void;
  /** Present when the mouse can store an effect in its profile. */
  save?: SaveLedEffect;
  /** Number of the first module; `moduleCount` says how many follow. */
  first: number;
}) {
  const [host, setHost] = useState(0);
  const [level, setLevel] = useState(0);
  const [mask, setMask] = useState(0);
  useEffect(() => {
    if (s.lighting) setHost(+s.lighting.host);
    if (s.brightness) setLevel(s.brightness.value);
    if (s.keyBlock) setMask(s.keyBlock.mask);
  }, [s]);
  const mouse = !!s.dpi;
  const own = mouse ? "Mouse" : "Keyboard";
  let n = first;
  const idx = () => String(n++).padStart(2, "0");
  return (
    <>
      {s.lighting && (
        <ConsoleModule
          index={idx()}
          title="Lighting"
          part={mouse ? MOUSE_PART : PART}
          value={s.lighting.host ? "BROKE controls" : `${own} controls`}
        >
          <Segmented
            label="Lighting control"
            columns={2}
            value={host}
            disabled={busy}
            onChange={setHost}
            options={[
              {
                value: 0,
                label: own,
                name: `Lighting handled by the ${own.toLowerCase()}`,
                live: !s.lighting.host,
              },
              {
                value: 1,
                label: "BROKE",
                name: "Lighting set from BROKE",
                live: s.lighting.host,
              },
            ]}
          />
          <ApplyRow
            from={s.lighting.host ? "BROKE" : own}
            to={host ? "BROKE" : own}
            label="Apply lighting control"
            changed={!!host !== s.lighting.host}
            busy={busy}
            onApply={() =>
              apply({ kind: "ledHost", on: !!host }, "Lighting control")
            }
          />
          {!s.lighting.readable && (
            <p className="module-caption">
              {s.lighting.sendOnly
                ? "The mouse does not report its current effect. BROKE sends the one you choose and cannot confirm it."
                : `This ${own.toLowerCase()} does not report its current lighting, so BROKE cannot confirm an effect change and does not send one.`}
            </p>
          )}
          {(s.lighting.readable || s.lighting.sendOnly) &&
            s.lighting.zones.map((z) => (
              <Zone
                key={z.index}
                zone={z}
                only={s.lighting!.zones.length === 1}
                mouse={mouse}
                busy={busy}
                apply={apply}
                save={save}
              />
            ))}
        </ConsoleModule>
      )}
      {!!s.lighting?.leds && (
        <LedColors index={idx()} busy={busy} apply={apply} />
      )}
      {s.brightness && (
        <ConsoleModule
          index={idx()}
          title="Brightness"
          part={PART}
          value={s.brightness.value}
        >
          <label className="via-range">
            Level <b>{level}</b>
            <input
              type="range"
              className="dpi-slider"
              min={s.brightness.onOff ? 0 : s.brightness.min}
              max={s.brightness.max}
              value={level}
              disabled={busy}
              aria-label="Brightness"
              onChange={(e) => setLevel(Number(e.target.value))}
            />
          </label>
          <ApplyRow
            from={s.brightness.value}
            to={level}
            label="Apply brightness"
            changed={level !== s.brightness.value}
            busy={busy}
            onApply={() =>
              apply({ kind: "brightness", value: level }, "Brightness")
            }
          />
        </ConsoleModule>
      )}
      {s.keyBlock && (
        <ConsoleModule
          index={idx()}
          title="Block keys"
          part={PART}
          value={
            s.keyBlock.mask
              ? s.keyBlock.options
                  .filter((b) => s.keyBlock!.mask & b)
                  .map((b) => BLOCKABLE[b] ?? `0x${b.toString(16)}`)
                  .join(", ")
              : "None"
          }
        >
          <div className="hero84-pick">
            {s.keyBlock.options.map((bit) => (
              <label key={bit} className="via-range">
                <input
                  type="checkbox"
                  checked={!!(mask & bit)}
                  disabled={busy}
                  aria-label={`Block ${BLOCKABLE[bit] ?? bit}`}
                  onChange={(e) =>
                    setMask(e.target.checked ? mask | bit : mask & ~bit)
                  }
                />{" "}
                {BLOCKABLE[bit] ?? `Key 0x${bit.toString(16)}`}
              </label>
            ))}
          </div>
          <ApplyRow
            from={s.keyBlock.mask || "none"}
            to={mask || "none"}
            label="Apply key blocking"
            changed={mask !== s.keyBlock.mask}
            busy={busy}
            onApply={() => apply({ kind: "keyBlock", mask }, "Key blocking")}
          />
        </ConsoleModule>
      )}
    </>
  );
}
