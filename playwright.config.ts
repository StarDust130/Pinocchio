import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.browser.ts",
  use: {
    baseURL: "http://127.0.0.1:3410",
    browserName: "chromium",
    launchOptions: { executablePath: process.env.PINOCCHIO_CHROMIUM },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3410",
    url: "http://127.0.0.1:3410",
    reuseExistingServer: !process.env.CI,
  },
});
