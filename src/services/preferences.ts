export const PREFERENCES_KEY = "broke.preferences.v1";
export const DEFAULT_TEST_VOLUME = 20;
export type PreferenceResult = { volume: number; notice: string };
export function readPreferences(): PreferenceResult {
  try {
    const raw = localStorage.getItem(PREFERENCES_KEY);
    if (raw === null) return { volume: DEFAULT_TEST_VOLUME, notice: "" };
    const value = JSON.parse(raw);
    if (
      value?.version !== 1 ||
      !Number.isFinite(value.audioTestVolume) ||
      value.audioTestVolume < 0 ||
      value.audioTestVolume > 100
    )
      throw new Error("Invalid preferences");
    return { volume: value.audioTestVolume, notice: "" };
  } catch {
    return {
      volume: DEFAULT_TEST_VOLUME,
      notice:
        "Saved preferences could not be read. Using the default test volume.",
    };
  }
}
export function saveTestVolume(volume: number): string {
  if (!Number.isFinite(volume) || volume < 0 || volume > 100)
    return "Invalid test volume.";
  try {
    localStorage.setItem(
      PREFERENCES_KEY,
      JSON.stringify({ version: 1, audioTestVolume: volume }),
    );
    return "";
  } catch {
    return "Could not save preferences. This volume works until you leave this page.";
  }
}
export function resetPreferences(): string {
  try {
    localStorage.removeItem(PREFERENCES_KEY);
    return "";
  } catch {
    return "Volume reset for this page. Saved preferences could not be removed.";
  }
}
