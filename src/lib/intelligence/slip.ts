/**
 * Which deals may slip, and why. A rule-based outlook from the CRM records: every reason names the data that
 * triggered it. It is not a statistical forecast and no model produces or adjusts it.
 */
import { requirePermission, type AuthContext } from "../auth/context";
import { withTenant } from "../db/client";
import { listActivities, listDeals, listHistory, type Deal } from "../crm/repository";
import { convert, moneyView, totalNote, type MoneyView } from "../money/fx";
import { STAGES, stageLabel } from "../policy/engine";
import { assessRisks, type RiskSignal } from "./risk";

export type Outlook = "likely_to_slip" | "at_risk" | "on_track" | "no_close_date";

export interface SlipReason {
  id: string;
  title: string;
  detail: string;
  weight: number;
  action: string;
}

export interface SlipDeal {
  dealId: string;
  dealName: string;
  accountName: string;
  owner: string | null;
  stage: string;
  /** In the report's currency (see SlipReport.money); null when unknown or when there is no rate to convert it. */
  amount: number | null;
  /** As recorded on the deal, in `currency`. */
  originalAmount: number | null;
  /** The deal's own currency; null means the workspace currency. */
  currency: string | null;
  expectedCloseDate: string | null;
  daysToClose: number | null;
  outlook: Outlook;
  score: number;
  reasons: SlipReason[];
  nextMeeting: { at: string; source: "crm" | "plan" } | null;
}

export const SLIP_THRESHOLDS = { likely: 45, atRisk: 20, nearCloseDays: 30, proposalWaitDays: 2 };

const DAY = 86_400_000;
const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY);

export interface SlipInputs {
  deal: Deal;
  risks: RiskSignal[];
  plannedMeetingAt: string | null;
  pendingProposalSince: string | null;
}

export function slipOutlook({ deal, risks, plannedMeetingAt, pendingProposalSince }: SlipInputs, now = new Date()): SlipDeal {
  const position = STAGES.find((s) => s.key === deal.stage)?.position ?? 1;
  const today = new Date(now.toISOString().slice(0, 10));
  const daysToClose = deal.expectedCloseDate ? daysBetween(today, new Date(deal.expectedCloseDate)) : null;
  const has = (id: string) => risks.find((r) => r.ruleId === id);
  const reasons: SlipReason[] = [];
  const add = (id: string, weight: number, title: string, detail: string, action: string) => reasons.push({ id, weight, title, detail, action });

  if (daysToClose !== null && daysToClose < 0) {
    add("C1", 50, "Close date has passed", `The expected close date ${deal.expectedCloseDate} was ${-daysToClose} days ago and the deal is still open.`, "Agree a realistic close date with the customer.");
  } else if (daysToClose !== null && daysToClose <= SLIP_THRESHOLDS.nearCloseDays && position <= 2) {
    add("C2", 30, "Closing soon but still early", `It is due to close in ${daysToClose} days but is only at ${stageLabel(deal.stage)}.`, "Confirm the timeline or move the close date.");
  }
  if (daysToClose === null) add("C12", 15, "No close date", "No expected close date is recorded, so this deal cannot be planned or forecast.", "Ask the customer when they expect to decide.");
  const moved = has("R07");
  if (moved) add("C3", 20, "Close date keeps moving", moved.explanation, "Agree a dated mutual close plan.");
  const quiet = has("R01");
  if (quiet) add("C4", 20, "Customer has gone quiet", quiet.explanation, "Contact the customer and re-confirm priorities.");
  if (has("R04")) add("C5", position >= 2 ? 15 : 8, "No decision-maker on record", "Nobody who can approve the purchase is recorded.", "Find out who signs, and meet them.");
  if (has("R05")) add("C6", position >= 3 ? 15 : 8, "Budget not confirmed", "No customer-confirmed budget is recorded.", "Ask the customer to confirm the budget.");
  const overdue = has("R09") ?? has("R03");
  if (overdue) add("C7", 15, overdue.ruleId === "R09" ? "A promise is overdue" : "Next step is overdue", overdue.explanation, "Fulfil it or agree a new date.");
  const stalled = has("R08");
  if (stalled) add("C8", 12, "Stuck in one stage", stalled.explanation, "Agree what unblocks the next stage.");
  const crmMeeting = deal.nextMeetingAt && new Date(deal.nextMeetingAt) > now ? deal.nextMeetingAt : null;
  const planMeeting = plannedMeetingAt && new Date(plannedMeetingAt) > now ? plannedMeetingAt : null;
  if (!crmMeeting && !planMeeting) add("C9", 10, "No next meeting booked", "There is no future meeting on the record or in SalesPilot’s planner.", "Book the next meeting.");
  if (deal.competitor) add("C10", 5, "Competitor in play", `Competitor recorded: ${deal.competitor}.`, "Prepare a clear comparison for the next call.");
  if (pendingProposalSince && daysBetween(new Date(pendingProposalSince), now) >= SLIP_THRESHOLDS.proposalWaitDays) {
    add("C11", 5, "CRM update waiting for approval", `A proposed update has waited ${daysBetween(new Date(pendingProposalSince), now)} days, so the record may be out of date.`, "Review the pending proposal.");
  }

  reasons.sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
  const score = Math.min(100, reasons.reduce((n, r) => n + r.weight, 0));
  const outlook: Outlook = daysToClose === null ? "no_close_date" : score >= SLIP_THRESHOLDS.likely ? "likely_to_slip" : score >= SLIP_THRESHOLDS.atRisk ? "at_risk" : "on_track";
  const nextAt = [crmMeeting && { at: crmMeeting, source: "crm" as const }, planMeeting && { at: planMeeting, source: "plan" as const }]
    .filter((x): x is { at: string; source: "crm" | "plan" } => Boolean(x)).sort((a, b) => a.at.localeCompare(b.at))[0] ?? null;
  return {
    dealId: deal.id, dealName: deal.name, accountName: deal.accountName, owner: deal.ownerName, stage: deal.stage, amount: deal.amount, originalAmount: deal.amount, currency: deal.amountCurrency || deal.budgetCurrency,
    expectedCloseDate: deal.expectedCloseDate, daysToClose, outlook, score, reasons, nextMeeting: nextAt,
  };
}

/** Likely to slip, at risk, or undated with enough warning signs to count as at risk. */
export const needsAttention = (d: SlipDeal) => d.outlook === "likely_to_slip" || d.outlook === "at_risk" || (d.outlook === "no_close_date" && d.score >= SLIP_THRESHOLDS.atRisk);

export interface SlipReport {
  generatedAt: string;
  windowDays: number | null;
  deals: SlipDeal[];
  totals: Record<Outlook, { count: number; amount: number }>;
  topReasons: Array<{ id: string; title: string; deals: number; amount: number }>;
  byOwner: Array<{ owner: string; likely: number; atRisk: number; amountAtRisk: number }>;
  /** Which currency the amounts are in, and a note on conversion or on deals left out of the totals. */
  money: { currency: string; base: string; note: string };
}

/** Open deals closing within the window (overdue ones included), ranked by slip score. */
export function buildSlipReport(raw: SlipDeal[], windowDays: number | null, now = new Date(), fx?: MoneyView): SlipReport {
  // Every amount in one currency before anything is added: a deal with no rate counts as a deal but adds no value.
  const items = fx ? raw.map((d) => ({ ...d, amount: d.originalAmount === null ? null : convert(fx, d.originalAmount, d.currency || fx.base) })) : raw;
  const left = fx ? raw.filter((d, i) => d.originalAmount !== null && items[i]!.amount === null) : [];
  const inWindow = items.filter((d) => windowDays === null || d.daysToClose === null || d.daysToClose <= windowDays);
  const totals = Object.fromEntries((["likely_to_slip", "at_risk", "on_track", "no_close_date"] as Outlook[]).map((o) => {
    const list = inWindow.filter((d) => d.outlook === o);
    return [o, { count: list.length, amount: list.reduce((n, d) => n + (d.amount ?? 0), 0) }];
  })) as SlipReport["totals"];
  const risky = inWindow.filter(needsAttention);
  const reasonMap = new Map<string, { id: string; title: string; deals: number; amount: number }>();
  for (const d of risky) for (const r of d.reasons) {
    const entry = reasonMap.get(r.id) ?? { id: r.id, title: r.title, deals: 0, amount: 0 };
    entry.deals += 1;
    entry.amount += d.amount ?? 0;
    reasonMap.set(r.id, entry);
  }
  const owners = new Map<string, { owner: string; likely: number; atRisk: number; amountAtRisk: number }>();
  for (const d of risky) {
    const key = d.owner ?? "Unassigned";
    const entry = owners.get(key) ?? { owner: key, likely: 0, atRisk: 0, amountAtRisk: 0 };
    if (d.outlook === "likely_to_slip") entry.likely += 1; else entry.atRisk += 1;
    entry.amountAtRisk += d.amount ?? 0;
    owners.set(key, entry);
  }
  const rank: Record<Outlook, number> = { likely_to_slip: 0, at_risk: 1, no_close_date: 2, on_track: 3 };
  return {
    generatedAt: now.toISOString(),
    windowDays,
    deals: inWindow.sort((a, b) => rank[a.outlook] - rank[b.outlook] || b.score - a.score || (b.amount ?? 0) - (a.amount ?? 0)),
    totals,
    topReasons: [...reasonMap.values()].sort((a, b) => b.deals - a.deals || b.amount - a.amount),
    byOwner: [...owners.values()].sort((a, b) => b.likely - a.likely || b.amountAtRisk - a.amountAtRisk),
    money: fx
      ? { currency: fx.target, base: fx.base, note: totalNote(fx, [{ amount: 0, currency: fx.target, counted: 0, converted: raw.filter((d, i) => d.originalAmount !== null && (d.currency || fx.base) !== fx.target && items[i]!.amount !== null).length, skipped: [...new Set(left.map((d) => d.currency || fx.base))].map((c) => ({ currency: c, count: left.filter((d) => (d.currency || fx.base) === c).length })) }]) }
      : { currency: "USD", base: "USD", note: "" },
  };
}

export async function slipReport(ctx: AuthContext, windowDays: number | null = 90): Promise<SlipReport> {
  requirePermission(ctx, "pipeline.oversee");
  const now = new Date();
  const fx = await moneyView(ctx);
  const items = await withTenant(ctx.orgId, async (q) => {
    const deals = (await listDeals(q, { limit: 500 })).filter((d) => !d.stage.startsWith("closed"));
    const activities = await listActivities(q);
    const history = await listHistory(q);
    const plans = await q.query<{ deal_id: string; at: string }>(
      "SELECT deal_id, min(scheduled_at) AS at FROM meeting_plans WHERE status = 'planned' AND scheduled_at > now() GROUP BY deal_id");
    const pending = await q.query<{ deal_id: string; since: string }>(
      "SELECT deal_id, min(created_at) AS since FROM crm_proposals WHERE status = 'pending' GROUP BY deal_id");
    const planned = new Map(plans.map((p) => [p.deal_id, new Date(p.at).toISOString()]));
    const waiting = new Map(pending.map((p) => [p.deal_id, new Date(p.since).toISOString()]));
    return deals.map((deal) => slipOutlook({
      deal, risks: assessRisks(deal, activities.filter((a) => a.dealId === deal.id), history, now),
      plannedMeetingAt: planned.get(deal.id) ?? null, pendingProposalSince: waiting.get(deal.id) ?? null,
    }, now));
  });
  return buildSlipReport(items, windowDays, now, fx);
}
