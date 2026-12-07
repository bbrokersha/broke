# BROKE Web

A minimal website for choosing headphones, a mouse or a keyboard. Built with React, TypeScript, Vite, Zustand and Motion. No sidebar, tabs, dashboard or desktop installation.

See [release status and hardware blockers](docs/RELEASE_STATUS.md). This is not yet a fully verified hardware configurator.

## Run

From this checkout, using Node.js 22.14 or newer:

```sh
cd "/Users/admin/Library/Mobile Documents/com~apple~CloudDocs/code/BROKE-device"
npm ci
npm run dev
```

Open the Local URL printed by Vite, normally http://127.0.0.1:5173. If dependencies are already installed, skip `npm ci`.

## Interface

- Three interactive device illustrations with cursor tilt, spring motion and individually animated parts.
- Desktop home is one large stage: hover or focus a name in the list to bring that device onto it. Opening flies the model into the whole left half, opened, with callouts tracking real parts; the right half holds the technical panel. Below 901px the home uses cards and the configuration view is a single column. Models turn on their own; there is no manual rotation.
- Headphones lists browser-exposed audio outputs; no sound is played and no microphone permission is requested.
- Selected devices expose read-only identity and capability details.
- A single device granted in the browser chooser is selected automatically; cancellation preserves an existing selection.
- A failed 3D module leaves device controls and navigation usable.
- A compact device picker appears after choosing a category. Back or Escape returns to the three choices and restores keyboard focus.
- Responsive layouts for phones, tablets and desktops. Reduced-motion preferences suppress decorative movement.
- Discovery begins only after choosing a category. Device changes refresh the picker while it is open; there is no polling.
- Selection is held in memory for this session. It does not change hardware settings or the system audio output.

MAYA X cable/8K variants get an instrument-style console with four modules (battery, polling rate, sensitivity, buttons). Nothing is sent until **Read all** or a module's **Read**; the module being worked on highlights the matching part of the opened model. A battery reading comes from the explicit **Read battery** action. Read polling rate also retrieves the current hardware profile and frequency. After a valid reading, choose a transport-supported rate and use Apply polling rate; the driver compares fresh state, writes once and verifies readback. Read DPI stages retrieves the actual stored X/Y presets; Apply DPI preset switches the active stage with fresh-state comparison and readback, without rewriting the preset values. The active preset also exposes independent X/Y inputs (50–30,000 in steps of 50). Apply DPI values preserves every other preset and verifies the entire table. Read buttons also shows the five current assignments. Polling rates, DPI presets, buttons and actions are segmented choices; the device's current value is marked. Secondary buttons support basic clicks, Back/Forward and scroll actions through a separate Apply; the left button is protected and existing macros/unknown assignments remain read-only. Selecting or typing a value alone sends no write. Stop operation interrupts waiting and clears stale readings. Stopping an Apply does not undo a command already received by the mouse; read settings again before retrying. Physical verification is pending; see [protocol notes](docs/MAYA_PROTOCOL.md).

## Browser limits

Home has one way in: **Connect your device** opens the browser's HID chooser; BROKE recognises the shared device (MAYA X or any mouse → mouse page, keyboards → keyboard page, anything else → a message) and opens its controls. A device shared on an earlier visit is found with `getDevices()` without a prompt, and the button names it. Headphones are not HID: a link under the button opens the audio outputs. While idle, the stage presents each device in turn (not with reduced motion). On a device page, the picker reads already permitted WebHID devices and browser-exposed audio outputs. **Choose in browser** explicitly opens the browser's HID permission chooser. WebHID availability is detected at runtime, and protected standard mouse/keyboard interfaces may be unavailable.

Headphones is a browsing category, not an assertion that every audio output is a headset. Unknown HID types remain labeled as unknown. Illustrations represent categories, not detected physical models. Browser privacy controls may hide device names.

The K3 Pro ANSI/ISO USB driver validates the raw-HID interface and VIA protocol, reads four keymap layers and supports basic key remapping only on explicit Apply, followed by readback. This driver has automated protocol coverage but has not been verified on physical K3 Pro hardware. Standard K3 connections without VIA are unsupported. No microphone recording, system-wide audio control, RGB writes, telemetry, accounts or backend are used. The browser manages device permissions. Legacy demo fixtures are retained for development only and are not exposed by the interface.

## Build and verify

```sh
npm run check
npm run format:check
npx playwright install chromium
npm run test:e2e
# After npm run build: test the production build without HMR
npm run test:e2e:production
npm run preview
```

To rebuild and package the local deliverables, run `npm run package` (Python 3.9+ standard library required, no extra packages). It verifies both ZIP archives before replacing `outputs/broke-source.zip` and `outputs/broke-dist.zip`, and writes their SHA-256 hashes to `outputs/broke-archives.json`. This does not publish the site.

Serve `dist/` with a static HTTP server. Device APIs require HTTPS or localhost; do not open `dist/index.html` with `file://`. The build assumes hosting at the domain root. No external deployment was performed.

See [verification](docs/VERIFICATION.md) and [browser integration notes](docs/BROWSER_APIS.md). E2E saves screenshots in `outputs/`.

## Project layout

- `src/app/App.tsx`: home stage with one **Connect your device** button (the device type is recognised, not chosen) and the device pages.
- `src/components/DeviceSpecs.tsx`: animated readout of what each device's controls support.
- `src/components/DeviceChoice.tsx`, `DeviceSculpture.tsx`: interactive illustrations.
- `src/styles/globals.css`: responsive layout and illustration surfaces.
- `src/stores/devices.ts`: discovery and session selection.
- `src/services/browser.ts`: read-only browser providers.
- `tests`: provider, UI and browser scenarios.

MIT license. Third-party components retain their licenses. No repository or release was created.

## Continuous 3D device control

Move near a device to reveal a little of its construction. Click the model or its arrow to expand the same 3D viewer into the configuration layout. Back and browser history return it to its card. No separate lab or manual disassembly controls remain. See [spatial interaction implementation](docs/SPATIAL_DEVICE_CONTROL.md).

## Development instructions and progress

Read [AGENTS.md](AGENTS.md), the [ordered implementation plan](docs/DEVELOPMENT_PLAN.md) and [work log](docs/WORK_LOG.md). Every functional stage includes technical checks and a record of what was actually verified.

## Local storage

The site stores nothing in the browser. Device IDs, selected outputs and input history are never stored. See [hardware integration research](docs/HARDWARE_SUPPORT.md) for the next device-specific work.
