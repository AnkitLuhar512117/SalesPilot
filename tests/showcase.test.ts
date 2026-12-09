/** Showcase data: loaded only on request, through the real pipeline, and only once. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthContext } from "../src/lib/auth/context";
import { register, resolveSession } from "../src/lib/auth/service";
import { withTenant, type Database } from "../src/lib/db/client";
import { loadShowcase, SHOWCASE_COUNTS } from "../src/lib/demo/showcase";
import { closeTestDb, openTestDb } from "./helpers";

let db: Database;
let ctx: AuthContext;
beforeAll(async () => {
  db = await openTestDb();
  const s = await register({ displayName: "Asha Rao", email: "asha@example.com", password: "correct-horse-battery", organizationName: "Northwind Advisory", role: "manager" }, "sc-ip", "http://localhost:3000");
  ctx = (await resolveSession(s.token, "sc-ip"))!;
});
afterAll(async () => { await closeTestDb(db); });

describe("showcase data", () => {
  it("loads 10 fictional clients and 20+ meetings in every phase, once", async () => {
    const r = await loadShowcase(ctx);
    expect(r).toMatchObject({ clients: 10, meetings: SHOWCASE_COUNTS.meetings, held: SHOWCASE_COUNTS.held, drafts: 2, cancelled: 2 });
    expect(r.meetings).toBeGreaterThanOrEqual(20);
    const plans = await withTenant(ctx.orgId, (q) => q.query<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM meeting_plans GROUP BY status"));
    expect(Object.fromEntries(plans.map((p) => [p.status, p.n]))).toMatchObject({ held: SHOWCASE_COUNTS.held, cancelled: 2 });
    expect(r.proposals).toBeGreaterThan(5);
    await expect(loadShowcase(ctx)).rejects.toThrow(/already loaded/);
  }, 120_000);
});
