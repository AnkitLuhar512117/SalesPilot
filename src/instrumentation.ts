/**
 * Runs once when a long-running server starts (not on Vercel, where each function starts on demand). Opening the
 * database here means its first connections are already open when the first visitor arrives, instead of that visitor
 * waiting seconds for each one against a distant database. Nothing waits for it, and a failure is left for the first
 * request to report.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VERCEL || !process.env.DATABASE_URL) return;
  const { getDb } = await import("./lib/db/client");
  void getDb().catch(() => undefined);
}
