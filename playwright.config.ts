import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  // These WebGL tests intentionally depend on an active, visible browser page.
  workers: 1,
  // A cold page decodes three 3D models with software WebGL here; give
  // assertions room before calling a step slow.
  expect: { timeout: process.env.CI ? 30000 : 10000 },
  // GitHub runners have no GPU: the 3D models render in software there,
  // several times slower than on a desktop. Give tests room and retry a
  // step that only ran out of time. Opening a page by hand also waits for
  // the device's turn on the home stage (up to three 6 s turns).
  timeout: process.env.CI ? 180000 : 60000,
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: "http://127.0.0.1:5173",
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    // Local runs check the 3D on this machine's GPU (Metal on a Mac);
    // without these flags headless Chromium draws WebGL on the CPU. CI has
    // no GPU and keeps the default.
    launchOptions:
      !process.env.CI && process.platform === "darwin"
        ? {
            args: [
              "--enable-gpu",
              "--use-angle=metal",
              "--ignore-gpu-blocklist",
            ],
          }
        : {},
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: !process.env.CI,
  },
  reporter: "list",
});
