import { useRef, useState } from "react";
import { pressModelKey } from "./KeyTester";

type Combo = {
  keys: string[];
  does: string;
  /** Hold for three seconds. */
  hold?: boolean;
  note?: string;
};
// Chip label → model key id, where the model has that key.
const node: Record<string, string> = {
  Fn: "FN",
  "-": "MINUS",
  "=": "EQUAL",
  "←": "ARROW_LEFT",
  "→": "ARROW_RIGHT",
  Del: "DELETE_TOP",
};
const nodeOf = (key: string) =>
  node[key] ??
  (/^[A-Z]$/.test(key) ? key : /^[1-3]$/.test(key) ? `N${key}` : null);

/**
 * Keychron K3 (Version 1 / 2) shortcuts, from Keychron's "K3 Key
 * Combinations" table (keychron.com/blogs/news/k3-key-combinations,
 * read 2026-11-29). They are handled by the keyboard itself; BROKE only
 * explains them and shows them on the model.
 */
const groups: { title: string; combos: Combo[] }[] = [
  {
    title: "Bluetooth",
    combos: [
      { keys: ["Fn", "1"], does: "Switch to device 1" },
      { keys: ["Fn", "2"], does: "Switch to device 2" },
      { keys: ["Fn", "3"], does: "Switch to device 3" },
      { keys: ["Fn", "1"], hold: true, does: "Pair device 1 (2 and 3 alike)" },
    ],
  },
  {
    title: "Backlight",
    combos: [
      { keys: ["Fn", "Light"], does: "Backlight on / off" },
      { keys: ["Fn", "="], does: "Effect faster" },
      { keys: ["Fn", "-"], does: "Effect slower" },
      { keys: ["Fn", "→"], does: "Next colour", note: "RGB version" },
      { keys: ["Fn", "←"], does: "Previous colour", note: "RGB version" },
      {
        keys: ["Fn", "L", "Light"],
        hold: true,
        does: "Lock / unlock the effect",
      },
    ],
  },
  {
    title: "Battery & sleep",
    combos: [
      {
        keys: ["Fn", "B"],
        does: "Show battery",
        note: "RGB: red 0–30 %, blue 30–70 %, green 70–100 % · beta",
      },
      {
        keys: ["Fn", "S", "O"],
        hold: true,
        does: "Auto sleep off / on",
        note: "Bluetooth mode",
      },
      {
        keys: ["Fn", "S", "L", "R"],
        hold: true,
        does: "Sleep after 10 min",
        note: "T = 20 min, Y = 30 min",
      },
    ],
  },
  {
    title: "Keys",
    combos: [
      { keys: ["Fn", "Del"], does: "Insert" },
      { keys: ["Fn", "I", "D"], hold: true, does: "Swap Delete and Insert" },
      {
        keys: ["Fn", "X", "L"],
        hold: true,
        does: "F1–F12 ↔ media keys",
        note: "Windows mode",
      },
      {
        keys: ["Fn", "K", "C"],
        hold: true,
        does: "F5 / F6 ↔ media",
        note: "Mac mode",
      },
      {
        keys: ["Fn", "Win"],
        hold: true,
        does: "Lock / unlock the Win key",
        note: "Windows mode",
      },
      { keys: ["Fn", "J", "Z"], hold: true, does: "Reset the keyboard" },
    ],
  },
];

/** One shortcut: hovering or focusing it plays the keys on the model. */
function ComboRow({ combo, index }: { combo: Combo; index: number }) {
  const timers = useRef<number[]>([]);
  const held = useRef<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const play = () => {
    stop();
    setPlaying(true);
    combo.keys.forEach((key, i) => {
      const id = nodeOf(key);
      if (!id) return;
      timers.current.push(
        window.setTimeout(() => {
          pressModelKey(id, true);
          held.current.push(id);
        }, i * 140),
      );
    });
  };
  const stop = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    held.current.forEach((id) => pressModelKey(id, false));
    held.current = [];
    setPlaying(false);
  };
  return (
    <li
      className="combo"
      tabIndex={0}
      data-playing={playing ? "" : undefined}
      style={{ ["--i" as string]: index }}
      onPointerEnter={play}
      onPointerLeave={stop}
      onFocus={play}
      onBlur={stop}
    >
      <span className="combo-keys">
        {combo.keys.map((key, i) => (
          <kbd key={i} style={{ ["--k" as string]: i }}>
            {key}
          </kbd>
        ))}
        {combo.hold && (
          <span className="combo-hold" aria-label="hold for 3 seconds">
            <i />3 s
          </span>
        )}
      </span>
      <span className="combo-does">
        {combo.does}
        {combo.note && <small>{combo.note}</small>}
      </span>
    </li>
  );
}

export function FnGuide() {
  return (
    <section className="fn-guide" aria-label="Keychron K3 shortcuts">
      <header className="tester-head">
        <div>
          <p className="console-kicker">Keychron K3 · Version 1 / 2</p>
          <h3>Fn shortcuts</h3>
        </div>
      </header>
      <p className="module-caption">
        The K3 is set up from its own keys, not from software. Point at a
        shortcut to see it on the model.
      </p>
      {groups.map((group) => (
        <div key={group.title} className="combo-group">
          <h4>{group.title}</h4>
          <ul>
            {group.combos.map((combo, i) => (
              <ComboRow key={i} combo={combo} index={i} />
            ))}
          </ul>
        </div>
      ))}
      <p className="module-caption">
        Source: Keychron&rsquo;s K3 key combination table. The Light key and Win
        key are not on this model, so they are not shown on it.
      </p>
    </section>
  );
}
