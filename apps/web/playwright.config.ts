import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/stack.ts",
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  reporter: "line",
  timeout: 60_000,
  use: {
    baseURL: "http://localhost:4312",
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
    actionTimeout: 10_000,
    screenshot: { mode: "only-on-failure", fullPage: true },
  },
  projects: [
    { name: "sign-in", testMatch: "sign-in.setup.ts" },
    {
      name: "desktop",
      dependencies: ["sign-in"],
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: "phone",
      dependencies: ["sign-in"],
      testMatch: ["landing.spec.ts", "screens.spec.ts"],
      use: { ...devices["Pixel 7"] },
    },
  ],
});
