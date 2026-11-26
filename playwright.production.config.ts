import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

// Verify the distributable website without dev-server HMR or source imports.
export default defineConfig({
  ...config,
  use: { ...config.use, baseURL: "http://127.0.0.1:4173" },
  webServer: {
    command: "npm run preview -- --port 4173 --strictPort",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
  },
});
