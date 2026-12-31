<div align="center">

<h1>BROKE</h1>

<p><b>Set up your mouse, keyboard and headset from a browser tab.</b><br>
No vendor app, no account, no backend.</p>

<p><a href="https://bbrokersha.github.io/broke/"><b>Open BROKE →</b></a></p>

<p>
<a href="https://github.com/bbrokersha/broke/actions/workflows/web.yml"><img alt="Web quality checks" src="https://github.com/bbrokersha/broke/actions/workflows/web.yml/badge.svg?branch=main"></a>
<a href="https://github.com/bbrokersha/broke/actions/workflows/pages.yml"><img alt="Publish site to GitHub Pages" src="https://github.com/bbrokersha/broke/actions/workflows/pages.yml/badge.svg?branch=main"></a>
<a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-555"></a>
</p>

<a href="https://bbrokersha.github.io/broke/"><img alt="The BROKE home page: a glass mouse turns solid, comes apart next to its settings page, then goes back together" src="docs/images/opening.gif" width="100%"></a>

</div>

## How it works

1. Plug the device in by cable or its 2.4 GHz receiver and close the vendor's app.
2. Press **Add device** and pick it in the browser's own dialog.
3. BROKE recognises the model, reads its settings and opens the matching controls.

The 3D model opens on the left and highlights the part you are changing. The settings stay on the right.

|                          Magnetic keyboard                           |                                  Wireless headset                                  |
| :------------------------------------------------------------------: | :--------------------------------------------------------------------------------: |
| ![AULA HERO84 HE actuation settings](docs/images/keyboard-panel.png) | ![Logitech G PRO X 2 battery and sidetone settings](docs/images/headset-panel.png) |

_Both panels are shown with an emulated device from the test suite._

## Supported devices

> [!IMPORTANT]
> Only two drivers have been run against real hardware so far: **LAMZU MAYA X** and **SteelSeries Arctis Nova 5**, mostly through a Node adapter rather than the browser. All the others are written from open-source projects and vendors' web configurators, and tested only against emulated devices. If you own one, a report of what worked helps a lot.

What you can change depends on the model. The exact models, product IDs, sources and known gaps are in [HARDWARE_SUPPORT.md](docs/HARDWARE_SUPPORT.md) (in Russian).

<details open>
<summary><b>Mice</b></summary>

| Brand                | Models                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Logitech             | HID++ 2.0 mice, including onboard profiles and G102 / G203 lighting; G600; G5, G9, G9x, G500, G500s, G700, G700s |
| Razer                | Mice from the OpenRazer list: DeathAdder, Viper including Viper Ultimate, Basilisk, Naga, Cobra and others       |
| SteelSeries          | Rival, Sensei, Aerox and Prime models described by rivalcfg                                                      |
| ASUS                 | ROG Chakram, Gladius II, Keris, Harpe, Pugio, Spatha X, Strix; TUF M3 Gen II, M4 Air                             |
| Corsair              | M65, Sabre, Scimitar, Harpoon, Katar, Nightsword, Ironclaw                                                       |
| LAMZU                | MAYA X, Atlantis, Mini, Thorn, Maya, Paro and newer models                                                       |
| ATK / VXE            | R1, MAD R, Dragonfly F1, A9, X1, U2, Z1 and others                                                               |
| Pulsar, Scyrox       | Pulsar mice on the main configurator; Scyrox V6, V8, V8S                                                         |
| WLmouse, Hitscan     | Models from their web configurators                                                                              |
| Rapoo                | VT series                                                                                                        |
| MCHOSE               | A5, A7, K5, K7, L7, G3, V7 and R7 variants                                                                       |
| Endgame Gear         | OP1 8K, XM2 8K and their v2 versions                                                                             |
| VAXEE, Zaunkoenig    | XE, AX, NP-01, Sora, E1; M2K, M3K                                                                                |
| Finalmouse, G-Wolves | Ultralight X, Starlight X; G-Wolves mice on the 16-byte protocol                                                 |
| Glorious             | Model O, Model D, Model O Eternal, Model I                                                                       |
| Keychron             | M, G and other wired mice from Keychron Launcher                                                                 |
| Redragon             | M612, M690 PRO, M724, M901                                                                                       |
| Others               | Zaopin Z1 and Z2, AJAZZ, Attack Shark, 8BitDo Retro R8, Dareu A950 PRO Mg, LUNA33, Amkette XS Flow               |

</details>

<details>
<summary><b>Keyboards</b></summary>

| Brand     | Models                                         | Settings                                                                               |
| --------- | ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| VIA / QMK | Keyboards in the VIA catalogue                 | Key remapping and the model's own menus                                                |
| Keychron  | K3 Pro                                         | Key remapping on four layers                                                           |
| AULA      | HERO84 HE                                      | Actuation, rapid trigger, dead zones, per-key colour, remapping, macros, DKS, profiles |
| AULA      | MINI 60 HE PRO                                 | Actuation, rapid trigger, polling rate                                                 |
| AULA      | F75 (wired)                                    | Lighting effect, brightness, speed                                                     |
| Logitech  | HID++ 2.0 keyboards such as the G512           | Lighting effects, brightness, key blocking                                             |
| Razer     | BlackWidow, Huntsman and others from OpenRazer | Game mode, brightness, polling rate on some models                                     |

</details>

<details>
<summary><b>Headsets</b></summary>

| Brand       | Models                                                     | Settings                                                    |
| ----------- | ---------------------------------------------------------- | ----------------------------------------------------------- |
| SteelSeries | Arctis Nova 5                                              | Battery, ChatMix, 10-band EQ, microphone, sidetone, limiter |
| SteelSeries | Arctis 1, 7, 7+, Pro; Arctis Nova 3, 7, Pro Wireless       | Sidetone, auto-off, lighting or EQ, depending on the model  |
| Logitech    | G PRO X 2 LIGHTSPEED                                       | Battery, sidetone, auto sleep, 5-band EQ                    |
| HyperX      | Cloud Alpha Wireless, Cloud II Wireless, Cloud III (wired) | Battery, sidetone or auto-off, depending on the model       |
| Corsair     | Void wireless family                                       | Battery, lighting                                           |

</details>

## Safe by design

- **Nothing changes until you apply it.** Opening a panel only reads the device.
- **Changes are read back.** BROKE says "applied" only when the device returns the new value. If a device cannot report a setting, the panel says the change was sent but not confirmed.
- **No guessed commands.** If the protocol is unknown, the control is not there. BROKE never flashes firmware.
- **Your data stays with you.** There is no telemetry. The browser keeps a short list of devices you opened (name and model ID, no serial numbers), and you can remove entries from it. For VIA keyboards, the model ID is sent to usevia.app to fetch the key layout.

## Browser support

You need a desktop browser with [WebHID](https://developer.mozilla.org/en-US/docs/Web/API/WebHID_API#browser_compatibility), such as Chrome or Edge. Without WebHID the site still opens, but it cannot connect to devices.

Most of these devices do not expose their settings over Bluetooth, so use a cable or the receiver.

## Run it locally

You need Node.js 22.14 or newer.

```sh
git clone https://github.com/bbrokersha/broke.git
cd broke
npm ci
npm run dev
```

Then open http://127.0.0.1:5173.

| Command                | What it does                                |
| ---------------------- | ------------------------------------------- |
| `npm run check`        | Type check, production build and unit tests |
| `npm run test:e2e`     | Playwright tests with emulated devices      |
| `npm run format:check` | Prettier check                              |
| `npm run preview`      | Serve the production build                  |

The first Playwright run needs `npx playwright install chromium`.

## Inside the project

Built with React, TypeScript, Vite, Three.js (React Three Fiber), Zustand, Motion and Tailwind CSS.

```text
src/services/hardware/     device protocol drivers
src/components/controls/   settings panels
src/components/lab/        3D viewer
src/services/browser.ts    device discovery through WebHID
tests/                     unit tests, with browser tests in tests/e2e/
docs/                      protocol notes, sources and the work log
```

More detail: [hardware support](docs/HARDWARE_SUPPORT.md) · [MAYA X protocol](docs/MAYA_PROTOCOL.md) · [browser APIs](docs/BROWSER_APIS.md) · [3D interaction](docs/SPATIAL_DEVICE_CONTROL.md) · [work log](docs/WORK_LOG.md)

## Feedback

Tried BROKE on your device? [Open an issue](https://github.com/bbrokersha/broke/issues/new) with the model, how it was connected and the message the panel showed. Leave out serial numbers.

## License

[MIT](LICENSE). Third-party components keep their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

BROKE is an independent project and is not affiliated with any of the brands above. Product names belong to their owners.
