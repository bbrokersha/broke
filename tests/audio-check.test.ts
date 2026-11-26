import { afterEach, expect, it, vi } from "vitest";
import {
  AudioCheck,
  fillTestTone,
  MAX_TEST_GAIN,
  TONE_SECONDS,
} from "@/services/audioCheck";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function fakeContext(resume = () => Promise.resolve()) {
  const channels = [
    new Float32Array(48000 * TONE_SECONDS),
    new Float32Array(48000 * TONE_SECONDS),
  ];
  const gain = {
    gain: { value: 0, setTargetAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const source = {
    buffer: null,
    onended: null as (() => void) | null,
    connect: vi.fn(() => gain),
    start: vi.fn(),
    stop: vi.fn(),
  };
  const context = {
    state: "running",
    currentTime: 0,
    sampleRate: 48000,
    destination: {},
    resume: vi.fn(resume),
    close: vi.fn(async () => {}),
    setSinkId: vi.fn(async (_id: string) => {}),
    createGain: () => gain,
    createBufferSource: () => source,
    createBuffer: () => ({
      sampleRate: 48000,
      getChannelData: (i: number) => channels[i],
    }),
  };
  vi.stubGlobal("AudioContext", function () {
    return context;
  });
  return { context, gain, source, channels };
}
it("creates a bounded tone in exactly one channel with fade-in/out", () => {
  for (const side of ["left", "right"] as const) {
    const { channels, context } = fakeContext();
    fillTestTone(context.createBuffer() as AudioBuffer, side);
    const chosen = channels[side === "left" ? 0 : 1];
    expect(chosen.some((v) => Math.abs(v) > 0.9)).toBe(true);
    expect(chosen[0]).toBe(0);
    expect(Math.abs(chosen.at(-1)!)).toBeLessThan(0.001);
    expect(channels[side === "left" ? 1 : 0].every((v) => v === 0)).toBe(true);
  }
});
it("routes before playback, changes test gain and releases resources on end", async () => {
  const { context, gain, source } = fakeContext();
  const done = vi.fn();
  const engine = new AudioCheck();
  expect(await engine.play("right", 20, "chosen", done)).toBe(true);
  expect(context.setSinkId).toHaveBeenCalledWith("chosen");
  expect(gain.gain.value).toBeCloseTo(0.2 * MAX_TEST_GAIN);
  expect(source.stop).toHaveBeenCalledWith(TONE_SECONDS);
  engine.setVolume(50);
  expect(gain.gain.setTargetAtTime).toHaveBeenCalledWith(
    0.5 * MAX_TEST_GAIN,
    0,
    0.015,
  );
  source.onended?.();
  expect(context.close).toHaveBeenCalledOnce();
  expect(gain.disconnect).toHaveBeenCalledOnce();
  expect(done).toHaveBeenCalledOnce();
});
it("a stop during resume prevents late playback", async () => {
  let resume!: () => void;
  const pending = new Promise<void>((r) => (resume = r));
  const { source, context } = fakeContext(() => pending);
  const engine = new AudioCheck();
  const play = engine.play("left", 20, "", vi.fn());
  engine.stop();
  resume();
  expect(await play).toBe(false);
  expect(source.start).not.toHaveBeenCalled();
  expect(context.close).toHaveBeenCalledOnce();
});
it("routing failure never silently falls back and closes context", async () => {
  const { context, source } = fakeContext();
  context.setSinkId.mockRejectedValue(new Error("Output unavailable"));
  await expect(
    new AudioCheck().play("left", 20, "gone", vi.fn()),
  ).rejects.toThrow("Output unavailable");
  expect(source.start).not.toHaveBeenCalled();
  expect(context.close).toHaveBeenCalledOnce();
});
it("rejects invalid volume and times out an unresponsive resume", async () => {
  vi.useFakeTimers();
  const { context } = fakeContext(() => new Promise(() => {}));
  const engine = new AudioCheck();
  await expect(engine.play("left", NaN, "", vi.fn())).rejects.toThrow(
    "Invalid",
  );
  const result = expect(engine.play("left", 20, "", vi.fn())).rejects.toThrow(
    "Audio did not start",
  );
  await vi.advanceTimersByTimeAsync(4001);
  await result;
  expect(context.close).toHaveBeenCalledOnce();
});
