import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/stack.ts",
  fullyParallel: true,
  // The site, its API, worker and database share the runner with the browsers.
  workers: process.env.CI ? 2 : 4,
  forbidOnly: !!process.env.CI,
  reporter: "line",
  timeout: 60_000,
  use: {
    // Each worker reads this file again, after the global setup has run, so the setup may set E2E_URL.
    baseURL: process.env.E2E_URL ?? "http://localhost:4312",
    trace: "retain-on-failure",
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
      testMatch: ["landing.spec.ts", "public.spec.ts", "account.spec.ts", "staff.spec.ts"],
      use: { ...devices["Pixel 7"] },
    },
  ],
});
