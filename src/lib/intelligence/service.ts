import { requirePermission, type AuthContext } from "../auth/context";
import { withTenant, type Queryable } from "../db/client";
import { findDeal, listActivities, listDeals, listHistory, type Deal } from "../crm/repository";
import { nextBestActions, type NextAction } from "./actions";
import { assessRisks, riskBand, riskScore, type RiskSignal } from "./risk";

/** Persists current risk signals and actions, keeping the first detection date of signals that remain open. */
export async function refreshDealIntelligence(q: Queryable, organizationId: string, dealId: string): Promise<void> {
  const deal = await findDeal(q, dealId);
  if (!deal) return;
  const activities = await listActivities(q, dealId);
  await saveIntelligence(q, organizationId, [deal], activities, await listHistory(q, dealId));
}

/**
 * The same for every deal in a new workspace, reading and writing each kind of record once. Every read names the
 * workspace, because the guest-workspace setup runs as the system role, which row-level security does not narrow.
 */
export async function refreshAllDealIntelligence(q: Queryable, organizationId: string): Promise<void> {
  const deals = await listDeals(q, { limit: 200, organizationId });
  if (!deals.length) return;
  await saveIntelligence(q, organizationId, deals, await listActivities(q, undefined, organizationId), await listHistory(q, undefined, organizationId));
}

async function saveIntelligence(q: Queryable, organizationId: string, deals: Deal[], activities: Awaited<ReturnType<typeof listActivities>>, history: Awaited<ReturnType<typeof listHistory>>) {
  const risks: Array<Record<string, unknown>> = [];
  const actions: Array<Record<string, unknown>> = [];
  for (const deal of deals) {
    const found = assessRisks(deal, activities.filter((a) => a.dealId === deal.id), history.filter((h) => h.dealId === deal.id));
    for (const r of found) risks.push({ deal_id: deal.id, rule_id: r.ruleId, severity: r.severity, explanation: r.explanation, supporting_data: r.supportingData, recommended_action: r.recommendedAction });
    for (const a of nextBestActions(deal, found)) actions.push({ deal_id: deal.id, rule_id: a.ruleId, title: a.title, rationale: a.rationale, priority: a.priority });
  }
  const ids = deals.map((d) => d.id);
  // A fixed number of statements however many deals and rules there are: each one is a trip to the database.
  await q.query(
    `UPDATE risk_signals s SET resolved_at = now()
      WHERE s.deal_id = ANY($1::uuid[]) AND s.resolved_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS k(deal_id uuid, rule_id text) WHERE k.deal_id = s.deal_id AND k.rule_id = s.rule_id)`,
    [ids, JSON.stringify(risks)],
  );
  if (risks.length) {
    await q.query(
      `INSERT INTO risk_signals (organization_id, deal_id, rule_id, severity, explanation, supporting_data, recommended_action)
       SELECT $1, r.deal_id, r.rule_id, r.severity, r.explanation, r.supporting_data, r.recommended_action
         FROM jsonb_to_recordset($2::jsonb) AS r(deal_id uuid, rule_id text, severity text, explanation text, supporting_data jsonb, recommended_action text)
       ON CONFLICT (organization_id, deal_id, rule_id) WHERE resolved_at IS NULL
       DO UPDATE SET severity = EXCLUDED.severity, explanation = EXCLUDED.explanation, supporting_data = EXCLUDED.supporting_data`,
      [organizationId, JSON.stringify(risks)],
    );
  }
  await q.query("DELETE FROM next_best_actions WHERE deal_id = ANY($1::uuid[])", [ids]);
  if (actions.length) {
    await q.query(
      `INSERT INTO next_best_actions (organization_id, deal_id, rule_id, title, rationale, priority)
       SELECT $1, a.deal_id, a.rule_id, a.title, a.rationale, a.priority
         FROM jsonb_to_recordset($2::jsonb) AS a(deal_id uuid, rule_id text, title text, rationale text, priority integer)`,
      [organizationId, JSON.stringify(actions)],
    );
  }
}

export interface DealHealth {
  deal: Deal;
  risks: Array<RiskSignal & { detectedAt: string }>;
  actions: NextAction[];
  score: number;
  band: ReturnType<typeof riskBand>;
}

/** Computed live (time-based rules change without any write), with detection dates from the stored signals. */
export async function dealHealth(ctx: AuthContext, dealId?: string): Promise<DealHealth[]> {
  requirePermission(ctx, "crm.read");
  return withTenant(ctx.orgId, async (q) => {
    const deals = dealId ? [await findDeal(q, dealId)].filter((d): d is Deal => d !== null) : await listDeals(q);
    const activities = await listActivities(q, dealId);
    const history = await listHistory(q, dealId);
    const stored = await q.query<{ deal_id: string; rule_id: string; detected_at: string }>("SELECT deal_id, rule_id, detected_at FROM risk_signals WHERE resolved_at IS NULL");
    const detected = new Map(stored.map((s) => [`${s.deal_id}:${s.rule_id}`, new Date(s.detected_at).toISOString()]));
    // A meeting planned in SalesPilot counts as the next meeting, even before the CRM field is updated.
    const planned = new Set((await q.query<{ deal_id: string }>("SELECT DISTINCT deal_id FROM meeting_plans WHERE status = 'planned' AND scheduled_at > now()")).map((r) => r.deal_id));
    const now = new Date();
    return deals
      .map((deal) => {
        const own = activities.filter((a) => a.dealId === deal.id);
        const risks = assessRisks(deal, own, history, now).filter((r) => !(r.ruleId === "R02" && planned.has(deal.id)));
        const score = riskScore(risks);
        return {
          deal, score, band: riskBand(score), actions: nextBestActions(deal, risks, now),
          risks: risks.map((r) => ({ ...r, detectedAt: detected.get(`${deal.id}:${r.ruleId}`) ?? now.toISOString() })),
        };
      })
      .sort((a, b) => b.score - a.score);
  });
}
