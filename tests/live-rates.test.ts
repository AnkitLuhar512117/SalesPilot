/** Live exchange rates: fetched from a fake source here, never the real network. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthContext } from "../src/lib/auth/context";
import { register, resolveSession } from "../src/lib/auth/service";
import { asSystem, type Database } from "../src/lib/db/client";
import { moneyView, setWorkspaceCurrency, showAmount, totalNote, dealTotal } from "../src/lib/money/fx";
import { liveRates, ratesIn, refreshLiveRates, setFxFetchForTests } from "../src/lib/money/live-rates";
import { closeTestDb, openTestDb } from "./helpers";

let db: Database;
let ctx: AuthContext;
const calls: string[] = [];
// As the ECB publishes them: no USD (it is the base) and no AED.
const ecb = { INR: 84, EUR: 0.9, GBP: 0.8, SGD: 1.3, AUD: 1.5, CAD: 1.4, JPY: 150, CHF: 0.85, CNY: 7.1, ZAR: 18 };
const ecbBody = (date = new Date().toISOString().slice(0, 10)) => ({ amount: 1, base: "USD", date, rates: ecb });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeAll(async () => {
  db = await openTestDb();
  const s = await register({ displayName: "Asha Rao", email: "asha@example.com", password: "correct-horse-battery", organizationName: "Northwind Advisory", role: "manager" }, "lr-ip", "http://localhost:3000");
  ctx = (await resolveSession(s.token, "lr-ip"))!;
});
afterAll(async () => { setFxFetchForTests(undefined); await closeTestDb(db); });

describe("live exchange rates", () => {
  it("derives any workspace currency's rates from rates per US dollar", () => {
    expect(ratesIn("INR", { USD: 1, INR: 84, EUR: 0.9 })).toEqual({ USD: 84, EUR: 93.333333 });
    expect(ratesIn("XYZ", { USD: 1, INR: 84 })).toEqual({});
  });

  it("without a copy and without a source, falls back to the admin's rates and says so", async () => {
    setFxFetchForTests(async () => { throw Object.assign(new Error("offline"), { code: "ENOTFOUND" }); });
    expect((await liveRates()).rates).toBeNull();
    const view = await moneyView(ctx);
    expect(view).toMatchObject({ mode: "live", liveUnavailable: true, rates: {} });
  });

  it("uses the second address when the first fails, adds dollar-pegged currencies, and keeps one shared copy", async () => {
    calls.length = 0;
    setFxFetchForTests(async (url) => {
      calls.push(String(url));
      if (String(url).includes("frankfurter.dev")) return json({ message: "down" }, 503);
      return json(ecbBody("2026-12-04"));
    });
    const live = await refreshLiveRates();
    expect(calls).toHaveLength(2);
    expect(live).toMatchObject({ source: "Frankfurter (European Central Bank rates)", publishedAt: "2026-12-04T15:00:00.000Z" });
    expect(live!.perUsd).toMatchObject({ USD: 1, INR: 84, AED: 3.6725, SAR: 3.75 });
    const [row] = await asSystem((q) => q.query<{ n: number }>("SELECT count(*)::int AS n FROM fx_live"));
    expect(row!.n).toBe(1);
  });

  it("shows a workspace in INR its totals at live rates and marks converted amounts", async () => {
    setFxFetchForTests(async () => json(ecbBody()));
    await refreshLiveRates();
    await setWorkspaceCurrency(ctx, { base: "INR", rates: { USD: 80 }, mode: "live" });
    const view = await moneyView(ctx);
    expect(view).toMatchObject({ mode: "live", base: "INR", stale: false, liveUnavailable: false, source: { name: "Frankfurter (European Central Bank rates)" }, manualRates: { USD: 80 } });
    expect(view.rates.USD).toBe(84);
    expect(view.rates.AED).toBeCloseTo(84 / 3.6725, 4);
    expect(showAmount(view, 1000, "USD")).toBe("≈ ₹84,000 ($1,000)");
    const total = dealTotal(view, [{ amount: 1000, amountCurrency: "USD", budgetCurrency: null }, { amount: 50, amountCurrency: "XAF", budgetCurrency: null }]);
    expect(totalNote(view, [total])).toMatch(/converted at live rates\. Not counted: 1 deal in XAF.*doesn’t publish one/);
  });

  it("marks rates stale when they couldn't be refreshed for days, and keeps using them", async () => {
    await asSystem((q) => q.query("UPDATE fx_live SET published_at = now() - interval '6 days', fetched_at = now() - interval '6 days'"));
    setFxFetchForTests(async () => json({}, 500));
    const view = await moneyView(ctx);
    expect(view).toMatchObject({ stale: true, rates: { USD: 84 } });
    expect(totalNote(view, [dealTotal(view, [{ amount: 1, amountCurrency: "USD", budgetCurrency: null }])])).toMatch(/may be out of date/);
    await expect(refreshLiveRates()).resolves.toBeNull();
  });

  it("uses only the admin's rates when set by hand", async () => {
    await setWorkspaceCurrency(ctx, { base: "INR", rates: { USD: 80 }, mode: "manual" });
    const view = await moneyView(ctx);
    expect(view).toMatchObject({ mode: "manual", source: null, rates: { USD: 80 } });
    expect(totalNote(view, [dealTotal(view, [{ amount: 1, amountCurrency: "EUR", budgetCurrency: null }])])).toMatch(/An admin can add one/);
  });
});
