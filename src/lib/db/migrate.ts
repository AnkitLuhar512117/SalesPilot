import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Database } from "./client";

export async function migrate(db: Database): Promise<string[]> {
  const dir = path.join(process.cwd(), "db", "migrations");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const file of files) {
    const sql = await readFile(path.join(dir, file), "utf8");
    await db.transaction(async (q) => {
      await q.query("SELECT pg_advisory_xact_lock(727274)");
      await q.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
      const done = await q.query("SELECT 1 FROM schema_migrations WHERE name = $1", [file]);
      if (done.length) return;
      await q.exec(sql);
      await q.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      applied.push(file);
    });
  }
  return applied;
}
