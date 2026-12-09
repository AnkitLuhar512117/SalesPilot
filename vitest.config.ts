import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname ?? ".", "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Tests must never reach the real Groq API or send real email: those settings in the developer's environment are blanked.
    env: { GROQ_API_KEY: "", SMTP_HOST: "", SMTP_USER: "", SMTP_PASS: "", DATABASE_URL: "", APP_SECRET: "test-secret-test-secret-test-secret-000", TRUST_PROXY: "false" },
  },
});
