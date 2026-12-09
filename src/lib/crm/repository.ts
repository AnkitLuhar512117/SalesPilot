/** Tenant-scoped reads. Every query runs under row-level security through withTenant. */
import type { Queryable } from "../db/client";
import type { DealSnapshot } from "../domain/types";
import { guessIndustry, guessRegion, type Guess } from "./places";

type Row = Record<string, any>;

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export const DEAL_COLUMNS = `d.id, d.account_id, d.name, d.stage_key, d.amount, d.amount_currency, d.budget_amount, d.budget_currency,
  d.expected_close_date::text AS expected_close_date, d.implementation_timeline, d.decision_maker, d.next_step,
  d.next_step_due::text AS next_step_due, d.next_meeting_at, d.competitor, d.customer_requirements, d.pain_points,
  d.procurement_notes, d.proposal_sent_at, d.stage_entered_at, d.last_customer_activity_at, d.version, d.owner_name,
  a.name AS account_name`;

export interface Deal extends DealSnapshot {
  accountName: string;
  ownerName: string | null;
}

export const toDeal = (r: Row): Deal => ({
  id: r.id, accountId: r.account_id, accountName: r.account_name, ownerName: r.owner_name, name: r.name, stage: r.stage_key,
  amount: num(r.amount), amountCurrency: r.amount_currency, budgetAmount: num(r.budget_amount), budgetCurrency: r.budget_currency,
  expectedCloseDate: r.expected_close_date, implementationTimeline: r.implementation_timeline, decisionMaker: r.decision_maker,
  nextStep: r.next_step, nextStepDue: r.next_step_due, nextMeetingAt: iso(r.next_meeting_at), competitor: r.competitor,
  customerRequirements: r.customer_requirements, painPoints: r.pain_points, procurementNotes: r.procurement_notes,
  proposalSentAt: iso(r.proposal_sent_at), stageEnteredAt: iso(r.stage_entered_at)!,
  lastCustomerActivityAt: iso(r.last_customer_activity_at), version: Number(r.version),
});

const DEAL_FROM = "FROM deals d JOIN accounts a ON a.id = d.account_id";

export async function listDeals(q: Queryable, filter: { search?: string; stage?: string; accountId?: string; limit?: number; offset?: number; organizationId?: string } = {}): Promise<Deal[]> {
  const rows = await q.query(
    `SELECT ${DEAL_COLUMNS} ${DEAL_FROM}
      WHERE ($1::text IS NULL OR d.name ILIKE '%' || $1 || '%' OR a.name ILIKE '%' || $1 || '%')
        AND ($2::text IS NULL OR d.stage_key = $2) AND ($3::uuid IS NULL OR d.account_id = $3)
        AND ($6::uuid IS NULL OR d.organization_id = $6)
      ORDER BY a.name, d.name LIMIT $4 OFFSET $5`,
    [filter.search ?? null, filter.stage ?? null, filter.accountId ?? null, Math.min(filter.limit ?? 100, 200), filter.offset ?? 0, filter.organizationId ?? null],
  );
  return rows.map(toDeal);
}

export async function findDeal(q: Queryable, dealId: string, lock = false): Promise<Deal | null> {
  const [row] = await q.query(`SELECT ${DEAL_COLUMNS} ${DEAL_FROM} WHERE d.id = $1${lock ? " FOR UPDATE OF d" : ""}`, [dealId]);
  return row ? toDeal(row) : null;
}

export interface Account {
  id: string; name: string; industry: string | null; region: string | null; website: string | null; employeeCount: number | null; description: string | null; dealCount: number;
  /** When the CRM has no region or industry: a guess, with where it came from. Shown as a guess, never written to the CRM or cited in a brief. */
  regionGuess: Guess | null; industryGuess: Guess | null;
}
export async function listAccounts(q: Queryable, filter: { search?: string; id?: string } = {}): Promise<Account[]> {
  const rows = await q.query<Row>(
    `SELECT a.*, (SELECT count(*) FROM deals d WHERE d.account_id = a.id) AS deal_count,
            (SELECT array_agg(c.email) FROM contacts c WHERE c.account_id = a.id AND c.email IS NOT NULL) AS emails FROM accounts a
      WHERE ($1::text IS NULL OR a.name ILIKE '%' || $1 || '%') AND ($2::uuid IS NULL OR a.id = $2) ORDER BY a.name LIMIT 200`,
    [filter.search ?? null, filter.id ?? null],
  );
  return rows.map((r) => ({
    id: r.id, name: r.name, industry: r.industry, region: r.region, website: r.website, employeeCount: num(r.employee_count), description: r.description, dealCount: Number(r.deal_count),
    regionGuess: r.region ? null : guessRegion({ timeZone: r.time_zone, website: r.website, emails: r.emails ?? [] }),
    industryGuess: r.industry ? null : guessIndustry(r.name),
  }));
}

export interface Contact { id: string; accountId: string; accountName: string; fullName: string; title: string | null; email: string | null; buyingRole: string | null }
export async function listContacts(q: Queryable, filter: { search?: string; accountId?: string } = {}): Promise<Contact[]> {
  const rows = await q.query<Row>(
    `SELECT c.*, a.name AS account_name FROM contacts c JOIN accounts a ON a.id = c.account_id
      WHERE ($1::text IS NULL OR c.full_name ILIKE '%' || $1 || '%' OR a.name ILIKE '%' || $1 || '%')
        AND ($2::uuid IS NULL OR c.account_id = $2) ORDER BY a.name, c.full_name LIMIT 200`,
    [filter.search ?? null, filter.accountId ?? null],
  );
  return rows.map((r) => ({ id: r.id, accountId: r.account_id, accountName: r.account_name, fullName: r.full_name, title: r.title, email: r.email, buyingRole: r.buying_role }));
}

export interface Activity { id: string; dealId: string; kind: string; summary: string; ownerSide: "customer" | "vendor" | null; dueDate: string | null; completedAt: string | null; occurredAt: string }
/** `organizationId` narrows it for callers that run as the system role (row-level security narrows it otherwise). */
export async function listActivities(q: Queryable, dealId?: string, organizationId?: string): Promise<Activity[]> {
  const rows = await q.query<Row>(
    `SELECT id, deal_id, kind, summary, owner_side, due_date::text AS due_date, completed_at, occurred_at FROM activities
      WHERE ($1::uuid IS NULL OR deal_id = $1) AND ($2::uuid IS NULL OR organization_id = $2) ORDER BY occurred_at DESC LIMIT 500`,
    [dealId ?? null, organizationId ?? null],
  );
  return rows.map((r) => ({ id: r.id, dealId: r.deal_id, kind: r.kind, summary: r.summary, ownerSide: r.owner_side, dueDate: r.due_date, completedAt: iso(r.completed_at), occurredAt: iso(r.occurred_at)! }));
}

export interface HistoryEntry { id: string; dealId: string; field: string; oldValue: string | null; newValue: string | null; source: string; proposalId: string | null; changedBy: string; changedAt: string }
export async function listHistory(q: Queryable, dealId?: string, organizationId?: string): Promise<HistoryEntry[]> {
  const rows = await q.query<Row>(
    "SELECT * FROM deal_history WHERE ($1::uuid IS NULL OR deal_id = $1) AND ($2::uuid IS NULL OR organization_id = $2) ORDER BY changed_at DESC LIMIT 500",
    [dealId ?? null, organizationId ?? null],
  );
  return rows.map((r) => ({ id: r.id, dealId: r.deal_id, field: r.field, oldValue: r.old_value, newValue: r.new_value, source: r.source, proposalId: r.proposal_id, changedBy: r.changed_by, changedAt: iso(r.changed_at)! }));
}
