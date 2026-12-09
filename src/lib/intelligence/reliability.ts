/** CRM reliability metrics. Every number is a count over stored data; model confidence is never an input. */
import { requirePermission, type AuthContext } from "../auth/context";
import { withTenant } from "../db/client";
import { listActivities, listDeals, listHistory, type Activity, type Deal, type HistoryEntry } from "../crm/repository";
import { STAGES, stageLabel } from "../policy/engine";
import { currentValue } from "../proposals/generate";
import { lastInteraction, THRESHOLDS } from "./risk";

export const GOVERNED_FIELDS = ["budget_amount", "expected_close_date", "decision_maker", "next_step", "customer_requirements", "pain_points"] as const;

export interface Metric { key: string; label: string; value: number | null; unit: "percent" | "count"; detail: string; formula: string }

export interface ReliabilityInput {
  deals: Deal[];
  activities: Activity[];
  history: HistoryEntry[];
  proposals: Array<{ status: string }>;
  rejectedEvidence: number;
  totalEvidence: number;
  needsReviewChanges: number;
  conflicts: number;
  syncJobs: Array<{ status: string }>;
  accountNames: string[];
  contactEmails: string[];
  now?: Date;
}

const pct = (n: number, d: number) => (d === 0 ? null : Math.round((n / d) * 100));
const duplicates = (values: string[]) => {
  const seen = new Map<string, number>();
  for (const v of values) seen.set(v, (seen.get(v) ?? 0) + 1);
  return [...seen.values()].filter((n) => n > 1).length;
};

export function invalidStages(deals: Deal[]): Array<{ deal: string; reason: string }> {
  return deals.flatMap((d) => {
    const position = STAGES.find((s) => s.key === d.stage)?.position ?? 1;
    if (d.stage === "closed_lost") return [];
    const missing: string[] = [];
    if (position >= 2 && (!d.customerRequirements || !d.painPoints)) missing.push("requirements and pain points");
    if (position >= 3 && (d.budgetAmount === null || !d.decisionMaker)) missing.push("budget and decision-maker");
    return missing.length ? [{ deal: d.name, reason: `In ${stageLabel(d.stage)} without ${missing.join(", ")}.` }] : [];
  });
}

export function computeReliability(input: ReliabilityInput) {
  const now = input.now ?? new Date();
  const open = input.deals.filter((d) => !d.stage.startsWith("closed"));
  let filled = 0;
  let evidenced = 0;
  for (const deal of open) {
    for (const field of GOVERNED_FIELDS) {
      const value = currentValue(deal, field);
      if (!value) continue;
      filled++;
      const latest = input.history.find((h) => h.dealId === deal.id && h.field === field);
      if (latest?.proposalId && latest.newValue === value) evidenced++;
    }
  }
  const total = open.length * GOVERNED_FIELDS.length;
  const fresh = open.filter((d) => {
    const last = lastInteraction(d, input.activities.filter((a) => a.dealId === d.id));
    return last && now.getTime() - new Date(last).getTime() < THRESHOLDS.inactivityDays * 86_400_000;
  }).length;
  const invalid = invalidStages(input.deals);
  const decided = input.proposals.filter((p) => ["applied", "rejected"].includes(p.status)).length;
  const synced = input.syncJobs.filter((j) => j.status === "succeeded").length;

  const completeness = pct(filled, total);
  const coverage = pct(evidenced, filled);
  const freshness = pct(fresh, open.length);
  const integrity = pct(input.deals.length - invalid.length, input.deals.length);
  const parts = [[completeness, 0.35], [coverage, 0.25], [freshness, 0.2], [integrity, 0.2]] as const;
  const known = parts.filter((p) => p[0] !== null);
  const score = known.length ? Math.round(known.reduce((n, [v, w]) => n + v! * w, 0) / known.reduce((n, [, w]) => n + w, 0)) : null;

  const metrics: Metric[] = [
    { key: "completeness", label: "Field completeness", value: completeness, unit: "percent", detail: `${filled} of ${total} governed fields filled on open deals.`, formula: "filled ÷ (open deals × 6 governed fields)" },
    { key: "coverage", label: "Evidence coverage", value: coverage, unit: "percent", detail: `${evidenced} of ${filled} filled fields were written through an approved, evidence-backed proposal.`, formula: "proposal-sourced fields ÷ filled fields" },
    { key: "freshness", label: "Data freshness", value: freshness, unit: "percent", detail: `${fresh} of ${open.length} open deals had an interaction in the last ${THRESHOLDS.inactivityDays} days.`, formula: "recently active ÷ open deals" },
    { key: "integrity", label: "Stage integrity", value: integrity, unit: "percent", detail: `${invalid.length} deals sit in a stage without its prerequisites.`, formula: "valid deals ÷ all deals" },
    { key: "approval", label: "Proposal approval rate", value: pct(input.proposals.filter((p) => p.status === "applied").length, decided), unit: "percent", detail: `${decided} proposals decided.`, formula: "applied ÷ decided" },
    { key: "rejection", label: "Proposal rejection rate", value: pct(input.proposals.filter((p) => p.status === "rejected").length, decided), unit: "percent", detail: `${decided} proposals decided.`, formula: "rejected ÷ decided" },
    { key: "sync", label: "CRM synchronization success", value: pct(synced, input.syncJobs.length), unit: "percent", detail: `${synced} of ${input.syncJobs.length} write-backs confirmed (SalesPilot CRM).`, formula: "succeeded ÷ write-back jobs" },
    { key: "unsupported", label: "Unsupported claims blocked", value: input.rejectedEvidence, unit: "count", detail: `${input.rejectedEvidence} of ${input.totalEvidence} extracted facts were rejected by verification.`, formula: "count of rejected evidence" },
    { key: "review", label: "Changes needing review", value: input.needsReviewChanges, unit: "count", detail: "Proposed changes with ambiguity warnings on open proposals.", formula: "count" },
    { key: "conflicts", label: "Unresolved data conflicts", value: input.conflicts, unit: "count", detail: "CRM values that changed underneath a proposal.", formula: "count of unresolved conflicts" },
    { key: "duplicates", label: "Duplicate records", value: duplicates(input.accountNames.map((n) => n.toLowerCase().replace(/\b(inc|ltd|llc|pvt|limited)\b|[^a-z0-9]/g, ""))) + duplicates(input.contactEmails.map((e) => e.toLowerCase())), unit: "count", detail: "Accounts with the same normalised name and contacts sharing an email.", formula: "count of duplicate groups" },
  ];
  return { score, scoreFormula: "0.35 completeness + 0.25 evidence coverage + 0.20 freshness + 0.20 stage integrity (unavailable parts excluded)", metrics, invalidStages: invalid };
}

export async function reliabilityReport(ctx: AuthContext) {
  requirePermission(ctx, "crm.read");
  return withTenant(ctx.orgId, async (q) => {
    // The counts and short lists come back in one query: each separate one is another trip to the database.
    const [r] = await q.query<{ rejected: string; total: string; needs_review: string; conflicts: string; proposals: string[]; sync_jobs: string[]; account_names: string[]; contact_emails: string[] }>(
      `SELECT (SELECT count(*) FROM evidence_quotes WHERE status = 'rejected') AS rejected,
              (SELECT count(*) FROM evidence_quotes) AS total,
              (SELECT count(*) FROM proposal_changes c JOIN crm_proposals p ON p.id = c.proposal_id WHERE p.status = 'pending' AND c.status = 'needs_review') AS needs_review,
              (SELECT count(*) FROM crm_sync_conflicts WHERE resolved_at IS NULL) AS conflicts,
              (SELECT coalesce(array_agg(status::text), '{}') FROM crm_proposals) AS proposals,
              (SELECT coalesce(array_agg(status::text), '{}') FROM crm_sync_jobs) AS sync_jobs,
              (SELECT coalesce(array_agg(name::text), '{}') FROM accounts) AS account_names,
              (SELECT coalesce(array_agg(email::text), '{}') FROM contacts WHERE email IS NOT NULL) AS contact_emails`);
    return computeReliability({
      deals: await listDeals(q),
      activities: await listActivities(q),
      history: await listHistory(q),
      proposals: r!.proposals.map((status) => ({ status })),
      rejectedEvidence: Number(r!.rejected),
      totalEvidence: Number(r!.total),
      needsReviewChanges: Number(r!.needs_review),
      conflicts: Number(r!.conflicts),
      syncJobs: r!.sync_jobs.map((status) => ({ status })),
      accountNames: r!.account_names,
      contactEmails: r!.contact_emails,
    });
  });
}
