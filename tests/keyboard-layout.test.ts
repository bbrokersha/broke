import { expect, it } from "vitest";
import {
  keyboardLayout,
  keyFromCode,
} from "@/components/controls/keyboardLayout";
it("maps browser key codes to keys that exist on the model", () => {
  const ids = new Set(keyboardLayout.map((k) => k.id));
  for (const code of [
    "KeyA",
    "KeyZ",
    "Digit0",
    "Digit9",
    "F1",
    "F12",
    "Escape",
    "Space",
    "ShiftLeft",
    "ShiftRight",
    "MetaLeft",
    "AltLeft",
    "ArrowUp",
    "Delete",
    "PageDown",
    "Backquote",
  ]) {
    const id = keyFromCode(code);
    expect(id, code).not.toBeNull();
    expect(ids.has(id!), `${code} → ${id}`).toBe(true);
  }
  expect(keyFromCode("F13")).toBeNull();
  expect(keyFromCode("MediaPlayPause")).toBeNull();
});
it("has the 83 keycaps of the B-03 model in six rows", () => {
  expect(keyboardLayout).toHaveLength(83);
  expect(new Set(keyboardLayout.map((k) => k.y))).toEqual(
    new Set([0, 1, 2, 3, 4, 5]),
  );
});
