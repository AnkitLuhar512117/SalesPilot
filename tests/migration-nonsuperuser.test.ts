/**
 * Managed Postgres hosts do not give applications a superuser. This runs the migrations as an ordinary
 * role with CREATEROLE (still on embedded PGlite, so it is not a substitute for testing on the real host).
 */
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

describe("migrations without superuser rights", () => {
  it("apply, and keep tenants isolated from each other", async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE ROLE app_owner LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS;
      GRANT CREATE, USAGE ON SCHEMA public TO app_owner WITH GRANT OPTION;
      SET SESSION AUTHORIZATION app_owner;
    `);
    for (const file of (await readdir("db/migrations")).sort()) await db.exec(await readFile(`db/migrations/${file}`, "utf8"));

    const org = async (name: string) => (await db.query<{ id: string }>("INSERT INTO organizations (name) VALUES ($1) RETURNING id", [name])).rows[0]!.id;
    const a = await org("a");
    const b = await org("b");
    for (const id of [a, b]) await db.query("INSERT INTO accounts (organization_id, name) VALUES ($1, 'acct')", [id]);

    const visible = await db.transaction(async (tx) => {
      await tx.query("SELECT set_config('app.org_id', $1, true)", [a]);
      await tx.exec("SET LOCAL ROLE salespilot_app");
      return (await tx.query<{ organization_id: string }>("SELECT organization_id FROM accounts")).rows;
    });
    expect(visible).toEqual([{ organization_id: a }]);

    const crossWrite = db.transaction(async (tx) => {
      await tx.query("SELECT set_config('app.org_id', $1, true)", [a]);
      await tx.exec("SET LOCAL ROLE salespilot_app");
      await tx.query("INSERT INTO accounts (organization_id, name) VALUES ($1, 'intruder')", [b]);
    });
    await expect(crossWrite).rejects.toThrow(/row-level security/);

    // Every table that belongs to a workspace is either under forced row-level security, or not open to the tenant
    // role at all (sign-in, membership and role-change tables, reached only by the server's own code). A new table
    // that is granted to the tenant role without row-level security fails here.
    const unprotected = (await db.query<{ table_name: string }>(
      `SELECT c.table_name FROM information_schema.columns c JOIN pg_class t ON t.relname = c.table_name AND t.relkind = 'r'
        WHERE c.table_schema = 'public' AND c.column_name = 'organization_id' AND NOT (t.relrowsecurity AND t.relforcerowsecurity)
          AND (has_table_privilege('salespilot_app', c.table_name, 'SELECT') OR has_table_privilege('salespilot_app', c.table_name, 'INSERT')
            OR has_table_privilege('salespilot_app', c.table_name, 'UPDATE') OR has_table_privilege('salespilot_app', c.table_name, 'DELETE'))
        ORDER BY 1`)).rows.map((r) => r.table_name);
    expect(unprotected).toEqual([]);

    // The owning role still sees every tenant, which session lookup and purge rely on.
    expect((await db.query("SELECT 1 FROM accounts")).rows).toHaveLength(2);
    await db.close();
  });
});
