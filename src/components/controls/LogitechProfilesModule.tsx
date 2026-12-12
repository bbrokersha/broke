import { useEffect, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import type { LogiState } from "@/services/hardware/logitech";
import {
  CONSUMER,
  FUNCTIONS,
  KEYS,
  MODIFIERS,
  MOUSE_BUTTONS,
  buttonLabel,
  encodeButton,
  type ButtonAction,
  type LogiProfiles,
  type ProfileChange,
} from "@/services/hardware/logitechProfiles";

/** One select value per kind of action. */
const keyOf = (a: ButtonAction) => {
  switch (a.type) {
    case "none":
      return "none";
    case "mouse":
      return `mouse:${a.code}`;
    case "consumer":
      return `media:${a.code}`;
    case "function":
      return `fn:${a.id}`;
    case "key":
      return "key";
    default:
      return "other";
  }
};
const fromKey = (value: string, prev: ButtonAction): ButtonAction => {
  const [kind, n] = value.split(":");
  if (kind === "none") return { type: "none" };
  if (kind === "mouse") return { type: "mouse", code: Number(n) };
  if (kind === "media") return { type: "consumer", code: Number(n) };
  if (kind === "fn") return { type: "function", id: Number(n), data: 0 };
  if (kind === "key")
    return prev.type === "key"
      ? prev
      : { type: "key", modifiers: 0, key: 0x04 };
  return prev;
};
const same = (a: ButtonAction, b: ButtonAction) =>
  encodeButton(a).join() === encodeButton(b).join();
const ms = (hz: number) => (1000 % hz === 0 ? 1000 / hz : 0);

/**
 * Onboard profiles: DPI stages, report rate and button assignments stored in
 * the mouse. Read on request (it reads the whole profile memory); every edit
 * is written as one verified sector rewrite (see logitechProfiles.ts).
 */
export function LogitechProfilesModule({
  s,
  profiles,
  busy,
  index,
  load,
  apply,
}: {
  s: LogiState;
  profiles: LogiProfiles | null;
  busy: boolean;
  index: string;
  load: () => void;
  apply: (change: ProfileChange, label: string) => void;
}) {
  const [sector, setSector] = useState(0);
  const [dpis, setDpis] = useState<number[]>([]);
  const [def, setDef] = useState(0);
  const [rate, setRate] = useState(0);
  const [buttons, setButtons] = useState<ButtonAction[]>([]);
  const p = profiles?.profiles.find((x) => x.sector === sector);
  useEffect(() => {
    if (!profiles) return;
    const first =
      profiles.profiles.find((x) => x.sector === (profiles.active ?? -1)) ??
      profiles.profiles.find((x) => x.enabled) ??
      profiles.profiles[0];
    setSector((cur) =>
      profiles.profiles.some((x) => x.sector === cur)
        ? cur
        : (first?.sector ?? 0),
    );
  }, [profiles]);
  useEffect(() => {
    if (!p) return;
    setDpis(p.dpis);
    setDef(p.defaultIndex);
    setRate(p.rateMs);
    setButtons(p.buttons);
  }, [p]);
  const choices = s.dpi?.choices ?? [];
  const ratesMs = (s.rate?.choices ?? []).map(ms).filter((v) => v > 0);
  const editable = !!p && p.valid && p.writable && choices.length > 0;
  const changedButtons = p
    ? buttons
        .map((action, i) => ({ index: i, action }))
        .filter((b) => !same(b.action, p.buttons[b.index]))
    : [];
  const changed =
    !!p &&
    (dpis.some((v, i) => v !== p.dpis[i]) ||
      def !== p.defaultIndex ||
      rate !== p.rateMs ||
      changedButtons.length > 0);
  const activeName = profiles?.profiles.find(
    (x) => x.sector === profiles.active,
  )?.name;
  return (
    <ConsoleModule
      index={index}
      title="Onboard profiles"
      part="B02_GROUP_MainPCB"
      value={
        profiles
          ? profiles.mode === "host"
            ? "Host mode"
            : activeName || "—"
          : "—"
      }
    >
      {!profiles && (
        <>
          <p className="module-caption">
            Reads the profile memory of the mouse: DPI stages, report rate and
            button assignments. Nothing is written until you apply a change.
          </p>
          <button
            type="button"
            className="apply-button"
            disabled={busy}
            onClick={load}
          >
            Read profiles
          </button>
        </>
      )}
      {profiles && (
        <>
          <p className="module-caption">
            Each edit rewrites one profile in the mouse and BROKE reads it back
            byte for byte; if the mouse does not keep it, the earlier profile is
            put back.
            {profiles.mode === "host" &&
              " The mouse is in host mode, so these profiles do not take effect until onboard mode is on."}
          </p>
          <Segmented
            label="Profile"
            columns={Math.min(profiles.profiles.length, 4)}
            value={sector}
            disabled={busy}
            onChange={setSector}
            options={profiles.profiles.map((x, i) => ({
              value: x.sector,
              label: x.name || `Profile ${i + 1}`,
              name: `Profile ${i + 1}${x.name ? ` ${x.name}` : ""}`,
              live: x.sector === profiles.active,
              disabled: !x.enabled,
            }))}
          />
          {p && sector !== profiles.active && p.enabled && (
            <ApplyRow
              from={activeName || "current"}
              to={p.name || "this profile"}
              label="Make this profile active"
              changed
              busy={busy}
              onApply={() =>
                apply({ kind: "activeProfile", sector }, "Active profile")
              }
            />
          )}
          {p && !p.valid && (
            <p className="module-caption">
              The stored checksum of this profile does not match, so BROKE will
              not rewrite it.
            </p>
          )}
          {p && editable && (
            <>
              {dpis.map((v, i) => (
                <label className="via-range" key={i}>
                  DPI stage {i + 1} <b>{v}</b>
                  <input
                    type="range"
                    className="dpi-slider"
                    min={0}
                    max={choices.length - 1}
                    value={Math.max(0, choices.indexOf(v))}
                    disabled={busy}
                    aria-label={`DPI stage ${i + 1}`}
                    onChange={(e) =>
                      setDpis(
                        dpis.map((x, j) =>
                          j === i ? choices[Number(e.target.value)] : x,
                        ),
                      )
                    }
                  />
                </label>
              ))}
              <Segmented
                label="Default DPI stage"
                columns={5}
                value={def}
                disabled={busy}
                onChange={setDef}
                options={[0, 1, 2, 3, 4].map((i) => ({
                  value: i,
                  label: String(i + 1),
                  name: `Default stage ${i + 1}`,
                  live: i === p.defaultIndex,
                }))}
              />
              {ratesMs.length > 0 && (
                <Segmented
                  label="Profile report rate"
                  columns={Math.min(ratesMs.length, 4)}
                  value={rate}
                  disabled={busy}
                  onChange={setRate}
                  options={ratesMs.map((v) => ({
                    value: v,
                    label: `${Math.round(1000 / v)} Hz`,
                    name: `${Math.round(1000 / v)} Hz in profile`,
                    live: v === p.rateMs,
                  }))}
                />
              )}
              {buttons.map((a, i) => (
                <div className="via-range" key={i}>
                  <label>
                    Button {i + 1}{" "}
                    <select
                      value={keyOf(a)}
                      disabled={busy || a.type === "other"}
                      aria-label={`Button ${i + 1} action`}
                      onChange={(e) =>
                        setButtons(
                          buttons.map((x, j) =>
                            j === i ? fromKey(e.target.value, x) : x,
                          ),
                        )
                      }
                    >
                      {a.type === "other" && (
                        <option value="other">{buttonLabel(a)}</option>
                      )}
                      <option value="none">Disabled</option>
                      <optgroup label="Mouse">
                        {Object.entries(MOUSE_BUTTONS).map(([code, name]) => (
                          <option key={code} value={`mouse:${code}`}>
                            {name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Mouse functions">
                        {Object.entries(FUNCTIONS).map(([id, name]) => (
                          <option key={id} value={`fn:${id}`}>
                            {name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Media">
                        {Object.entries(CONSUMER).map(([code, name]) => (
                          <option key={code} value={`media:${code}`}>
                            {name}
                          </option>
                        ))}
                      </optgroup>
                      <option value="key">Keyboard shortcut…</option>
                    </select>
                  </label>
                  {a.type === "key" && (
                    <span>
                      {Object.entries(MODIFIERS).map(([bit, name]) => (
                        <label key={bit}>
                          <input
                            type="checkbox"
                            checked={!!(a.modifiers & Number(bit))}
                            disabled={busy}
                            aria-label={`Button ${i + 1} ${name}`}
                            onChange={(e) =>
                              setButtons(
                                buttons.map((x, j) =>
                                  j === i && x.type === "key"
                                    ? {
                                        ...x,
                                        modifiers: e.target.checked
                                          ? x.modifiers | Number(bit)
                                          : x.modifiers & ~Number(bit),
                                      }
                                    : x,
                                ),
                              )
                            }
                          />{" "}
                          {name}{" "}
                        </label>
                      ))}
                      <select
                        value={a.key}
                        disabled={busy}
                        aria-label={`Button ${i + 1} key`}
                        onChange={(e) =>
                          setButtons(
                            buttons.map((x, j) =>
                              j === i && x.type === "key"
                                ? { ...x, key: Number(e.target.value) }
                                : x,
                            ),
                          )
                        }
                      >
                        {Object.entries(KEYS).map(([code, name]) => (
                          <option key={code} value={code}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </span>
                  )}
                </div>
              ))}
              <ApplyRow
                from="stored profile"
                to="edited profile"
                label="Apply profile"
                changed={changed}
                busy={busy}
                onApply={() =>
                  apply(
                    {
                      kind: "profile",
                      sector,
                      patch: {
                        ...(dpis.some((v, i) => v !== p.dpis[i])
                          ? { dpis }
                          : {}),
                        ...(def !== p.defaultIndex
                          ? { defaultIndex: def }
                          : {}),
                        ...(rate !== p.rateMs ? { rateMs: rate } : {}),
                        ...(changedButtons.length
                          ? { buttons: changedButtons }
                          : {}),
                      },
                    },
                    "Profile",
                  )
                }
              />
            </>
          )}
          {p && !editable && p.valid && (
            <p className="module-caption">This profile is read-only here.</p>
          )}
        </>
      )}
    </ConsoleModule>
  );
}
