# Browser integration boundaries

## WebHID

`getDevices()` discovers devices already granted to this origin. `requestDevice()` is called only directly from the Choose in browser button's user gesture. Cancellation is nonfatal. Discovery remains read-only. After explicit selection, the separate K3 Pro driver validates the allowlisted USB variant and 32-byte raw-HID interface, opens it and reads VIA protocol/layers/keymap. Only Apply sends a key assignment, with pre-write comparison and post-write readback. Timeout or disconnection closes the session. No firmware writes are implemented. The separate MAYA X driver reads battery/profile/polling only on request. Apply polling rate compares a fresh snapshot, sends one documented write and verifies readback; no write occurs on selection. DPI preset switching similarly reads the actual X/Y table and active index, compares fresh state, sends one set-active command and verifies the table remains unchanged. Apply DPI values separately edits the active X/Y pair, preserving the other presets and comparing full-table readback. It supports only known table shapes/ranges. Read buttons queries five assignments; Apply button assignment changes one known secondary-button action, preserving the left click and comparing all five assignments on readback. Existing macros/unknown actions are read-only. See MAYA_PROTOCOL.md for its exact allowlist, descriptor, framing and limits.

A WeakMap assigns an opaque ID to each browser device object. It stays stable for that object within the session and never merges two identical product models. It is deliberately not a persistent physical identity. Browser-side duplicated references are deduplicated by ID. No manufacturer, bus type or battery information is fabricated.

## Audio

`enumerateDevices()` is filtered to audioinput/audiooutput. Camera entries are discarded. Browser labels may be empty; the interface states that the name is hidden. Output endpoints are not classified as headsets without evidence. Default aliases and physical endpoint entries can both appear; no unreliable physical-device merging is attempted.

No `getUserMedia()` call is made, so BROKE does not request a recording stream or ask for microphone capture permission. Permission configuration remains in browser site settings.

## Events and errors

Providers run independently and retain each other's successful results. HID connect/disconnect and media devicechange events trigger a rescan. Events during an operation or while hidden are coalesced; pending changes are refreshed when idle and visible. Discovery and subscriptions run only while the category picker is open. Subscriptions are removed on return to the chooser. There is no periodic polling.

The interface uses an in-memory device selection store. Only test-volume preferences are saved in versioned localStorage; device selection and output IDs are not persisted. Selecting an entry does not change hardware settings or system audio routing. Legacy preference/demo modules and fixtures remain isolated development code; the interface does not import them. Audio inputs discovered by the provider are excluded from the headphones picker.

## Primary references

- [WebHID specification](https://hid.spec.whatwg.org/)
- [HID.getDevices](https://developer.mozilla.org/en-US/docs/Web/API/HID/getDevices)
- [HID.requestDevice](https://developer.mozilla.org/en-US/docs/Web/API/HID/requestDevice)
- [MediaDevices.enumerateDevices](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices)
- [MediaDeviceInfo and hidden labels](https://developer.mozilla.org/en-US/docs/Web/API/MediaDeviceInfo)

Documentation checked on 2026-11-16. API support is detected at runtime rather than inferred from a browser name. Physical device compatibility has not been validated.

## Page sound check (2026-11-17)

The headphone section creates Web Audio only from a Test left/right click. A bounded stereo PCM buffer contains a 440 Hz tone in exactly one channel with a short amplitude envelope. A separate gain changes only this website's test level. Stop, navigation, window blur and document hiding disconnect the gain and close the context; a stale pending start is discarded.

The default destination is labeled explicitly. The separate Choose test output action is offered only when both `MediaDevices.selectAudioOutput` and `AudioContext.setSinkId` exist. Permission cancellation preserves the previous selection. A routing error prevents playback, with no silent fallback. The informational device list remains separate from routing. No recording stream is requested.

Browser automation verifies actual buffer channels and AudioContext lifecycle. It does not verify acoustics, a particular headset or actual non-default hardware routing. The output chooser branch is covered with mocks because the local Chromium does not expose selectAudioOutput.

MAYA X operations expose Stop operation while busy. It aborts waiting, clears every snapshot and success indicator, and prevents late results from restoring stale UI. Stopping an Apply explicitly says the mouse may already have changed; it does not claim rollback. The driver closes only its owned connection and retains the operation lock until pending work finishes, preventing overlapping retries. Leaving the page has the same cleanup without presenting a cancellation message on another screen.
