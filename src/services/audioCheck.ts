export type AudioChannel = "left" | "right";
export const TONE_SECONDS = 1.2;
// Low maximum digital amplitude; this is not a system-volume control.
export const MAX_TEST_GAIN = 0.1;
export function fillTestTone(buffer: AudioBuffer, channel: AudioChannel) {
  const output = buffer.getChannelData(channel === "left" ? 0 : 1);
  for (let i = 0; i < output.length; i++) {
    const time = i / buffer.sampleRate;
    const envelope = Math.max(
      0,
      Math.min(1, time / 0.04, (TONE_SECONDS - time) / 0.04),
    );
    output[i] = Math.sin(2 * Math.PI * 440 * time) * envelope;
  }
}
export function supportsAudioCheck() {
  return typeof window.AudioContext === "function";
}
type OutputMedia = MediaDevices & {
  selectAudioOutput?: () => Promise<MediaDeviceInfo>;
};
export function supportsOutputChoice() {
  return (
    supportsAudioCheck() &&
    "setSinkId" in AudioContext.prototype &&
    typeof (navigator.mediaDevices as OutputMedia | undefined)
      ?.selectAudioOutput === "function"
  );
}
export function chooseTestOutput() {
  const media = navigator.mediaDevices as OutputMedia | undefined;
  if (!supportsOutputChoice() || !media?.selectAudioOutput)
    throw new Error("Output selection is unavailable in this browser.");
  return media.selectAudioOutput();
}
export class AudioCheck {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  stop() {
    this.generation++;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.gain?.disconnect();
    this.gain = null;
    const context = this.context;
    this.context = null;
    if (context && context.state !== "closed")
      void context.close().catch(() => {});
  }
  setVolume(volume: number) {
    if (!Number.isFinite(volume) || volume < 0 || volume > 100)
      throw new Error("Invalid test volume");
    if (this.context && this.gain)
      this.gain.gain.setTargetAtTime(
        (volume / 100) * MAX_TEST_GAIN,
        this.context.currentTime,
        0.015,
      );
  }
  async play(
    channel: AudioChannel,
    volume: number,
    sinkId: string,
    ended: () => void,
  ) {
    this.stop();
    if (!Number.isFinite(volume) || volume < 0 || volume > 100)
      throw new Error("Invalid test volume");
    const generation = this.generation;
    const context = new AudioContext() as AudioContext & {
      setSinkId?: (id: string) => Promise<void>;
    };
    this.context = context;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      // Resume directly in the click gesture, before any device routing await.
      const ready = context.resume();
      await Promise.race([
        (async () => {
          await ready;
          if (sinkId) {
            if (typeof context.setSinkId !== "function")
              throw new Error(
                "Selected output is unavailable in this browser.",
              );
            await context.setSinkId(sinkId);
          }
        })(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () =>
              reject(
                new Error("Audio did not start. Try again in the active tab."),
              ),
            4000,
          );
        }),
      ]);
      if (generation !== this.generation) return false;
      if (context.state !== "running")
        throw new Error("The browser paused audio. Try again.");
      const buffer = context.createBuffer(
        2,
        Math.ceil(context.sampleRate * TONE_SECONDS),
        context.sampleRate,
      );
      fillTestTone(buffer, channel);
      const source = context.createBufferSource();
      const gain = context.createGain();
      this.gain = gain;
      gain.gain.value = (volume / 100) * MAX_TEST_GAIN;
      source.buffer = buffer;
      source.connect(gain).connect(context.destination);
      const finish = () => {
        if (generation === this.generation) {
          this.stop();
          ended();
        }
      };
      source.onended = finish;
      source.start();
      source.stop(context.currentTime + TONE_SECONDS);
      // Wall-clock bound also handles an interrupted/suspended audio context.
      this.timer = setTimeout(finish, 1800);
      return true;
    } catch (error) {
      if (generation !== this.generation) return false;
      this.stop();
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
