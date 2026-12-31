import { useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import {
  MAX_STAGES,
  type RazerEffect,
  type RazerRgb,
  type RazerStages,
} from "@/services/hardware/razer";

const PART = "B02_GROUP_MainPCB";
const rgbOf = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RazerRgb;

function Colour({
  label,
  value,
  busy,
  onChange,
}: {
  label: string;
  value: string;
  busy: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <label className="via-range">
      {label}
      <input
        type="color"
        value={value}
        disabled={busy}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function SendRow({
  label,
  busy,
  onSend,
}: {
  label: string;
  busy: boolean;
  onSend: () => void;
}) {
  return (
    <div className="apply-row">
      <span className="apply-diff">Not confirmed by the device</span>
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
}

/**
 * The mouse's own DPI stages. The table is written as a whole and read back.
 * Keep `key` tied to the values read, so a new reading resets the draft.
 */
export function RazerStagesModule({
  index,
  stages,
  max,
  busy,
  onApply,
}: {
  index: string;
  stages: RazerStages;
  max: number;
  busy: boolean;
  onApply: (next: RazerStages) => void;
}) {
  const [active, setActive] = useState(stages.active);
  const [draft, setDraft] = useState(
    stages.list.map((d) => ({ x: String(d.x), y: String(d.y) })),
  );
  const resize = (count: number) => {
    setDraft((d) =>
      Array.from({ length: count }, (_, i) => d[i] ?? d[d.length - 1]),
    );
    setActive((a) => Math.min(a, count));
  };
  const list = draft.map((d) => ({ x: Number(d.x), y: Number(d.y) }));
  const ok = (v: number) => Number.isInteger(v) && v >= 100 && v <= max;
  const valid =
    active >= 1 &&
    active <= list.length &&
    list.every((d) => ok(d.x) && ok(d.y));
  const changed =
    active !== stages.active ||
    list.length !== stages.list.length ||
    list.some((d, i) => d.x !== stages.list[i].x || d.y !== stages.list[i].y);
  const text = (l: RazerStages["list"], a: number) =>
    `stage ${a} of ${l.length}`;
  return (
    <ConsoleModule
      index={index}
      title="DPI stages"
      part="B02_GROUP_Sensor"
      value={`${stages.active} / ${stages.list.length}`}
    >
      <p className="module-caption">
        The DPI button on the mouse steps through these.
      </p>
      <Segmented
        label="Number of stages"
        value={draft.length}
        disabled={busy}
        onChange={resize}
        options={Array.from({ length: MAX_STAGES }, (_, i) => ({
          value: i + 1,
          label: String(i + 1),
          name: i ? `${i + 1} stages` : "1 stage",
          live: i + 1 === stages.list.length,
        }))}
      />
      {draft.map((d, i) => (
        <div className="dpi-fields" key={i}>
          {(["x", "y"] as const).map((axis) => (
            <label key={axis}>
              Stage {i + 1} {axis.toUpperCase()}
              <input
                type="number"
                min={100}
                max={max}
                step={50}
                value={d[axis]}
                disabled={busy}
                onChange={(e) =>
                  setDraft((all) =>
                    all.map((o, j) =>
                      j === i ? { ...o, [axis]: e.target.value } : o,
                    ),
                  )
                }
              />
            </label>
          ))}
        </div>
      ))}
      <p className="module-caption">Active stage</p>
      <Segmented
        label="Active stage"
        value={active}
        disabled={busy}
        onChange={setActive}
        options={draft.map((d, i) => ({
          value: i + 1,
          label: d.x,
          name: `Use stage ${i + 1}`,
          note: `Stage ${i + 1}`,
          live: i + 1 === stages.active,
        }))}
      />
      <ApplyRow
        from={text(stages.list, stages.active)}
        to={text(list, active)}
        label="Apply DPI stages"
        changed={valid && changed}
        busy={busy}
        onApply={() => onApply({ active, list })}
      />
    </ConsoleModule>
  );
}

/** Logo effects of the known models; sent only, the mouse does not report them. */
export function RazerLogoModule({
  index,
  led,
  busy,
  onSend,
}: {
  index: string;
  led: number;
  busy: boolean;
  onSend: (effects: RazerEffect[]) => void;
}) {
  const [effect, setEffect] = useState(1);
  const [colours, setColours] = useState(1);
  const [speed, setSpeed] = useState(2);
  const [first, setFirst] = useState("#00ff66");
  const [second, setSecond] = useState("#0066ff");
  const build = (): RazerEffect => {
    const rgb = rgbOf(first);
    if (effect === 0) return { kind: "off", led };
    if (effect === 1) return { kind: "static", led, rgb };
    if (effect === 2) return { kind: "spectrum", led };
    if (effect === 3) return { kind: "reactive", led, speed, rgb };
    return {
      kind: "breathing",
      led,
      colors: [rgb, rgbOf(second)].slice(0, colours),
    };
  };
  const usesFirst =
    effect === 1 || effect === 3 || (effect === 4 && colours > 0);
  return (
    <ConsoleModule index={index} title="Logo effect" part={PART} value="—">
      <p className="module-caption">
        The mouse does not report its effect, so this cannot be confirmed.
      </p>
      <Segmented
        label="Logo effect"
        columns={3}
        value={effect}
        disabled={busy}
        onChange={setEffect}
        options={[
          { value: 0, label: "Off", name: "Logo off" },
          { value: 1, label: "Static", name: "Static colour" },
          { value: 2, label: "Spectrum", name: "Spectrum cycling" },
          { value: 3, label: "Reactive", name: "Reactive to clicks" },
          { value: 4, label: "Breathing", name: "Breathing" },
        ]}
      />
      {effect === 3 && (
        <label className="via-range">
          Speed setting <b>{speed}</b>
          <input
            type="range"
            className="dpi-slider"
            min={1}
            max={4}
            value={speed}
            disabled={busy}
            aria-label="Reactive speed"
            onChange={(e) => setSpeed(Number(e.target.value))}
          />
        </label>
      )}
      {effect === 4 && (
        <Segmented
          label="Breathing colours"
          value={colours}
          disabled={busy}
          onChange={setColours}
          options={[
            { value: 0, label: "Random", name: "Random colours" },
            { value: 1, label: "One", name: "One colour" },
            { value: 2, label: "Two", name: "Two colours" },
          ]}
        />
      )}
      {usesFirst && (
        <Colour
          label="Logo colour"
          value={first}
          busy={busy}
          onChange={setFirst}
        />
      )}
      {effect === 4 && colours === 2 && (
        <Colour
          label="Second colour"
          value={second}
          busy={busy}
          onChange={setSecond}
        />
      )}
      <SendRow
        label="Send logo effect"
        busy={busy}
        onSend={() => onSend([build()])}
      />
    </ConsoleModule>
  );
}

/** The charging dock's light, set through the wireless receiver. */
export function RazerDockModule({
  index,
  busy,
  onSend,
}: {
  index: string;
  busy: boolean;
  onSend: (effects: RazerEffect[]) => void;
}) {
  const [mode, setMode] = useState(0);
  const [colour, setColour] = useState("#00ff66");
  return (
    <ConsoleModule
      index={index}
      title="Charging light"
      part="B02_GROUP_Battery"
      value="—"
    >
      <p className="module-caption">
        While charging: follow the mouse&rsquo;s own effect or show one colour.
        It is not reported back.
      </p>
      <Segmented
        label="Charging light"
        value={mode}
        disabled={busy}
        onChange={setMode}
        options={[
          { value: 0, label: "Mouse effect", name: "Follow the mouse effect" },
          { value: 1, label: "One colour", name: "Show one colour" },
        ]}
      />
      {mode === 1 && (
        <Colour
          label="Charging colour"
          value={colour}
          busy={busy}
          onChange={setColour}
        />
      )}
      <SendRow
        label="Send charging light"
        busy={busy}
        onSend={() =>
          onSend([{ kind: "dock", rgb: mode === 1 ? rgbOf(colour) : null }])
        }
      />
    </ConsoleModule>
  );
}
