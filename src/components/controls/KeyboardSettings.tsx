import { useEffect, useRef, useState } from "react";
import type { Device } from "@/types/device";
import { findGrantedHid, getHid } from "@/services/browser";
import { ConsoleModule, focusPart } from "./console";
import {
  KeychronSession,
  k3Variant,
  keyChoices,
  keyLabel,
  type ConfigHid,
} from "@/services/hardware/keychron";
const layers = ["Mac · Base", "Mac · Fn", "Windows · Base", "Windows · Fn"];
export function KeyboardSettings({ device }: { device: Device }) {
  const supported =
    device.vendorId !== null &&
    device.productId !== null &&
    k3Variant({ vendorId: device.vendorId, productId: device.productId });
  const session = useRef<KeychronSession | null>(null);
  const generation = useRef(0);
  const keyButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const selectKey = (next: number, focus = false) => {
    setIndex(next);
    setDraft(values[next]);
    setStatus("");
    if (focus) keyButtons.current[next]?.focus({ preventScroll: true });
    if (focus)
      keyButtons.current[next]?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
  };
  const [reload, setReload] = useState(0);
  const [values, setValues] = useState<number[]>([]);
  const [layer, setLayer] = useState(0);
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState(4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!supported) return;
    const token = ++generation.current;
    let current: KeychronSession | null = null;
    let raw: ConfigHid | undefined;
    setBusy(true);
    setValues([]);
    setLayer(0);
    setIndex(0);
    setError("");
    setStatus("Reading keyboard settings…");
    const disconnect = (e: Event) => {
      if ((e as Event & { device: unknown }).device === raw) {
        current?.dispose();
        generation.current++;
        setValues([]);
        setBusy(false);
        setError("Keyboard disconnected. Reconnect it and reload settings.");
        setStatus("");
      }
    };
    getHid()?.addEventListener("disconnect", disconnect);
    void (async () => {
      try {
        // VIA travels over the raw HID interface (0xFF60/0x61), not the
        // typing interface the keyboard is listed by.
        const granted = await findGrantedHid(device.id, (d) =>
          d.collections.some((c) => c.usagePage === 0xff60 && c.usage === 0x61),
        );
        if (token !== generation.current) return;
        if (!granted)
          throw new Error(
            "Device permission is no longer available. Choose the keyboard again.",
          );
        raw = granted as ConfigHid;
        current = new KeychronSession(raw);
        session.current = current;
        await current.connect();
        const keys = await current.readLayer(0);
        if (token !== generation.current) return;
        setValues(keys);
        setDraft(keys[0]);
        setStatus("Settings read from keyboard. Choose a key to edit.");
      } catch (e) {
        if (token === generation.current) {
          setError(
            e instanceof Error
              ? e.message
              : "Could not read keyboard settings.",
          );
          setStatus("");
        }
      } finally {
        if (token === generation.current) setBusy(false);
      }
    })();
    return () => {
      generation.current++;
      current?.dispose();
      session.current = null;
      getHid()?.removeEventListener("disconnect", disconnect);
    };
  }, [device.id, reload, Boolean(supported)]);
  const changeLayer = async (next: number) => {
    if (!session.current) return;
    const token = generation.current;
    setBusy(true);
    setError("");
    setStatus("");
    setValues([]);
    setLayer(next);
    setIndex(0);
    try {
      const keys = await session.current.readLayer(next);
      if (token === generation.current) {
        setValues(keys);
        setDraft(keys[0]);
      }
    } catch (e) {
      if (token === generation.current)
        setError(e instanceof Error ? e.message : "Could not read this layer.");
    } finally {
      if (token === generation.current) setBusy(false);
    }
  };
  const apply = async () => {
    const current = session.current;
    if (!current) return;
    const key = current.keys[index];
    const token = generation.current;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const actual = await current.setKey(
        layer,
        key.row,
        key.col,
        values[index],
        draft,
      );
      if (token === generation.current) {
        setValues((previous) =>
          previous.map((v, i) => (i === index ? actual : v)),
        );
        setStatus("Saved to keyboard and verified by reading it back.");
      }
    } catch (e) {
      if (token === generation.current) {
        setError(
          e instanceof Error
            ? e.message
            : "Could not verify the change. Reload settings.",
        );
        setValues([]);
      }
    } finally {
      if (token === generation.current) setBusy(false);
    }
  };
  if (!supported) {
    const hex = (n: number | null) =>
      n === null ? "----" : n.toString(16).padStart(4, "0").toUpperCase();
    const k3 = /keychron k3/i.test(device.name);
    return (
      <section
        className="mouse-console keyboard-console"
        aria-label="Keyboard settings"
      >
        <header className="console-head">
          <div>
            <p className="console-kicker">
              <span className="console-led" data-on="" />
              {k3 ? "Keychron K3" : device.name} · USB {hex(device.vendorId)}:
              {hex(device.productId)}
            </p>
            <h2>Device settings unavailable</h2>
          </div>
        </header>
        <p className="console-note">
          The keyboard is connected and recognised. Its firmware has no
          configuration interface a browser can talk to, so BROKE sends it
          nothing.
        </p>
        <ConsoleModule
          index="01"
          title="Why"
          part="B03_GRP_PCB"
          value={k3 ? "No VIA" : "Unknown protocol"}
        >
          <ul className="console-list">
            <li>
              Browsers block the standard keyboard interface, so keystrokes stay
              private.
            </li>
            <li>
              {k3
                ? "The original K3 / K3 V2 firmware exposes no VIA or raw-HID channel. Remapping lives on the K3 Pro (QMK/VIA)."
                : "This connection does not match a supported Keychron K3 Pro configuration interface."}
            </li>
          </ul>
        </ConsoleModule>
        <ConsoleModule
          index="02"
          title="What works"
          part="B03_GRP_KEYCAPS"
          value="System"
        >
          <ul className="console-list">
            <li>
              macOS: System Settings → Keyboard → Keyboard Shortcuts → Modifier
              Keys remaps Caps Lock, Control, Option and Command per keyboard.
            </li>
            <li>
              Keychron documents system-level remapping for this series rather
              than VIA configuration.{" "}
              <a
                href="https://www.keychron.com/pages/differences-of-low-profile-keyboards"
                target="_blank"
                rel="noopener noreferrer"
              >
                Keychron compatibility explanation ↗
              </a>
            </li>
            <li>
              K3 Pro owners: connect by USB in Cable mode and choose its
              configuration interface.{" "}
              <a
                href="https://www.keychron.com/products/keychron-k3-pro-qmk-via-wireless-custom-mechanical-keyboard"
                target="_blank"
                rel="noreferrer"
              >
                Check the K3 Pro model guide ↗
              </a>
            </li>
          </ul>
        </ConsoleModule>
      </section>
    );
  }
  const current = values[index];
  const advanced =
    current !== undefined && !keyChoices.some((k) => k.code === current);
  return (
    <section
      className="mouse-console keyboard-console keyboard-settings"
      aria-label="Keyboard settings"
      aria-busy={busy}
      onPointerEnter={() => focusPart("B03_GRP_KEYCAPS")}
      onPointerLeave={() => focusPart(null)}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span
              className="console-led"
              data-on={values.length ? "" : undefined}
            />
            Keychron · {supported.name}
          </p>
          <h2>Key assignments</h2>
        </div>
        <button
          className="console-read"
          disabled={busy}
          onClick={() => setReload((v) => v + 1)}
        >
          Reload settings
        </button>
      </header>
      <p className="console-note">
        Changes are written to the keyboard. Select a layer and key, then apply
        its new assignment.
      </p>
      <label className="setting-field">
        Layer
        <select
          aria-label="Layer"
          value={layer}
          disabled={busy || !values.length}
          onChange={(e) => void changeLayer(Number(e.target.value))}
        >
          {layers.map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {!!values.length && (
        <>
          <p className="control-note">
            Choose a key below. Use arrow keys to move; scroll sideways to see
            the full keyboard.
          </p>
          <div className="keymap-scroll">
            <div className="keymap" role="group" aria-label="Keyboard keymap">
              {session.current?.keys.map((key, i) => (
                <button
                  type="button"
                  key={`${key.row}:${key.col}`}
                  style={{
                    left: `${(key.x / 16) * 100}%`,
                    top: `${(key.y / 6) * 100}%`,
                    width: `${(key.w / 16) * 100}%`,
                    height: `${100 / 6}%`,
                  }}
                  ref={(element) => {
                    keyButtons.current[i] = element;
                  }}
                  tabIndex={index === i ? 0 : -1}
                  disabled={busy}
                  aria-pressed={index === i}
                  aria-label={`Row ${key.row + 1}, key ${key.col + 1}: ${keyLabel(values[i])}`}
                  onClick={() => selectKey(i)}
                  onKeyDown={(event) => {
                    const keys = session.current?.keys;
                    if (!keys || busy) return;
                    let next = i;
                    if (event.key === "Home") next = 0;
                    else if (event.key === "End") next = keys.length - 1;
                    else if (event.key === "ArrowLeft")
                      next = Math.max(0, i - 1);
                    else if (event.key === "ArrowRight")
                      next = Math.min(keys.length - 1, i + 1);
                    else if (
                      event.key === "ArrowUp" ||
                      event.key === "ArrowDown"
                    ) {
                      const direction = event.key === "ArrowUp" ? -1 : 1;
                      const candidates = keys
                        .map((k, n) => ({ k, n }))
                        .filter(({ k }) => (k.y - key.y) * direction > 0);
                      candidates.sort(
                        (a, b) =>
                          Math.abs(a.k.y - key.y) - Math.abs(b.k.y - key.y) ||
                          Math.abs(a.k.x + a.k.w / 2 - key.x - key.w / 2) -
                            Math.abs(b.k.x + b.k.w / 2 - key.x - key.w / 2),
                      );
                      next = candidates[0]?.n ?? i;
                    } else return;
                    event.preventDefault();
                    event.stopPropagation();
                    selectKey(next, true);
                  }}
                >
                  {keyLabel(values[i])}
                </button>
              ))}
            </div>
          </div>
          <p className="control-note">
            Current assignment: <strong>{keyLabel(current)}</strong>
          </p>
          {advanced ? (
            <p className="control-note">
              This is an advanced firmware key. It is preserved in this version
              to keep layer switching and special functions intact.
            </p>
          ) : (
            <label className="setting-field">
              New assignment
              <select
                aria-label="New assignment"
                disabled={busy}
                value={draft}
                onChange={(e) => setDraft(Number(e.target.value))}
              >
                {keyChoices.map((k) => (
                  <option key={k.code} value={k.code}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="connect-button"
            disabled={busy || advanced || draft === current}
            onClick={() => void apply()}
          >
            {busy ? "Working…" : "Apply to keyboard"}
          </button>
        </>
      )}
      {status && (
        <p className="control-note" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="selection-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
