/**
 * Command-line scripts read `.env.local` the way `next dev` does, so they use the same database as the app.
 * Variables already set in the environment win. Import this before anything that reads the configuration.
 */
import { existsSync } from "node:fs";

for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

/** Schema changes go over Neon's direct connection: the pooler can't hold the session a migration needs. */
export function useDirectConnection(): void {
  if (process.env.DATABASE_URL_UNPOOLED) process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;
}
