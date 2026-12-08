import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule } from "./console";
import { findGrantedHid } from "@/services/browser";
import { razerInterface, type RazerHid } from "@/services/hardware/razer";
import {
  RAZER_KEYBOARD_RATES,
  applyRazerKeyboard,
  razerKeyboardModel,
  readRazerKeyboard,
  type RazerKeyboardChange,
  type RazerKeyboardState,
} from "@/services/hardware/razerKeyboard";
import type { Device } from "@/types/device";

const KEYS = "B03_GRP_KEYCAPS";
const PCB = "B03_GRP_PCB";
const percent = (v: number) => Math.round((v / 255) * 100);

/** Razer keyboards (razerKeyboard.ts). */
export function RazerKeyboardConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<RazerKeyboardState | null>(null);
  const [bright, setBright] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: RazerKeyboardState) => {
    setS(x);
    setBright(x.brightness ?? 0);
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, razerInterface);
    if (!granted || !razerInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the keyboard again.",
      );
    return granted as unknown as RazerHid;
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
  const read = () =>
    void run(async () => adopt(await readRazerKeyboard(await raw())));
  const apply = (change: RazerKeyboardChange, label: string) =>
    void run(async () => {
      adopt(await applyRazerKeyboard(await raw(), change));
      setDone(`${label} applied and read back from the keyboard.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const model = s?.model ?? razerKeyboardModel(device);
  return (
    <section
      className="mouse-console"
      aria-label="Keyboard controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={s ? "" : undefined} />
            Razer · keyboard memory
          </p>
          <h2>{model?.name ?? device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Every change is read back from the keyboard. Commands and their
        per-model details come from OpenRazer; not yet checked by BROKE on a
        Razer keyboard. Effects, macros and per-key colour stay in Synapse.
      </p>

      {s && (
        <Choice
          index={1}
          title="Game mode"
          part={KEYS}
          current={Number(s.gameMode)}
          options={[0, 1]}
          show={(v) => (v ? "On" : "Off")}
          label="Apply game mode"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "gameMode", value: v === 1 }, "Game mode")
          }
        />
      )}
      {s && (
        <p className="console-note">
          Game mode turns off the Windows key in the keyboard itself.
          {s.model.game.store === 0 && " This model forgets it when unplugged."}
        </p>
      )}
      {s && s.brightness !== null && (
        <ConsoleModule
          index="02"
          title="Backlight brightness"
          part={KEYS}
          value={percent(s.brightness)}
          unit="%"
        >
          <label className="via-range">
            Brightness <b>{percent(bright)}%</b>
            <input
              type="range"
              className="dpi-slider"
              min={0}
              max={255}
              value={bright}
              disabled={busy}
              aria-label="Backlight brightness"
              onChange={(e) => setBright(Number(e.target.value))}
            />
          </label>
          <ApplyRow
            from={`${s.brightness}`}
            to={`${bright}`}
            label="Apply brightness"
            changed={bright !== s.brightness}
            busy={busy}
            onApply={() =>
              apply({ kind: "brightness", value: bright }, "Brightness")
            }
          />
        </ConsoleModule>
      )}
      {s && s.model.rateTid !== null && (
        <Choice
          index={3}
          title="Polling rate"
          part={PCB}
          current={s.hertz ?? 0}
          options={RAZER_KEYBOARD_RATES}
          show={(v) => (v ? `${v} Hz` : "Unknown")}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && s.model.rateTid !== null && (
        <p className="console-note">
          A rate above what this keyboard supports is refused by it; BROKE then
          says the change was not confirmed.
        </p>
      )}
      {s && s.keyswitch !== null && (
        <Choice
          index={4}
          title="Keyswitch optimisation"
          part={KEYS}
          current={s.keyswitch === "gaming" ? 1 : 0}
          options={[1, 0]}
          show={(v) => (v ? "Gaming" : "Typing")}
          label="Apply keyswitch optimisation"
          busy={busy}
          onApply={(v) =>
            apply(
              { kind: "keyswitch", value: v ? "gaming" : "typing" },
              "Keyswitch optimisation",
            )
          }
        />
      )}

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
