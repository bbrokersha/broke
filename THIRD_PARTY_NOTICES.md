# Third-party notices

Dependencies retain their own copyright and license notices. See package metadata, Cargo metadata, lockfiles and docs/DEPENDENCIES.md before distributing binaries.

The source-owned Button uses the shadcn/ui component composition pattern. shadcn/ui is MIT licensed, Copyright (c) 2023 shadcn.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

Three.js, React Three Fiber and Drei are MIT licensed. Their dependency licenses remain in the installed packages. The supplied BROKE GLB assets are user-provided original models, not third-party stock assets.

The factual matrix positions and key dimensions in `src/services/hardware/k3-layouts.json` were extracted from Keychron's K3 Pro `info.json`: https://github.com/Keychron/qmk_firmware/blob/bluetooth_playground/keyboards/keychron/k3_pro/info.json . The firmware implementation is not bundled or executed; the browser protocol driver is independently implemented against the published command definitions.

The independently implemented MAYA X protocol uses factual packet layouts cross-checked against LAMZU Aurora and published primary implementations. Source URLs and pinned commits are recorded in docs/MAYA_PROTOCOL.md. No Aurora, OpenMouse (AGPL), HaloBattery or lamzu-ctl code or libraries are bundled or executed.
