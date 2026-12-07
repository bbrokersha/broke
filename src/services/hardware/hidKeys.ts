/**
 * Keyboard keys as USB HID usages (Usage Tables 1.5, Keyboard/Keypad page
 * 0x07), keyed by the browser's KeyboardEvent.code, for macro recording.
 * Only the code is kept; nothing typed is stored outside the macro itself.
 */
const KEYS: [string, number, string][] = [];
const add = (code: string, usage: number, label: string) =>
  KEYS.push([code, usage, label]);

for (let i = 0; i < 26; i++) {
  const ch = String.fromCharCode(65 + i);
  add(`Key${ch}`, 0x04 + i, ch);
}
for (let i = 1; i <= 9; i++) add(`Digit${i}`, 0x1d + i, String(i));
add("Digit0", 0x27, "0");
(
  [
    ["Enter", 0x28, "Enter"],
    ["Escape", 0x29, "Esc"],
    ["Backspace", 0x2a, "Backspace"],
    ["Tab", 0x2b, "Tab"],
    ["Space", 0x2c, "Space"],
    ["Minus", 0x2d, "-"],
    ["Equal", 0x2e, "="],
    ["BracketLeft", 0x2f, "["],
    ["BracketRight", 0x30, "]"],
    ["Backslash", 0x31, "\\"],
    ["Semicolon", 0x33, ";"],
    ["Quote", 0x34, "'"],
    ["Backquote", 0x35, "`"],
    ["Comma", 0x36, ","],
    ["Period", 0x37, "."],
    ["Slash", 0x38, "/"],
    ["CapsLock", 0x39, "Caps Lock"],
    ["PrintScreen", 0x46, "Print Screen"],
    ["ScrollLock", 0x47, "Scroll Lock"],
    ["Pause", 0x48, "Pause"],
    ["Insert", 0x49, "Insert"],
    ["Home", 0x4a, "Home"],
    ["PageUp", 0x4b, "Page Up"],
    ["Delete", 0x4c, "Delete"],
    ["End", 0x4d, "End"],
    ["PageDown", 0x4e, "Page Down"],
    ["ArrowRight", 0x4f, "→"],
    ["ArrowLeft", 0x50, "←"],
    ["ArrowDown", 0x51, "↓"],
    ["ArrowUp", 0x52, "↑"],
    ["NumLock", 0x53, "Num Lock"],
    ["NumpadDivide", 0x54, "Num /"],
    ["NumpadMultiply", 0x55, "Num *"],
    ["NumpadSubtract", 0x56, "Num -"],
    ["NumpadAdd", 0x57, "Num +"],
    ["NumpadEnter", 0x58, "Num Enter"],
    ["NumpadDecimal", 0x63, "Num ."],
    ["IntlBackslash", 0x64, "ISO \\"],
    ["ContextMenu", 0x65, "Menu"],
    ["ControlLeft", 0xe0, "Left Ctrl"],
    ["ShiftLeft", 0xe1, "Left Shift"],
    ["AltLeft", 0xe2, "Left Alt"],
    ["MetaLeft", 0xe3, "Left Win/Cmd"],
    ["ControlRight", 0xe4, "Right Ctrl"],
    ["ShiftRight", 0xe5, "Right Shift"],
    ["AltRight", 0xe6, "Right Alt"],
    ["MetaRight", 0xe7, "Right Win/Cmd"],
  ] as [string, number, string][]
).forEach(([c, u, l]) => add(c, u, l));
for (let i = 1; i <= 12; i++) add(`F${i}`, 0x39 + i, `F${i}`);
for (let i = 1; i <= 9; i++) add(`Numpad${i}`, 0x58 + i, `Num ${i}`);
add("Numpad0", 0x62, "Num 0");

const byCode = new Map(KEYS.map(([c, u]) => [c, u]));
const byUsage = new Map(KEYS.map(([, u, l]) => [u, l]));

/** The HID usage for a KeyboardEvent.code, or null when it has none here. */
export const hidUsage = (code: string) => byCode.get(code) ?? null;
/** A readable name for a HID keyboard usage. */
export const hidKeyName = (usage: number) =>
  byUsage.get(usage) ?? `Key 0x${usage.toString(16).padStart(2, "0")}`;
/** Every key with a name, for picking one by hand. */
export const HID_KEYS = KEYS.map(([, usage, label]) => ({ usage, label }));
