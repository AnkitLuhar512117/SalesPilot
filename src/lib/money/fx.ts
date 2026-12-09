import { cache } from "react";
/**
 * Showing money from meetings held in different currencies.
 *
 * Amounts are stored exactly as said in the meeting (INR 9500000, USD 80000). Nothing here changes them.
 * A workspace admin sets the workspace currency, and chooses live daily rates from a free public source (the default) or
 * rates they type themselves; each person chooses which currency to see.
 * Converted figures are always marked as converted, and a total never adds two currencies without a rate:
 * an amount that can't be converted is left out and named.
 */
import { actor, recordAudit } from "../audit/service";
import { requirePermission, type AuthContext } from "../auth/context";
import { asSystem } from "../db/client";
import { AppError } from "../errors";
import { liveRates, ratesIn } from "./live-rates";

/** Offered in the pickers. Amounts in other ISO codes are still kept and shown as they were said. */
export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD", "JPY", "CHF", "CNY", "ZAR"] as const;
const CODE = /^[A-Z]{3}$/;

export interface MoneyView {
  /** The currency this person sees totals in. */
  target: string;
  /** The workspace currency. Rates are expressed in it. */
  base: string;
  /** What one unit of each currency is worth in `base`. */
  rates: Record<string, number>;
  ratesUpdatedAt: string | null;
  ratesUpdatedBy: string | null;
  /** The person picked `target` themselves, rather than using the workspace currency. */
  chosen: boolean;
  /** Where `rates` come from: live daily rates, or rates an admin typed. */
  mode: "live" | "manual";
  /** For live rates: who published them. Shown as attribution. */
  source: { name: string; url: string } | null;
  /** Live rates are older than a few days because none could be fetched since. */
  stale: boolean;
  /** Live rates were chosen but none have ever been fetched, so the admin's own rates are used. */
  liveUnavailable: boolean;
  /** The rates an admin typed, kept as the fallback for live rates. */
  manualRates: Record<string, number>;
  manualUpdatedAt: string | null;
}

export const plainView = (base = "USD"): MoneyView => ({
  target: base, base, rates: {}, ratesUpdatedAt: null, ratesUpdatedBy: null, chosen: false,
  mode: "manual", source: null, stale: false, liveUnavailable: false, manualRates: {}, manualUpdatedAt: null,
});

/** Read once per page request (React's cache), however many parts of the page ask. */
export const moneyView = cache(readMoneyView);

async function readMoneyView(ctx: AuthContext): Promise<MoneyView> {
  const [row] = await asSystem((q) => q.query<{ base_currency: string; fx_mode: "live" | "manual"; fx_rates: Record<string, number> | null; fx_updated_at: string | Date | null; fx_updated_by: string | null; display_currency: string | null }>(
    `SELECT o.base_currency, o.fx_mode, o.fx_rates, o.fx_updated_at, o.fx_updated_by, u.display_currency
       FROM organizations o LEFT JOIN users u ON u.id = $2 WHERE o.id = $1`, [ctx.orgId, ctx.userId]));
  if (!row) return plainView();
  const base = row.base_currency;
  const manualRates = Object.fromEntries(Object.entries(row.fx_rates ?? {}).filter(([c, r]) => CODE.test(c) && Number.isFinite(r) && r > 0));
  const manualUpdatedAt = row.fx_updated_at ? new Date(row.fx_updated_at).toISOString() : null;
  let rates = manualRates;
  let ratesUpdatedAt = manualUpdatedAt;
  let ratesUpdatedBy = row.fx_updated_by;
  let source: MoneyView["source"] = null;
  let stale = false;
  let liveUnavailable = false;
  if (row.fx_mode === "live") {
    const live = await liveRates();
    const derived = live.rates ? ratesIn(base, live.rates.perUsd) : {};
    if (live.rates && Object.keys(derived).length) {
      rates = derived;
      ratesUpdatedAt = live.rates.publishedAt;
      ratesUpdatedBy = live.rates.source;
      source = { name: live.rates.source, url: live.rates.sourceUrl };
      stale = live.stale;
    } else {
      liveUnavailable = true;
    }
  }
  const wanted = row.display_currency;
  // A chosen currency that no longer has a rate falls back to the workspace currency rather than showing nothing.
  const usable = wanted && (wanted === base || rates[wanted]) ? wanted : null;
  return {
    target: usable ?? base, base, rates, chosen: Boolean(usable), ratesUpdatedAt, ratesUpdatedBy,
    mode: row.fx_mode, source, stale, liveUnavailable, manualRates, manualUpdatedAt,
  };
}

/** `amount` in `from`, expressed in the view's target currency; null when there is no rate for either side. */
export function convert(view: MoneyView, amount: number, from: string, to = view.target): number | null {
  if (from === to) return amount;
  const inBase = from === view.base ? amount : view.rates[from] ? amount * view.rates[from]! : null;
  if (inBase === null) return null;
  const out = to === view.base ? inBase : view.rates[to] ? inBase / view.rates[to]! : null;
  return out === null ? null : Math.round(out * 100) / 100;
}

/** The currency of a deal's value: its own, else its budget's, else the workspace currency. */
export const dealCurrency = (view: MoneyView, deal: { amountCurrency?: string | null; budgetCurrency: string | null }) => deal.amountCurrency || deal.budgetCurrency || view.base;

export interface Total {
  amount: number; currency: string; counted: number; skipped: Array<{ currency: string; count: number }>;
  /** How many of the counted amounts were converted from another currency. Undefined: not known, assume some were. */
  converted?: number;
}

/** Adds amounts in the target currency. Amounts with no rate are left out and listed, never added as if they were the same currency. */
export function totalOf(view: MoneyView, items: Array<{ amount: number | null; currency: string }>): Total {
  let amount = 0;
  let counted = 0;
  let converted = 0;
  const skipped = new Map<string, number>();
  for (const item of items) {
    if (item.amount === null) continue;
    const value = convert(view, item.amount, item.currency);
    if (value === null) { skipped.set(item.currency, (skipped.get(item.currency) ?? 0) + 1); continue; }
    amount += value;
    counted++;
    if (item.currency !== view.target) converted++;
  }
  return { amount: Math.round(amount * 100) / 100, currency: view.target, counted, converted, skipped: [...skipped].map(([currency, count]) => ({ currency, count })) };
}

export const dealTotal = (view: MoneyView, deals: Array<{ amount: number | null; amountCurrency?: string | null; budgetCurrency: string | null }>) =>
  totalOf(view, deals.map((d) => ({ amount: d.amount, currency: dealCurrency(view, d) })));

export const formatAmount = (amount: number, currency: string) => {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString("en-US")}`;
  }
};

/** "₹7,915,000", or for a converted amount "≈ ₹7,915,000 (USD 94,000)". */
export function showAmount(view: MoneyView, amount: number | null, currency: string): string {
  if (amount === null) return "Unknown";
  if (currency === view.target) return formatAmount(amount, currency);
  const converted = convert(view, amount, currency);
  return converted === null ? formatAmount(amount, currency) : `≈ ${formatAmount(converted, view.target)} (${formatAmount(amount, currency)})`;
}

/** The note under a total: which rates were used, and what was left out. Empty when nothing was converted or left out. */
export function totalNote(view: MoneyView, totals: Total[]): string {
  const skipped = new Map<string, number>();
  for (const t of totals) for (const s of t.skipped) skipped.set(s.currency, (skipped.get(s.currency) ?? 0) + s.count);
  const parts: string[] = [];
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  // The rates line only when something was actually converted.
  if (Object.keys(view.rates).length && view.ratesUpdatedAt && totals.some((t) => (t.converted ?? 1) > 0)) {
    if (view.source) {
      parts.push(`Shown in ${view.target}. Other currencies converted at live rates.`);
      if (view.stale) parts.push("They couldn’t be refreshed since, so they may be out of date.");
    } else {
      parts.push(`Shown in ${view.target}. Other currencies converted at the workspace’s own rates of ${day(view.ratesUpdatedAt)}${view.liveUnavailable ? ", because live rates couldn’t be fetched" : ""}.`);
    }
  }
  if (skipped.size) {
    const how = view.mode === "manual" || view.liveUnavailable ? "An admin can add one in Settings → Currency." : "The live source doesn’t publish one.";
    parts.push(`Not counted: ${[...skipped].map(([c, n]) => `${n} deal${n === 1 ? "" : "s"} in ${c}`).join(", ")}, because no exchange rate to ${view.target} is available. ${how}`);
  }
  return parts.join(" ");
}

// ── Settings ────────────────────────────────────────────────────────────────

export async function setDisplayCurrency(ctx: AuthContext, currency: string | null): Promise<void> {
  if (currency !== null && !CODE.test(currency)) throw new AppError("bad_request", "Choose a three-letter currency code, such as INR or USD.");
  await asSystem((q) => q.query("UPDATE users SET display_currency = $2 WHERE id = $1", [ctx.userId, currency]));
}

export async function setWorkspaceCurrency(ctx: AuthContext, input: { base: string; rates: Record<string, number>; mode?: "live" | "manual" }): Promise<void> {
  requirePermission(ctx, "org.manage");
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces can’t change this.");
  if (!CODE.test(input.base)) throw new AppError("bad_request", "The workspace currency must be a three-letter code, such as INR.");
  const rates: Record<string, number> = {};
  for (const [code, rate] of Object.entries(input.rates)) {
    if (code === input.base) continue;
    if (!CODE.test(code)) throw new AppError("bad_request", `“${code}” is not a currency code.`);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 1_000_000) throw new AppError("bad_request", `The rate for ${code} must be a positive number.`);
    rates[code] = Math.round(rate * 1_000_000) / 1_000_000;
  }
  await asSystem(async (q) => {
    const mode = input.mode ?? "manual";
    await q.query("UPDATE organizations SET base_currency = $2, fx_rates = $3::jsonb, fx_updated_at = now(), fx_updated_by = $4, fx_mode = $5 WHERE id = $1",
      [ctx.orgId, input.base, JSON.stringify(rates), ctx.userName, mode]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "org.currency_updated", entityType: "organization", entityId: ctx.orgId, metadata: { base: input.base, mode, rates } });
  });
}
