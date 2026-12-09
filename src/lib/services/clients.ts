/**
 * Client 360: one place per client with everything that happened, in order (the timeline) and grouped by kind
 * (the map). Read-only: built from what is already in this workspace's CRM, plans, meetings and approvals.
 */
import { requirePermission, type AuthContext } from "../auth/context";
import { listAccounts, listContacts, listDeals, listHistory, type Account } from "../crm/repository";
import { withTenant } from "../db/client";
import { AppError } from "../errors";
import { dealHealth } from "../intelligence/service";
import { dealTotal, moneyView, totalNote } from "../money/fx";

type Row = Record<string, any>;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export interface ClientRow {
  id: string; name: string; industry: string | null; dealCount: number; openValue: number; currency: string; valueNote: string | null;
  worstBand: "low" | "medium" | "high" | null; meetingsHeld: number; lastMeetingAt: string | null; nextMeetingAt: string | null;
  pendingApprovals: number; isNew: boolean;
}

const BAND_ORDER = { high: 3, medium: 2, low: 1 } as const;

export async function listClients(ctx: AuthContext, search?: string): Promise<ClientRow[]> {
  requirePermission(ctx, "crm.read");
  // The three reads don't depend on each other, so they run side by side rather than one after another.
  const [health, fx, { accounts, deals, meetings, plans, pending }] = await Promise.all([dealHealth(ctx), moneyView(ctx), withTenant(ctx.orgId, async (q) => ({
    accounts: await listAccounts(q, { search }),
    deals: await listDeals(q, { limit: 200 }),
    meetings: await q.query<Row>(`SELECT d.account_id, count(*)::int AS n, max(m.held_at) AS last FROM meetings m JOIN deals d ON d.id = m.deal_id GROUP BY d.account_id`),
    plans: await q.query<Row>(`SELECT d.account_id, min(p.scheduled_at) AS next FROM meeting_plans p JOIN deals d ON d.id = p.deal_id WHERE p.status IN ('planned','draft') AND p.scheduled_at > now() GROUP BY d.account_id`),
    pending: await q.query<Row>(`SELECT d.account_id, count(*)::int AS n FROM crm_proposals p JOIN deals d ON d.id = p.deal_id WHERE p.status = 'pending' GROUP BY d.account_id`),
  }))]);
  const by = <T>(rows: Row[], key: string, map: (r: Row) => T) => new Map(rows.map((r) => [r.account_id as string, map(r)]));
  const met = by(meetings, "account_id", (r) => ({ n: Number(r.n), last: iso(r.last) }));
  const next = by(plans, "account_id", (r) => iso(r.next));
  const waiting = by(pending, "account_id", (r) => Number(r.n));
  return accounts.map((a) => {
    const own = deals.filter((d) => d.accountId === a.id);
    const open = own.filter((d) => !d.stage.startsWith("closed"));
    const bands = health.filter((h) => h.deal.accountId === a.id && !h.deal.stage.startsWith("closed")).map((h) => h.band as keyof typeof BAND_ORDER);
    const worst = bands.sort((x, y) => (BAND_ORDER[y] ?? 0) - (BAND_ORDER[x] ?? 0))[0] ?? null;
    const value = dealTotal(fx, open);
    return {
      id: a.id, name: a.name, industry: a.industry, dealCount: own.length, openValue: value.amount,
      currency: value.currency, valueNote: totalNote(fx, [value]) || null, worstBand: worst, meetingsHeld: met.get(a.id)?.n ?? 0,
      lastMeetingAt: met.get(a.id)?.last ?? null, nextMeetingAt: next.get(a.id) ?? null, pendingApprovals: waiting.get(a.id) ?? 0,
      isNew: (met.get(a.id)?.n ?? 0) === 0,
    };
  });
}

export type TimelineKind = "plan" | "meeting" | "follow_up" | "proposal" | "approval" | "crm_change" | "document" | "booking";
export interface TimelineEvent { at: string; kind: TimelineKind; title: string; detail: string | null; dealId: string | null; link: string | null; upcoming?: boolean }

export interface MapNode { id: string; label: string; detail: string | null; link: string | null; tone?: "risk" | "ok" | "wait" | null }
export interface MapBranch { key: string; label: string; nodes: MapNode[] }

export interface ClientMap {
  account: Account;
  summary: { deals: number; openValue: number; currency: string; valueNote: string | null; meetingsHeld: number; nextMeetingAt: string | null; pendingApprovals: number; isNew: boolean };
  branches: MapBranch[];
  timeline: TimelineEvent[];
}

const money = (n: number | null, cur: string | null) => (n === null ? null : `${cur ?? ""} ${n.toLocaleString("en-US")}`.trim());

export async function clientMap(ctx: AuthContext, accountId: string): Promise<ClientMap> {
  requirePermission(ctx, "crm.read");
  const health = await dealHealth(ctx);
  const fx = await moneyView(ctx);
  return withTenant(ctx.orgId, async (q) => {
    const [account] = await listAccounts(q, { id: accountId });
    if (!account) throw new AppError("not_found", "Client not found.");
    const deals = await listDeals(q, { accountId, limit: 200 });
    const dealIds = deals.map((d) => d.id);
    const contacts = await listContacts(q, { accountId });
    const meetings = await q.query<Row>(
      `SELECT m.id, m.title, m.held_at, m.deal_id, s.summary, f.subject AS email_subject, f.logged_at, f.updated_at AS email_at
         FROM meetings m JOIN deals d ON d.id = m.deal_id LEFT JOIN transcripts t ON t.meeting_id = m.id
         LEFT JOIN meeting_summaries s ON s.transcript_id = t.id LEFT JOIN follow_up_emails f ON f.transcript_id = t.id
        WHERE d.account_id = $1 ORDER BY m.held_at DESC LIMIT 100`, [accountId]);
    const plans = await q.query<Row>(
      `SELECT p.id, p.title, p.scheduled_at, p.status, p.deal_id, p.meet_link, p.calendar_event_id, p.invites_sent_at, p.created_at, p.source_meeting_id
         FROM meeting_plans p JOIN deals d ON d.id = p.deal_id WHERE d.account_id = $1 ORDER BY p.scheduled_at DESC LIMIT 100`, [accountId]);
    const proposals = await q.query<Row>(
      `SELECT p.id, p.status, p.created_at, p.updated_at, p.deal_id, t.meeting_id, (SELECT count(*)::int FROM proposal_changes c WHERE c.proposal_id = p.id AND c.included) AS changes
         FROM crm_proposals p JOIN deals d ON d.id = p.deal_id JOIN transcripts t ON t.id = p.transcript_id WHERE d.account_id = $1 ORDER BY p.created_at DESC LIMIT 100`, [accountId]);
    const approvals = await q.query<Row>(
      `SELECT a.decision, a.decided_by_name, a.created_at, p.deal_id, t.meeting_id FROM approvals a JOIN crm_proposals p ON p.id = a.proposal_id
         JOIN transcripts t ON t.id = p.transcript_id JOIN deals d ON d.id = p.deal_id WHERE d.account_id = $1 ORDER BY a.created_at DESC LIMIT 100`, [accountId]);
    const documents = await q.query<Row>("SELECT id, kind, title, created_at, injection_flagged FROM documents WHERE account_id = $1 ORDER BY created_at DESC LIMIT 50", [accountId]);
    const promises = dealIds.length ? await q.query<Row>(
      `SELECT e.statement, e.category, e.speaker_name, m.id AS meeting_id, m.held_at FROM evidence_quotes e JOIN transcripts t ON t.id = e.transcript_id
         JOIN meetings m ON m.id = t.meeting_id WHERE m.deal_id = ANY($1::uuid[]) AND e.status = 'verified' AND e.category IN ('vendor_commitment','customer_commitment')
        ORDER BY m.held_at DESC LIMIT 30`, [dealIds]) : [];
    const history = (await Promise.all(dealIds.slice(0, 20).map((id) => listHistory(q, id)))).flat();

    const dealName = new Map(deals.map((d) => [d.id, d.name]));
    const now = Date.now();
    const timeline: TimelineEvent[] = [];
    for (const p of plans) {
      const upcoming = new Date(p.scheduled_at).getTime() > now && (p.status === "planned" || p.status === "draft");
      timeline.push({ at: iso(p.scheduled_at)!, kind: "plan", title: `${p.status === "draft" ? "Draft: " : p.status === "cancelled" ? "Cancelled: " : ""}${p.title}`, detail: dealName.get(p.deal_id) ?? null, dealId: p.deal_id, link: `/app/plans/${p.id}`, upcoming });
      if (p.calendar_event_id) timeline.push({ at: iso(p.invites_sent_at ?? p.created_at)!, kind: "booking", title: `Booked in Google Calendar${p.invites_sent_at ? " and invitations sent" : ""}`, detail: p.title, dealId: p.deal_id, link: `/app/plans/${p.id}` });
    }
    for (const m of meetings) {
      timeline.push({ at: iso(m.held_at)!, kind: "meeting", title: m.title, detail: (m.summary?.executiveSummary as string | undefined)?.slice(0, 240) ?? null, dealId: m.deal_id, link: `/app/meetings/${m.id}` });
      if (m.logged_at) timeline.push({ at: iso(m.logged_at)!, kind: "follow_up", title: "Follow-up sent", detail: m.email_subject, dealId: m.deal_id, link: `/app/meetings/${m.id}` });
    }
    for (const p of proposals) timeline.push({ at: iso(p.created_at)!, kind: "proposal", title: `CRM update proposed (${p.changes} change${p.changes === 1 ? "" : "s"})`, detail: `Status: ${p.status}`, dealId: p.deal_id, link: `/app/meetings/${p.meeting_id}` });
    for (const a of approvals) timeline.push({ at: iso(a.created_at)!, kind: "approval", title: a.decision === "approved" ? `Approved by ${a.decided_by_name}` : `Rejected by ${a.decided_by_name}`, detail: dealName.get(a.deal_id) ?? null, dealId: a.deal_id, link: `/app/meetings/${a.meeting_id}` });
    for (const h of history.filter((x) => x.source !== "seed")) timeline.push({ at: h.changedAt, kind: "crm_change", title: `${h.field.replace(/_/g, " ")} changed`, detail: `${h.oldValue ?? "empty"} → ${h.newValue ?? "empty"}`, dealId: h.dealId, link: `/app/deals/${h.dealId}` });
    for (const d of documents) timeline.push({ at: iso(d.created_at)!, kind: "document", title: `${d.kind === "note" ? "Note" : d.kind === "research" ? "Research" : "Document"} added: ${d.title}`, detail: d.injection_flagged ? "Held back from AI: it contains instructions." : null, dealId: null, link: null });
    timeline.sort((a, b) => b.at.localeCompare(a.at));

    const ownHealth = health.filter((h) => h.deal.accountId === accountId);
    const risks = ownHealth.flatMap((h) => h.risks.map((r) => ({ ...r, deal: h.deal })));
    const branches: MapBranch[] = ([
      { key: "deals", label: "Deals", nodes: deals.map((d) => {
        const h = ownHealth.find((x) => x.deal.id === d.id);
        return { id: d.id, label: d.name, detail: [d.stage.replace(/_/g, " "), money(d.amount, d.amountCurrency || d.budgetCurrency), h ? `${h.band} risk` : null].filter(Boolean).join(" · "), link: `/app/deals/${d.id}`, tone: (h?.band === "high" ? "risk" : h?.band === "low" ? "ok" : null) as MapNode["tone"] };
      }) },
      { key: "meetings", label: "Meetings", nodes: [
        ...plans.filter((p) => (p.status === "planned" || p.status === "draft") && new Date(p.scheduled_at).getTime() > now).map((p) => ({ id: p.id, label: p.title, detail: `${p.status === "draft" ? "Draft · " : "Upcoming · "}${iso(p.scheduled_at)!.slice(0, 10)}`, link: `/app/plans/${p.id}`, tone: "wait" as const })),
        ...meetings.map((m) => ({ id: m.id, label: m.title, detail: `Held ${iso(m.held_at)!.slice(0, 10)}`, link: `/app/meetings/${m.id}`, tone: null })),
      ] },
      { key: "people", label: "People", nodes: contacts.map((c) => ({ id: c.id, label: c.fullName, detail: [c.title, c.buyingRole?.replace(/_/g, " ")].filter(Boolean).join(" · ") || null, link: null, tone: null })) },
      { key: "risks", label: "Risks", nodes: risks.map((r, i) => ({ id: `${r.deal.id}:${r.ruleId}:${i}`, label: r.title, detail: `${r.deal.name} · ${r.severity}`, link: `/app/deals/${r.deal.id}`, tone: "risk" as const })) },
      { key: "approvals", label: "CRM updates", nodes: proposals.map((p) => ({ id: p.id, label: `${p.changes} change${p.changes === 1 ? "" : "s"} · ${p.status}`, detail: `${dealName.get(p.deal_id) ?? ""} · ${iso(p.created_at)!.slice(0, 10)}`, link: `/app/meetings/${p.meeting_id}`, tone: p.status === "pending" ? "wait" as const : p.status === "applied" ? "ok" as const : null })) },
      { key: "promises", label: "Promises", nodes: promises.map((p, i) => ({ id: `${p.meeting_id}:${i}`, label: p.statement, detail: `${p.category === "vendor_commitment" ? "We promised" : "They promised"} · ${iso(p.held_at)!.slice(0, 10)}`, link: `/app/meetings/${p.meeting_id}`, tone: null })) },
      { key: "follow_ups", label: "Follow-ups", nodes: meetings.filter((m) => m.email_subject).map((m) => ({ id: `f:${m.id}`, label: m.email_subject, detail: m.logged_at ? `Sent ${iso(m.logged_at)!.slice(0, 10)}` : "Drafted, not marked as sent", link: `/app/meetings/${m.id}`, tone: m.logged_at ? "ok" as const : "wait" as const })) },
      { key: "documents", label: "Notes & files", nodes: documents.map((d) => ({ id: d.id, label: d.title, detail: `${d.kind}${d.injection_flagged ? " · held back from AI" : ""}`, link: null, tone: d.injection_flagged ? "risk" as const : null })) },
    ] as MapBranch[]).map((b) => ({ ...b, nodes: b.nodes.slice(0, 12) }));

    const open = deals.filter((d) => !d.stage.startsWith("closed"));
    const openValue = dealTotal(fx, open);
    const nextPlan = plans.filter((p) => (p.status === "planned" || p.status === "draft") && new Date(p.scheduled_at).getTime() > now).sort((a, b) => +new Date(a.scheduled_at) - +new Date(b.scheduled_at))[0];
    return {
      account,
      summary: { deals: deals.length, openValue: openValue.amount, currency: openValue.currency, valueNote: totalNote(fx, [openValue]) || null, meetingsHeld: meetings.length, nextMeetingAt: nextPlan ? iso(nextPlan.scheduled_at) : null,
        pendingApprovals: proposals.filter((p) => p.status === "pending").length, isNew: meetings.length === 0 },
      branches, timeline: timeline.slice(0, 200),
    };
  });
}
