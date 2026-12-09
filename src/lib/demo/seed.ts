/** Synthetic CRM records for a demo workspace. All names are fictional. Dates are relative to now. */
import { randomUUID } from "node:crypto";
import type { Queryable } from "../db/client";
import { refreshAllDealIntelligence } from "../intelligence/service";

const DAY = 86_400_000;

export async function seedWorkspace(q: Queryable, organizationId: string, createdBy: string): Promise<void> {
  const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
  const date = (days: number) => at(days).slice(0, 10);
  const nextFebruary = () => {
    const now = new Date();
    return `${now.getUTCMonth() >= 1 ? now.getUTCFullYear() + 1 : now.getUTCFullYear()}-02-28`;
  };
  // Rows are collected with their ids made here, then written a table at a time (see writeRows): one trip per table
  // instead of one per row, which matters when the database is far away.
  const pending: Array<[string, Record<string, unknown>]> = [];
  const insert = async (table: string, row: Record<string, unknown>) => {
    const id = randomUUID();
    pending.push([table, { id, organization_id: organizationId, ...row }]);
    return id;
  };

  const account = async (name: string, industry: string, region: string, employees: number, description: string) =>
    insert("accounts", { name, industry, region, employee_count: employees, description });
  const acme = await account("Acme Manufacturing", "Manufacturing", "India", 1200, "Mid-size manufacturer moving billing and ERP workloads off ageing on-premise servers.");
  const globex = await account("Globex Retail", "Retail", "Singapore", 3400, "Regional retailer consolidating analytics across stores.");
  const initech = await account("Initech Finance", "Financial services", "United Kingdom", 560, "Specialist lender replacing a manual onboarding process.");
  const umbrella = await account("Umbrella Logistics", "Logistics", "United Arab Emirates", 800, "Freight operator exploring reporting improvements.");

  const contact = (account_id: string, full_name: string, title: string, buying_role: string | null) =>
    insert("contacts", { account_id, full_name, title, buying_role, email: `${full_name.toLowerCase().replace(/\s+/g, ".")}@example.com` });
  await contact(acme, "Daniel Reed", "Head of IT", "Champion");
  await contact(acme, "Maria Chen", "Infrastructure Lead", "Technical evaluator");
  await contact(globex, "Elena Petrova", "Director of Analytics", "Champion");
  await contact(globex, "Marcus Lee", "Finance Manager", "Influencer");
  await contact(initech, "Nina Kapoor", "Chief Operating Officer", "Decision-maker");
  await contact(umbrella, "Victor Hale", "Operations Manager", null);

  // Sample deal values are in their budget's currency, or US dollars.
  const deal = (row: Record<string, unknown>) => insert("deals", row.amount == null ? row : { amount_currency: row.budget_currency ?? "USD", ...row });
  const d1 = await deal({ account_id: acme, name: "Acme Cloud Transformation", stage_key: "discovery", amount: 55000, expected_close_date: nextFebruary(), owner_name: "Priya Sharma", stage_entered_at: at(-12), last_customer_activity_at: at(-6) });
  const d2 = await deal({ account_id: globex, name: "Globex Analytics Rollout", stage_key: "proposal", amount: 90000, expected_close_date: date(75), customer_requirements: "Store-level sales dashboards refreshed daily.", pain_points: "Reports take a week to assemble by hand.", decision_maker: "Elena Petrova", budget_amount: 80000, budget_currency: "USD", proposal_sent_at: at(-9), stage_entered_at: at(-34), last_customer_activity_at: at(-18), next_step: "Review proposal feedback", next_step_due: date(-4), owner_name: "Sam Okafor" });
  const d3 = await deal({ account_id: initech, name: "Initech Onboarding Platform", stage_key: "negotiation", amount: 120000, expected_close_date: date(20), budget_amount: 120000, budget_currency: "GBP", decision_maker: "Nina Kapoor", customer_requirements: "Automated identity checks and an audit trail.", pain_points: "Onboarding a customer takes nine days.", next_step: "Finalise contract", next_step_due: date(5), next_meeting_at: at(4), stage_entered_at: at(-10), last_customer_activity_at: at(-3), owner_name: "Priya Sharma" });
  const d4 = await deal({ account_id: umbrella, name: "Umbrella Reporting Upgrade", stage_key: "qualification", amount: 40000, pain_points: "Weekly reporting is slow.", customer_requirements: "Faster operational reporting.", stage_entered_at: at(-48), last_customer_activity_at: at(-27), owner_name: "Sam Okafor" });

  await insert("activities", { deal_id: d1, kind: "email", summary: "Customer asked for an introductory call about cloud migration.", owner_side: "customer", occurred_at: at(-6) });
  await insert("activities", { deal_id: d2, kind: "email", summary: "Proposal sent to Globex.", owner_side: "vendor", occurred_at: at(-9) });
  await insert("activities", { deal_id: d2, kind: "commitment", summary: "Send a reference architecture to Elena.", owner_side: "vendor", due_date: date(-3), occurred_at: at(-18) });
  await insert("activities", { deal_id: d3, kind: "call", summary: "Walked through contract redlines.", owner_side: "customer", occurred_at: at(-3) });
  await insert("activities", { deal_id: d4, kind: "meeting", summary: "Initial reporting discussion.", owner_side: "customer", occurred_at: at(-27) });

  for (const [oldValue, newValue, when] of [[date(10), date(40), -40], [date(40), date(75), -15]] as const) {
    await insert("deal_history", { deal_id: d2, field: "expected_close_date", old_value: oldValue, new_value: newValue, source: "seed", changed_by: "Sam Okafor", changed_at: at(when) });
  }

  await insert("documents", { account_id: acme, kind: "note", title: "Account note", content: "Daniel mentioned that a previous migration attempt stalled because downtime was not planned." });
  await insert("documents", { account_id: acme, kind: "document", title: "Intro email summary", content: "Acme wants to understand migration options for billing and ERP workloads." });
  await insert("documents", { account_id: acme, kind: "research", title: "Synthetic research note", content: "Fictional press item: Acme announced a second plant and expects higher order volume." });
  // Two upcoming meetings, so the plan → brief → call loop has something to start from.
  const plan = (row: Record<string, unknown>) => insert("meeting_plans", { created_by: createdBy, ...row, attendees: JSON.stringify(row.attendees) });
  const tomorrowAt = (days: number, hour: number) => { const d = new Date(Date.now() + days * DAY); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };
  await plan({
    deal_id: d1, title: "Migration scoping call", scheduled_at: tomorrowAt(2, 9), duration_minutes: 45,
    attendees: [{ name: "Daniel Reed", role: "Head of IT", side: "customer" }, { name: "Maria Chen", role: "Infrastructure Lead", side: "customer" }, { name: "Arjun Mehta", role: "Finance Director", side: "customer" }, { name: "Priya Sharma", role: "Account Executive", side: "vendor" }],
    agenda: "Which workloads move first\nHow downtime will be planned\nBudget and approval process",
    company_notes: "Fictional note: Acme is opening a second plant next year, so order volume will grow.",
  });
  await plan({
    deal_id: d2, title: "Proposal feedback review", scheduled_at: tomorrowAt(5, 11), duration_minutes: 30,
    attendees: [{ name: "Elena Petrova", role: "Director of Analytics", side: "customer" }, { name: "Sam Okafor", role: "Account Executive", side: "vendor" }],
    agenda: "Feedback on the proposal\nReference architecture (overdue)\nAgree a close plan",
  });

  await writeRows(q, pending);
  await q.query("INSERT INTO crm_connections (organization_id, provider, status) VALUES ($1,'simulated','connected') ON CONFLICT DO NOTHING", [organizationId]);

  await refreshAllDealIntelligence(q, organizationId);
}

/**
 * Writes rows in the order they were made (parents before children), one multi-row INSERT for each run of rows of the
 * same table. A column a row leaves out gets the column's DEFAULT, as it would in an INSERT of that row alone.
 * Table and column names come from this file only, never from input.
 */
async function writeRows(q: Queryable, rows: Array<[string, Record<string, unknown>]>): Promise<void> {
  let i = 0;
  while (i < rows.length) {
    const table = rows[i]![0];
    const batch: Record<string, unknown>[] = [];
    while (i < rows.length && rows[i]![0] === table) batch.push(rows[i++]![1]);
    const columns = [...new Set(batch.flatMap((row) => Object.keys(row)))];
    const values: unknown[] = [];
    const tuples = batch.map((row) => `(${columns.map((c) => {
      if (!(c in row)) return "DEFAULT";
      values.push(row[c]);
      return `$${values.length}`;
    }).join(",")})`);
    await q.query(`INSERT INTO ${table} (${columns.join(",")}) VALUES ${tuples.join(",")}`, values);
  }
}

export const SAMPLE_DEAL_NAMES = {
  acme: "Acme Cloud Transformation",
  globex: "Globex Analytics Rollout",
  initech: "Initech Onboarding Platform",
  umbrella: "Umbrella Reporting Upgrade",
} as const;
