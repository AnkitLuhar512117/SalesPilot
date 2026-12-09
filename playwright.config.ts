import { defineConfig, devices } from "@playwright/test";

// Run `npm run build` first. Uses an installed browser (no download) and a throwaway in-memory database.
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3211", channel: process.env.E2E_BROWSER_CHANNEL || "msedge", trace: "retain-on-failure",
    // Cookies already accepted, so the banner doesn't sit over the page. The banner has its own test.
    storageState: { cookies: [{ name: "sp_consent", value: "accepted", domain: "localhost", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" }], origins: [] },
  },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], channel: process.env.E2E_BROWSER_CHANNEL || "msedge", viewport: { width: 1280, height: 860 } } }],
  webServer: {
    command: "node node_modules/next/dist/bin/next start -p 3211",
    url: "http://localhost:3211/api/v1/health",
    reuseExistingServer: false,
    timeout: 60_000,
    // Test values only: they replace anything in .env.local while the tests run. Email is off, so a test run never
    // sends real mail through the SMTP account in .env.local.
    env: { SMTP_HOST: "", SMTP_USER: "", SMTP_PASS: "", CONTACT_EMAIL: "", PGLITE_DIR: "memory", GROQ_API_KEY: "", DATABASE_URL: "", ADMIN_EMAILS: "owner@example.com", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ALLOW_SIGNUP: "true", APP_URL: "" },
  },
});
