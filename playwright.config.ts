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
  // step that only ran out of time; locally nothing changes.
  timeout: process.env.CI ? 180000 : 30000,
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: "http://127.0.0.1:5173",
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: !process.env.CI,
  },
  reporter: "list",
});
