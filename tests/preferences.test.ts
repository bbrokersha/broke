import { beforeEach, expect, it, vi } from "vitest";
import {
  readPreferences,
  saveTestVolume,
  resetPreferences,
  PREFERENCES_KEY,
} from "@/services/preferences";
beforeEach(() => localStorage.clear());
it("saves only versioned test volume and resets without clearing other site data", () => {
  localStorage.setItem("unrelated", "keep");
  expect(saveTestVolume(37)).toBe("");
  expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)!)).toEqual({
    version: 1,
    audioTestVolume: 37,
  });
  expect(readPreferences()).toEqual({ volume: 37, notice: "" });
  expect(resetPreferences()).toBe("");
  expect(readPreferences().volume).toBe(20);
  expect(localStorage.getItem("unrelated")).toBe("keep");
});
it("recovers from malformed, unsupported and out-of-range values", () => {
  for (const value of [
    "broken",
    "null",
    JSON.stringify({ version: 2, audioTestVolume: 30 }),
    JSON.stringify({ version: 1, audioTestVolume: 101 }),
    JSON.stringify({ version: 1, audioTestVolume: "20" }),
  ]) {
    localStorage.setItem(PREFERENCES_KEY, value);
    expect(readPreferences().volume).toBe(20);
    expect(readPreferences().notice).not.toBe("");
  }
  for (const invalid of [NaN, Infinity, -1, 101])
    expect(saveTestVolume(invalid)).not.toBe("");
});
it("handles storage read/write/reset failures without crashing", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(readPreferences().volume).toBe(20);
  expect(saveTestVolume(30)).toContain("Could not save");
  expect(resetPreferences()).toContain("could not be removed");
});
