import type { CSSProperties } from "react";
export type DeviceKind = "headphones" | "mouse" | "keyboard";
// Original CSS objects, not photographs of a supported physical model.
export function DeviceSculpture({ kind }: { kind: DeviceKind }) {
  if (kind === "headphones")
    return (
      <div className="sculpture headphones" aria-hidden="true">
        <div className="headband-shadow" />
        <div className="suspension-strap" />
        <div className="headband" />
        <div className="headband-inner" />
        <div className="ear-assembly ear-left">
          <div className="ear-yoke" />
          <div className="ear-cushion" />
          <div className="ear-shell">
            <span className="ear-groove" />
            <span className="cup-engraving">B / 01</span>
            <span className="ear-dot" />
          </div>
        </div>
        <div className="ear-assembly ear-right">
          <div className="ear-yoke" />
          <div className="ear-cushion" />
          <div className="ear-shell">
            <span className="ear-groove" />
            <span className="cup-engraving">B / 01</span>
          </div>
        </div>
      </div>
    );
  if (kind === "mouse")
    return (
      <div className="sculpture mouse-object" aria-hidden="true">
        <div className="mouse-body">
          <div className="mouse-left" />
          <div className="mouse-right" />
          <div className="mouse-seam" />
          <div className="mouse-thumb-rest" />
          <span className="mouse-engraving">B—02</span>
          <div className="mouse-wheel" />
          <div className="mouse-mark">
            <span />
            <span />
            <span />
          </div>
          <div className="mouse-side-button" />
        </div>
        <div className="mouse-underlight" />
      </div>
    );
  const keys = [
    "esc",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "0",
    "⌫",
    "tab",
    "Q",
    "W",
    "E",
    "R",
    "T",
    "Y",
    "U",
    "I",
    "O",
    "P",
    "del",
    "⇧",
    "A",
    "S",
    "D",
    "F",
    "G",
    "H",
    "J",
    "K",
    "L",
    ";",
    "↵",
    "ctrl",
    "Z",
    "X",
    "C",
    "V",
    "B",
    "N",
    "M",
    ",",
    ".",
    "↑",
    "fn",
  ];
  return (
    <div className="sculpture keyboard-object" aria-hidden="true">
      <div className="keyboard-chassis">
        <div className="key-field">
          {keys.map((key, index) => (
            <span
              className={`keycap ${index === 0 ? "key-accent" : ""}`}
              key={index}
              style={
                { "--key-delay": `${(index % 12) * 13}ms` } as CSSProperties
              }
            >
              {key}
            </span>
          ))}
          <div className="key-bottom">
            <span className="keycap">fn</span>
            <span className="keycap">⌘</span>
            <span className="keycap spacebar" />
            <span className="keycap">⌥</span>
            <span className="keycap">←</span>
            <span className="keycap">↓</span>
            <span className="keycap">→</span>
          </div>
        </div>
        <span className="keyboard-led" />
        <div className="keyboard-front" />
        <span className="board-engraving">BROKE / 03</span>
        <span className="board-fastener fastener-left" />
        <span className="board-fastener fastener-right" />
      </div>
    </div>
  );
}
