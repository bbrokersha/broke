import type { CSSProperties } from "react";
import {
  readPreferences,
  saveTestVolume,
  resetPreferences,
  DEFAULT_TEST_VOLUME,
} from "@/services/preferences";
import { useEffect, useRef, useState } from "react";
import {
  AudioCheck as Engine,
  chooseTestOutput,
  supportsAudioCheck,
  supportsOutputChoice,
  type AudioChannel,
} from "@/services/audioCheck";
export function AudioCheck() {
  const [engine] = useState(() => new Engine());
  const [preferences] = useState(readPreferences);
  const [volume, setVolume] = useState(preferences.volume);
  const [preferenceNotice, setPreferenceNotice] = useState(preferences.notice);
  const [playing, setPlaying] = useState<AudioChannel | "starting" | null>(
    null,
  );
  const [output, setOutput] = useState({ id: "", name: "System default" });
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef(0);
  const picker = useRef(0);
  const stop = () => {
    operation.current++;
    engine.stop();
    setPlaying(null);
  };
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop();
    };
    const changed = () => {
      stop();
      setOutput({ id: "", name: "System default" });
      setError(
        "Audio devices changed. Check the test output before playing again.",
      );
    };
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", hide);
    navigator.mediaDevices?.addEventListener?.("devicechange", changed);
    return () => {
      operation.current++;
      picker.current++;
      engine.stop();
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", hide);
      navigator.mediaDevices?.removeEventListener?.("devicechange", changed);
    };
  }, [engine]);
  const play = async (channel: AudioChannel) => {
    stop();
    setError("");
    setPlaying("starting");
    const token = operation.current;
    try {
      const started = await engine.play(channel, volume, output.id, () => {
        if (token === operation.current) setPlaying(null);
      });
      if (started && token === operation.current) setPlaying(channel);
    } catch (e) {
      if (token !== operation.current) return;
      setPlaying(null);
      setError(
        e instanceof Error ? e.message : "Could not play the test sound.",
      );
    }
  };
  const choose = async () => {
    stop();
    setError("");
    setChoosing(true);
    const token = ++picker.current;
    try {
      const device = await chooseTestOutput();
      if (token === picker.current)
        setOutput({
          id: device.deviceId,
          name: device.label || "Browser-selected output",
        });
    } catch (e) {
      if (token === picker.current)
        setError(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "Output selection was cancelled or denied. Previous output kept."
            : "Could not select an output. Previous output kept.",
        );
    } finally {
      if (token === picker.current) setChoosing(false);
    }
  };
  return (
    <section
      className="input-check audio-check"
      aria-label="Headphone sound check"
      onKeyDown={(e) => {
        if (e.key === "Escape" && playing) {
          e.stopPropagation();
          stop();
        }
      }}
    >
      <div className="check-heading">
        <h2>Check your sound</h2>
        <span role="status">
          {playing === "starting"
            ? "Starting…"
            : playing
              ? `Playing ${playing}`
              : "Stopped"}
        </span>
      </div>
      <p className="control-note">
        A short tone in one channel. Volume affects this test only. Your system
        settings stay unchanged.
      </p>
      <div className="audio-output">
        <span>Test output</span>
        <strong>{output.name}</strong>
      </div>
      {supportsOutputChoice() ? (
        <div className="check-actions">
          <button className="back-button" disabled={choosing} onClick={choose}>
            {choosing ? "Choosing…" : "Choose test output"}
          </button>
          {output.id && (
            <button
              className="back-button"
              disabled={choosing}
              onClick={() => {
                stop();
                setError("");
                setOutput({ id: "", name: "System default" });
              }}
            >
              Use system default
            </button>
          )}
        </div>
      ) : (
        <p className="control-note">
          Output selection is unavailable here. The test uses your system
          default output.
        </p>
      )}
      <label className="audio-volume">
        Test volume <span>{volume}%</span>
        <input
          aria-label="Test volume"
          type="range"
          min="0"
          max="100"
          value={volume}
          style={{ "--fill": `${volume}%` } as CSSProperties}
          disabled={!supportsAudioCheck()}
          onChange={(e) => {
            const next = Number(e.target.value);
            setVolume(next);
            engine.setVolume(next);
            setPreferenceNotice(saveTestVolume(next));
          }}
        />
      </label>
      <div className="check-actions">
        <p className="control-note">
          {preferenceNotice
            ? "Test volume applies to this page."
            : "Test volume is remembered in this browser."}
        </p>
        <button
          className="back-button"
          onClick={() => {
            stop();
            setVolume(DEFAULT_TEST_VOLUME);
            setPreferenceNotice(resetPreferences());
          }}
        >
          Reset volume
        </button>
      </div>
      {preferenceNotice && (
        <p className="control-note" role="status">
          {preferenceNotice}
        </p>
      )}
      <div className="audio-buttons">
        <button
          className="connect-button"
          disabled={!supportsAudioCheck() || choosing}
          onClick={() => void play("left")}
        >
          Test left
        </button>
        <button
          className="connect-button"
          disabled={!supportsAudioCheck() || choosing}
          onClick={() => void play("right")}
        >
          Test right
        </button>
        <button className="back-button" disabled={!playing} onClick={stop}>
          Stop sound
        </button>
      </div>
      {!supportsAudioCheck() && (
        <p className="control-note">
          Web Audio is unavailable in this browser.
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
