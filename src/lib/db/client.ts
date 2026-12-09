import { mkdir } from "node:fs/promises";
import path from "node:path";
import { config } from "../config";
import { migrate } from "./migrate";

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs one or more statements without parameters. */
  exec(sql: string): Promise<void>;
}

export interface Database {
  /** `setup` is SQL without parameters run first in the transaction; on a server database it travels with BEGIN, saving round trips. */
  transaction<T>(fn: (q: Queryable) => Promise<T>, setup?: string): Promise<T>;
  close(): Promise<void>;
  kind: "pglite" | "postgres";
}

export async function createPgliteDatabase(dataDir?: string): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const lite = new PGlite(dataDir);
  await lite.waitReady;
  const db: Database = {
    kind: "pglite",
    transaction: <T>(fn: (q: Queryable) => Promise<T>, setup?: string) =>
      lite.transaction(async (tx) => {
        if (setup) await tx.exec(setup);
        return fn({
          query: async <R>(sql: string, params: unknown[] = []) => (await tx.query<R>(sql, params)).rows,
          exec: async (sql: string) => {
            await tx.exec(sql);
          },
        });
      }) as Promise<T>,
    close: () => lite.close(),
  };
  await migrate(db);
  return db;
}

// DB_TRACE=1 logs each transaction's round trips and time, with the start of each statement. Never parameter values.
const trace = process.env.DB_TRACE === "1";
function traceTransaction(statements: string[], connectMs: number, ms: number) {
  const first = (sql: string) => sql.replace(/\s+/g, " ").trim().slice(0, 70);
  console.log(JSON.stringify({ event: "db.tx", trips: statements.length + 2, connectMs, ms, statements: statements.map(first) }));
}

/**
 * The connection address with TLS spelled out as full verification. The pg driver already treats "prefer", "require" and
 * "verify-ca" as "verify-full" (certificate and host name checked), and warns that a future version will weaken them to
 * libpq's meaning. Saying "verify-full" keeps today's protection after that change, and ends the warning. Neon and the
 * address copied from its console use "require".
 */
export function withFullTlsVerification(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  const mode = parsed.searchParams.get("sslmode");
  if (mode === "prefer" || mode === "require" || mode === "verify-ca") parsed.searchParams.set("sslmode", "verify-full");
  return parsed.toString();
}

async function createPostgresDatabase(url: string): Promise<Database> {
  const { default: pg } = await import("pg");
  url = withFullTlsVerification(url);
  // Neon: the app uses the pooled connection string (host ending in -pooler). Every query runs in a transaction and
  // sets its tenant with set_config(..., true) and SET LOCAL, so nothing depends on session state the pooler drops.
  // Opening a connection to a distant database takes seconds, so outside Vercel idle connections are kept for a few
  // minutes. On Vercel they close after 10 seconds, and attachDatabasePool lets the function close them cleanly.
  const pool = new pg.Pool({ connectionString: url, max: process.env.VERCEL ? 5 : 10, idleTimeoutMillis: process.env.VERCEL ? 10_000 : 240_000 });
  if (process.env.VERCEL) {
    // On Vercel, keeps the function alive long enough to close idle connections instead of leaking them.
    const { attachDatabasePool } = await import("@vercel/functions");
    attachDatabasePool(pool);
  } else if (process.env.NODE_ENV !== "test") {
    // A long-running server opens a few connections straight away, side by side, so the first pages don't each wait
    // seconds for one. Failures are ignored here; the request that needs a connection reports them.
    for (let i = 0; i < 4; i++) pool.connect().then((c) => c.release(), () => undefined);
  }
  return {
    kind: "postgres",
    async transaction(fn, setup) {
      const started = Date.now();
      const client = await pool.connect();
      const connectMs = Date.now() - started;
      const statements: string[] = [];
      const q: Queryable = {
        query: async <R>(sql: string, params: unknown[] = []) => {
          if (trace) statements.push(sql);
          return (await client.query(sql, params)).rows as R[];
        },
        exec: async (sql: string) => {
          if (trace) statements.push(sql);
          await client.query(sql);
        },
      };
      try {
        // One round trip for BEGIN and the setup: each one to a distant database costs a quarter of a second or more.
        await client.query(setup ? `BEGIN; ${setup}` : "BEGIN");
        const result = await fn(q);
        await client.query("COMMIT");
        if (trace) traceTransaction(statements, connectMs, Date.now() - started);
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

const holder = globalThis as unknown as { __salespilotDb?: Promise<Database> };

export function getDb(): Promise<Database> {
  if (!holder.__salespilotDb) {
    const url = config().DATABASE_URL;
    // PGLITE_DIR=memory gives a throwaway database (used by end-to-end tests).
    const dir = process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pglite");
    holder.__salespilotDb = url ? createPostgresDatabase(url) : createPgliteDatabase(dir === "memory" ? undefined : dir);
    holder.__salespilotDb.catch(() => {
      holder.__salespilotDb = undefined;
    });
  }
  return holder.__salespilotDb;
}

export function setDbForTests(db: Database | undefined): void {
  holder.__salespilotDb = db ? Promise.resolve(db) : undefined;
}

/** Runs as the owning role. Only for authentication, global quotas, migrations and tenant purge. */
export async function asSystem<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
  return (await getDb()).transaction(fn);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Runs in a transaction restricted by row-level security to a single organization. */
export async function withTenant<T>(organizationId: string, fn: (q: Queryable) => Promise<T>): Promise<T> {
  if (!UUID.test(organizationId)) throw new Error("Invalid organization identifier.");
  // The identifier is checked against the UUID pattern above, so it can be written into the setup SQL safely.
  return (await getDb()).transaction(fn, `SELECT set_config('app.org_id', '${organizationId.toLowerCase()}', true); SET LOCAL ROLE salespilot_app`);
}
