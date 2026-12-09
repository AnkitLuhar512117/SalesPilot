/** Money said in different currencies, a person's display currency, and a new client created from a transcript. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthContext } from "../src/lib/auth/context";
import { register, resolveSession } from "../src/lib/auth/service";
import { listContacts, listDeals } from "../src/lib/crm/repository";
import { withTenant, type Database } from "../src/lib/db/client";
import { parseMoney } from "../src/lib/domain/values";
import { slipReport } from "../src/lib/intelligence/slip";
import { convert, dealTotal, moneyView, plainView, setDisplayCurrency, setWorkspaceCurrency, showAmount, totalNote } from "../src/lib/money/fx";
import { parseBudgetValue } from "../src/lib/policy/engine";
import { createCompany } from "../src/lib/services/plans";
import { parseForDeal } from "../src/lib/services/workflow";
import { closeTestDb, openTestDb } from "./helpers";

describe("money said in a meeting", () => {
  it("reads the currencies the settings offer, and keeps S$ apart from US$", () => {
    expect(parseMoney("We set aside AED 250,000 for this.")).toEqual([{ amount: 250000, currency: "AED" }]);
    expect(parseMoney("Around 80,000 dirhams.")).toEqual([{ amount: 80000, currency: "AED" }]);
    expect(parseMoney("The budget is S$120k.")).toEqual([{ amount: 120000, currency: "SGD" }]);
    expect(parseMoney("We have US$2 million.")).toEqual([{ amount: 2000000, currency: "USD" }]);
    expect(parseMoney("Roughly ¥15 million.")).toEqual([{ amount: 15000000, currency: "JPY" }]);
    expect(parseMoney("I've approved ₹95 lakh.")).toEqual([{ amount: 9500000, currency: "INR" }]);
    expect(parseMoney("A 1.2 billion rupee programme.")).toEqual([{ amount: 1200000000, currency: "INR" }]);
  });

  it("accepts a budget in any three-letter currency code", () => {
    expect(parseBudgetValue("AED 250000")).toEqual({ currency: "AED", amount: 250000 });
    expect(parseBudgetValue("lots")).toBeNull();
  });
});

describe("converting for display", () => {
  const view = { ...plainView("INR"), rates: { USD: 84, EUR: 90 }, ratesUpdatedAt: "2026-12-05T00:00:00.000Z" };

  it("converts through the workspace currency in both directions", () => {
    expect(convert(view, 100, "USD")).toBe(8400);
    expect(convert({ ...view, target: "USD" }, 8400, "INR")).toBe(100);
    expect(convert({ ...view, target: "USD" }, 84, "EUR")).toBe(90);
    expect(convert(view, 100, "GBP")).toBeNull();
  });

  it("never adds two currencies without a rate: the amount is left out and named", () => {
    const total = dealTotal(view, [
      { amount: 9500000, budgetCurrency: "INR" },
      { amount: 80000, budgetCurrency: "USD" },
      { amount: 120000, budgetCurrency: "GBP" },
      { amount: null, budgetCurrency: null },
    ]);
    expect(total).toMatchObject({ amount: 9500000 + 80000 * 84, currency: "INR", counted: 2, skipped: [{ currency: "GBP", count: 1 }] });
    expect(totalNote(view, [total])).toMatch(/Not counted: 1 deal in GBP/);
  });

  it("marks a converted amount and shows what was said", () => {
    expect(showAmount({ ...view, target: "USD" }, 8400, "INR")).toBe("≈ $100 (₹8,400)");
    expect(showAmount(view, 8400, "INR")).toBe("₹8,400");
    expect(showAmount(view, 500, "GBP")).toBe("£500");
  });
});

describe("workspace currency settings", () => {
  let db: Database;
  let admin: AuthContext;
  beforeAll(async () => {
    db = await openTestDb();
    const s = await register({ displayName: "Asha Rao", email: "asha@example.com", password: "correct-horse-battery", organizationName: "Northwind Advisory", role: "manager" }, "fx-ip", "http://localhost:3000");
    admin = (await resolveSession(s.token, "fx-ip"))!;
  });
  afterAll(async () => { await closeTestDb(db); });

  it("starts in USD with no rates, then uses the admin's rates and the person's choice", async () => {
    expect(await moneyView(admin)).toMatchObject({ base: "USD", target: "USD", rates: {}, chosen: false });
    await setWorkspaceCurrency(admin, { base: "INR", rates: { USD: 84.2, INR: 1 } });
    expect(await moneyView(admin)).toMatchObject({ base: "INR", target: "INR", rates: { USD: 84.2 } });
    await setDisplayCurrency(admin, "USD");
    expect(await moneyView(admin)).toMatchObject({ target: "USD", chosen: true });
    // A currency with no rate falls back to the workspace currency instead of showing nothing.
    await setDisplayCurrency(admin, "GBP");
    expect(await moneyView(admin)).toMatchObject({ target: "INR", chosen: false });
    await expect(setWorkspaceCurrency(admin, { base: "INR", rates: { USD: -1 } })).rejects.toThrow(/positive/);
  });

  it("creates a new client from a transcript, with its customer speakers and their job titles as contacts", async () => {
    const text = "Tara Fernandes (Stridewell, Director of Retail Operations): Our launch stock sold out in two hours.\nIshaan Kapoor (Account Executive): That's useful, thank you.";
    // Before the company exists, its name in a speaker's label is enough to put her on the customer's side.
    const preview = await parseForDeal(admin, { format: "txt", text, accountName: "Stridewell Athletics" });
    expect(preview.parsed.segments.map((s) => [s.speaker, s.side])).toEqual([["Tara Fernandes", "customer"], ["Ishaan Kapoor", "vendor"]]);

    const { dealId, contacts } = await createCompany(admin, { accountName: "Stridewell Athletics", dealName: "Launch allocation" }, false, [{ name: "Tara Fernandes", role: "Director of Retail Operations" }]);
    expect(contacts).toBe(1);
    const deal = (await withTenant(admin.orgId, (q) => listDeals(q))).find((d) => d.id === dealId)!;
    expect(deal).toMatchObject({ stage: "discovery", accountName: "Stridewell Athletics" });
    expect((await withTenant(admin.orgId, (q) => listContacts(q, { accountId: deal.accountId }))).map((c) => [c.fullName, c.title])).toEqual([["Tara Fernandes", "Director of Retail Operations"]]);

    // The same name again is refused until the person confirms it is a different company.
    await expect(createCompany(admin, { accountName: "Stridewell Athletics Pvt Ltd", dealName: "Other" })).rejects.toThrow(/already in the CRM/);
  });

  it("reports deals at risk in one currency and names what it couldn't convert", async () => {
    await withTenant(admin.orgId, (q) => q.query("UPDATE deals SET amount = 9500000, budget_currency = 'INR', expected_close_date = current_date + 10"));
    const report = await slipReport(admin, null);
    expect(report.money.currency).toBe("INR");
    const d = report.deals.find((x) => x.originalAmount === 9500000)!;
    expect(d).toMatchObject({ amount: 9500000, currency: "INR" });
    await withTenant(admin.orgId, (q) => q.query("UPDATE deals SET budget_currency = 'ZAR'"));
    const left = await slipReport(admin, null);
    expect(left.deals[0]!.amount).toBeNull();
    expect(left.money.note).toMatch(/Not counted: 1 deal in ZAR/);
  });

  it("keeps a deal value in its own currency when the workspace currency changes", async () => {
    // A value recorded in US dollars stays US dollars: switching the workspace to INR converts it, never relabels it.
    await withTenant(admin.orgId, (q) => q.query("UPDATE deals SET amount = 100000, amount_currency = 'USD', budget_currency = NULL"));
    const report = await slipReport(admin, null);
    expect(report.deals[0]).toMatchObject({ originalAmount: 100000, currency: "USD", amount: 8420000 });
  });
});
