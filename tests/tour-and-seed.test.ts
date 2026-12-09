/** The welcome tour is remembered on the account, and a guest workspace is seeded in batches with the same records. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveSession, startDemo } from "../src/lib/auth/service";
import { markTourSeen } from "../src/lib/auth/team";
import type { Database } from "../src/lib/db/client";
import { withTenant } from "../src/lib/db/client";
import { closeTestDb, openTestDb } from "./helpers";

describe("tour and guest workspace", () => {
  let db: Database;
  beforeAll(async () => { db = await openTestDb(); });
  afterAll(async () => { await closeTestDb(db); });

  it("shows the tour until the person finishes or skips it, then never on its own again", async () => {
    const { token } = await startDemo("tour-ip");
    const ctx = (await resolveSession(token, "tour-ip"))!;
    expect(ctx.tourSeen).toBe(false);
    await markTourSeen(ctx);
    await markTourSeen(ctx);
    expect((await resolveSession(token, "tour-ip"))!.tourSeen).toBe(true);
  });

  it("seeds the sample companies, people, deals, plans and their risks", async () => {
    const { token } = await startDemo("seed-ip");
    const ctx = (await resolveSession(token, "seed-ip"))!;
    const counts = await withTenant(ctx.orgId, (q) => q.query<Record<string, string>>(
      `SELECT (SELECT count(*) FROM accounts) AS accounts, (SELECT count(*) FROM contacts) AS contacts, (SELECT count(*) FROM deals) AS deals,
              (SELECT count(*) FROM activities) AS activities, (SELECT count(*) FROM deal_history) AS history, (SELECT count(*) FROM documents) AS documents,
              (SELECT count(*) FROM meeting_plans) AS plans, (SELECT count(*) FROM risk_signals) AS risks, (SELECT count(*) FROM next_best_actions) AS actions`));
    const c = Object.fromEntries(Object.entries(counts[0]!).map(([k, v]) => [k, Number(v)]));
    expect(c).toMatchObject({ accounts: 4, contacts: 6, deals: 4, activities: 5, history: 2, documents: 3, plans: 2 });
    expect(c.risks).toBeGreaterThan(0);
    expect(c.actions).toBeGreaterThan(0);
  });
});
