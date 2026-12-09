/** The meeting loop: plan → brief → meeting held (transcript) → proposal → approval → draft of the next meeting → book it. */
import { actor, recordAudit } from "../audit/service";
import { requirePermission, type AuthContext } from "../auth/context";
import { withTenant, type Queryable } from "../db/client";
import { findDeal, listAccounts } from "../crm/repository";
import type { Engine } from "../domain/types";
import { AppError } from "../errors";
import { clip, sanitizeText } from "../guardrails/input-sanitizer";
import { detectInjection } from "../guardrails/injection-detector";
import { generateBrief, type BriefResult, type PlanContext } from "../intelligence/prep";
import { buildIcs, calendarAvailable, cancelEvent, createEvent, inviteDescription, updateEvent, type EventInput } from "../integrations/google-calendar";
import { enforce } from "../ratelimit/service";
import { mailAttendees, type MailResult } from "./meeting-mail";

type Row = Record<string, any>;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const clean = (v: string | null | undefined, max: number) => (v?.trim() ? clip(sanitizeText(v.trim()).text, max) : null);
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

export interface Attendee { name: string; role: string | null; side: "customer" | "vendor"; email: string | null }
export interface ClientContext { goals: string | null; investment: string | null; other: string | null }
export type PlanStatus = "draft" | "planned" | "held" | "cancelled";

export interface PlanInput {
  dealId?: string;
  /** Instead of dealId: a company that is not in the CRM yet. Creating it is the person's explicit choice. */
  newCompany?: { accountName: string; dealName: string; industry?: string; website?: string };
  /** Set when the person has seen the "a similar company already exists" warning and confirmed this is a different one. */
  confirmNewCompany?: boolean;
  title: string;
  scheduledAt: string;
  durationMinutes?: number;
  attendees: Array<{ name: string; role?: string; side: "customer" | "vendor"; email?: string }>;
  agenda?: string;
  /** Why the meeting is held, in a sentence or two: what the invitation says. */
  purpose?: string;
  /** Free-form notes; kept for older clients. New forms use clientContext. */
  companyNotes?: string;
  clientContext?: { goals?: string; investment?: string; other?: string };
  /** The client's time zone (IANA name). Kept on the company, so the next meetings use it too. */
  clientTimeZone?: string;
}

/** An IANA time zone name this runtime knows, or null for empty. Anything else is refused, never guessed. */
export function cleanTimeZone(v: string | null | undefined): string | null {
  const zone = v?.trim();
  if (!zone) return null;
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    throw new AppError("bad_request", "That time zone is not recognised.");
  }
}

export interface PlanSummary {
  id: string; dealId: string; dealName: string; accountId: string; accountName: string; title: string; scheduledAt: string; durationMinutes: number;
  status: PlanStatus; attendees: Attendee[]; hasBrief: boolean; briefEngine: Engine | null; briefGeneratedAt: string | null;
  meetingId: string | null; proposalId: string | null; proposalStatus: string | null; createdBy: string;
  meetLink: string | null; calendarLink: string | null; invitesSentAt: string | null; bookedByName: string | null; sourceMeetingId: string | null;
  /** Set when the meeting was moved: the time before the last move, how many moves, and the reason given for the last move or the cancellation. */
  previousScheduledAt: string | null; rescheduleCount: number; changeReason: string | null; cancelledAt: string | null;
  /** The client company's time zone, when someone has set it. */
  clientTimeZone: string | null;
}

export interface Plan extends PlanSummary {
  agenda: string | null; purpose: string | null; companyNotes: string | null; companyNotesFlagged: boolean; clientContext: ClientContext; brief: BriefResult | null; calendarEventId: string | null;
}

const SELECT = `SELECT p.*, d.name AS deal_name, a.id AS account_id, a.name AS account_name, a.time_zone AS account_time_zone, cp.id AS proposal_id, cp.status AS proposal_status
  FROM meeting_plans p JOIN deals d ON d.id = p.deal_id JOIN accounts a ON a.id = d.account_id
  LEFT JOIN transcripts t ON t.meeting_id = p.meeting_id LEFT JOIN crm_proposals cp ON cp.transcript_id = t.id`;

const toAttendees = (v: unknown): Attendee[] => (Array.isArray(v) ? v : []).map((a: Row) => ({ name: a.name, role: a.role ?? null, side: a.side, email: a.email ?? null }));

const toSummary = (r: Row): PlanSummary => ({
  id: r.id, dealId: r.deal_id, dealName: r.deal_name, accountId: r.account_id, accountName: r.account_name, title: r.title, scheduledAt: iso(r.scheduled_at)!,
  durationMinutes: Number(r.duration_minutes), status: r.status, attendees: toAttendees(r.attendees), hasBrief: r.brief !== null,
  briefEngine: r.brief_engine, briefGeneratedAt: iso(r.brief_generated_at), meetingId: r.meeting_id, proposalId: r.proposal_id, proposalStatus: r.proposal_status,
  createdBy: r.created_by, meetLink: r.meet_link, calendarLink: r.calendar_link, invitesSentAt: iso(r.invites_sent_at), bookedByName: r.booked_by_name, sourceMeetingId: r.source_meeting_id,
  previousScheduledAt: iso(r.previous_scheduled_at), rescheduleCount: Number(r.reschedule_count ?? 0), changeReason: r.change_reason ?? null, cancelledAt: iso(r.cancelled_at),
  clientTimeZone: r.account_time_zone ?? null,
});

const toPlan = (r: Row): Plan => ({
  ...toSummary(r), agenda: r.agenda, purpose: r.purpose ?? null, companyNotes: r.company_notes, companyNotesFlagged: r.company_notes_flagged,
  clientContext: { goals: r.client_context?.goals ?? null, investment: r.client_context?.investment ?? null, other: r.client_context?.other ?? null },
  brief: r.brief, calendarEventId: r.calendar_event_id,
});

async function loadPlan(q: Queryable, planId: string, lock = false): Promise<Plan | null> {
  if (lock) await q.query("SELECT id FROM meeting_plans WHERE id = $1 FOR UPDATE", [planId]);
  const [row] = await q.query<Row>(`${SELECT} WHERE p.id = $1`, [planId]);
  return row ? toPlan(row) : null;
}

function cleanAttendees(list: PlanInput["attendees"]): Attendee[] {
  const seen = new Set<string>();
  const out: Attendee[] = [];
  for (const a of list) {
    const name = clean(a.name, 80);
    if (!name) continue;
    const email = a.email?.trim().toLowerCase() || null;
    if (email && !EMAIL.test(email)) throw new AppError("bad_request", `“${email}” is not a valid email address for ${name}.`);
    const key = email ?? `${a.side}:${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, role: clean(a.role, 80), side: a.side, email });
  }
  return out.slice(0, 20);
}

function cleanContext(c: PlanInput["clientContext"]): ClientContext {
  return { goals: clean(c?.goals, 2000), investment: clean(c?.investment, 2000), other: clean(c?.other, 4000) };
}

const contextText = (c: ClientContext, notes: string | null) => [c.goals, c.investment, c.other, notes].filter(Boolean).join("\n");

/** Company names compared without case, punctuation or legal suffixes ("Acme Manufacturing Pvt. Ltd." ≈ "acme manufacturing"). */
export function normaliseCompany(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(inc|incorporated|ltd|limited|llc|llp|plc|pvt|private|corp|corporation|co|company|gmbh|ag|sa|bv|the)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.9;
  const grams = (s: string) => new Set(Array.from({ length: Math.max(1, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const x = grams(a);
  const y = grams(b);
  let common = 0;
  for (const g of x) if (y.has(g)) common++;
  return (2 * common) / (x.size + y.size);
}

/** Existing accounts whose names look like the one typed, so a new company isn't created twice. */
export async function similarAccounts(ctx: AuthContext, name: string): Promise<Array<{ id: string; name: string; score: number; deals: Array<{ id: string; name: string; stage: string }> }>> {
  requirePermission(ctx, "crm.read");
  const target = normaliseCompany(name);
  if (target.length < 2) return [];
  return withTenant(ctx.orgId, async (q) => {
    const accounts = await listAccounts(q, {});
    const matches = accounts.map((a) => ({ id: a.id, name: a.name, score: similarity(target, normaliseCompany(a.name)) })).filter((m) => m.score >= 0.6)
      .sort((a, b) => b.score - a.score).slice(0, 5);
    const out = [];
    for (const m of matches) {
      const deals = await q.query<{ id: string; name: string; stage_key: string }>("SELECT id, name, stage_key FROM deals WHERE account_id = $1 ORDER BY created_at DESC", [m.id]);
      out.push({ ...m, score: Math.round(m.score * 100) / 100, deals: deals.map((d) => ({ id: d.id, name: d.name, stage: d.stage_key })) });
    }
    return out;
  });
}

export type NewCompany = NonNullable<PlanInput["newCompany"]>;

/** Refuses a new company whose name matches one already in the CRM, unless the person confirmed it is a different one. */
async function refuseDuplicate(ctx: AuthContext, company: NewCompany, confirmed: boolean | undefined) {
  if (confirmed) return;
  const similar = await similarAccounts(ctx, company.accountName);
  const exact = similar.find((s) => s.score >= 0.9);
  if (exact) {
    throw new AppError("conflict", `${exact.name} is already in the CRM. Pick it as an existing deal, or confirm this is a different company.`,
      similar.map((s) => `${s.name}${s.deals.length ? ` (${s.deals.map((d) => d.name).join(", ")})` : ""}`));
  }
}

/** Creates the account, a deal in Discovery and its customer contacts. Runs inside the caller's tenant transaction. */
async function insertCompany(q: Queryable, ctx: AuthContext, company: NewCompany, customers: Attendee[], from: string): Promise<string> {
  const [account] = await q.query<{ id: string }>(
    "INSERT INTO accounts (organization_id, name, industry, website) VALUES ($1,$2,$3,$4) RETURNING id",
    [ctx.orgId, clean(company.accountName, 120), clean(company.industry, 80), clean(company.website, 200)],
  );
  const [deal] = await q.query<{ id: string }>(
    "INSERT INTO deals (organization_id, account_id, name, stage_key, owner_name) VALUES ($1,$2,$3,'discovery',$4) RETURNING id",
    [ctx.orgId, account!.id, clean(company.dealName, 120), ctx.userName],
  );
  for (const a of customers) {
    await q.query("INSERT INTO contacts (organization_id, account_id, full_name, title, email) VALUES ($1,$2,$3,$4,$5)", [ctx.orgId, account!.id, a.name, a.role, a.email]);
  }
  await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "crm.deal_created", entityType: "deal", entityId: deal!.id, metadata: { from } });
  return deal!.id;
}

/**
 * A company that is not in the CRM yet, created when a transcript is added for it. The person chose this explicitly.
 * `people` are the customer-side speakers read from the transcript's labels ("Tara Fernandes (Director of Retail Operations):"); they become its contacts.
 */
export async function createCompany(ctx: AuthContext, company: NewCompany, confirmed?: boolean, people: Array<{ name: string; role?: string }> = []): Promise<{ dealId: string; contacts: number }> {
  requirePermission(ctx, "transcript.process");
  await refuseDuplicate(ctx, company, confirmed);
  const customers = cleanAttendees(people.map((p) => ({ name: p.name, role: p.role, side: "customer" as const })));
  return withTenant(ctx.orgId, async (q) => ({ dealId: await insertCompany(q, ctx, company, customers, "transcript"), contacts: customers.length }));
}

export async function createPlan(ctx: AuthContext, input: PlanInput): Promise<{ planId: string; dealId: string }> {
  requirePermission(ctx, "transcript.process");
  if (!input.dealId === !input.newCompany) throw new AppError("bad_request", "Choose an existing deal or describe a new company, not both.");
  const scheduledAt = new Date(input.scheduledAt);
  if (Number.isNaN(scheduledAt.getTime())) throw new AppError("bad_request", "The meeting time is invalid.");
  const attendees = cleanAttendees(input.attendees);
  const notes = clean(input.companyNotes, 4000);
  const context = cleanContext(input.clientContext);
  const clientZone = cleanTimeZone(input.clientTimeZone);
  if (input.newCompany) await refuseDuplicate(ctx, input.newCompany, input.confirmNewCompany);
  return withTenant(ctx.orgId, async (q) => {
    let dealId = input.dealId ?? null;
    if (dealId) {
      if (!(await findDeal(q, dealId))) throw new AppError("not_found", "Deal not found.");
    } else {
      dealId = await insertCompany(q, ctx, input.newCompany!, attendees.filter((x) => x.side === "customer"), "meeting_plan");
    }
    if (clientZone) await q.query("UPDATE accounts SET time_zone = $2 WHERE id = (SELECT account_id FROM deals WHERE id = $1)", [dealId, clientZone]);
    const text = contextText(context, notes);
    const [plan] = await q.query<{ id: string }>(
      `INSERT INTO meeting_plans (organization_id, deal_id, title, scheduled_at, duration_minutes, attendees, agenda, company_notes, company_notes_flagged, client_context, created_by, purpose)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10::jsonb,$11,$12) RETURNING id`,
      [ctx.orgId, dealId, clean(input.title, 140), scheduledAt.toISOString(), input.durationMinutes ?? 30, JSON.stringify(attendees),
       clean(input.agenda, 2000), notes, text ? detectInjection(text).length > 0 : false, JSON.stringify(context), ctx.userId, clean(input.purpose, 300)],
    );
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "plan.created", entityType: "meeting_plan", entityId: plan!.id, metadata: { dealId, attendees: attendees.length, newCompany: Boolean(input.newCompany) } });
    return { planId: plan!.id, dealId: dealId! };
  });
}

export async function listPlans(ctx: AuthContext, filter: { dealId?: string; accountId?: string } = {}): Promise<PlanSummary[]> {
  requirePermission(ctx, "crm.read");
  return withTenant(ctx.orgId, async (q) =>
    (await q.query<Row>(`${SELECT} WHERE ($1::uuid IS NULL OR p.deal_id = $1) AND ($2::uuid IS NULL OR a.id = $2) ORDER BY p.scheduled_at DESC LIMIT 200`,
      [filter.dealId ?? null, filter.accountId ?? null])).map(toSummary));
}

export async function getPlan(ctx: AuthContext, planId: string): Promise<Plan> {
  requirePermission(ctx, "crm.read");
  const plan = await withTenant(ctx.orgId, (q) => loadPlan(q, planId));
  if (!plan) throw new AppError("not_found", "Meeting plan not found.");
  return plan;
}

export const planContext = (plan: Plan): PlanContext => ({
  title: plan.title, scheduledAt: plan.scheduledAt, attendees: plan.attendees, agenda: plan.agenda, companyNotes: plan.companyNotes,
  clientContext: plan.clientContext, sourceMeetingId: plan.sourceMeetingId, planId: plan.id,
});

/** Prepares (or refreshes) the brief for a plan and keeps it with the plan, so it can be read again before the call. */
export async function preparePlan(ctx: AuthContext, planId: string, mode: Engine): Promise<BriefResult> {
  const plan = await getPlan(ctx, planId);
  if (plan.status === "cancelled") throw new AppError("conflict", "This meeting was cancelled.");
  const result = await generateBrief(ctx, plan.dealId, mode, planContext(plan));
  await withTenant(ctx.orgId, async (q) => {
    await q.query("UPDATE meeting_plans SET brief = $2::jsonb, brief_engine = $3, brief_generated_at = now(), updated_at = now() WHERE id = $1",
      [planId, JSON.stringify(result), result.engine]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "plan.prepared", entityType: "meeting_plan", entityId: planId, metadata: { engine: result.engine } });
  });
  return result;
}

export interface PlanUpdate {
  title?: string; scheduledAt?: string; durationMinutes?: number; agenda?: string; purpose?: string;
  attendees?: PlanInput["attendees"]; clientContext?: PlanInput["clientContext"];
  /** A draft becomes a planned meeting when the person confirms it. */
  confirm?: boolean;
  /** When the meeting is booked in Google Calendar: tell attendees about the change. */
  notifyAttendees?: boolean;
  /** The client's time zone, kept on the company. An empty string clears it. */
  clientTimeZone?: string;
}

/** Edits a plan. If it is booked in Google Calendar, the event is moved too, and attendees are told only if the person chose to. */
export async function updatePlan(ctx: AuthContext, planId: string, patch: PlanUpdate): Promise<{ calendarUpdated: boolean }> {
  requirePermission(ctx, "transcript.process");
  const before = await getPlan(ctx, planId);
  if (before.status === "held" || before.status === "cancelled") throw new AppError("conflict", `This meeting is ${before.status} and can't be edited.`);
  const scheduledAt = patch.scheduledAt ? new Date(patch.scheduledAt) : null;
  if (scheduledAt && Number.isNaN(scheduledAt.getTime())) throw new AppError("bad_request", "The meeting time is invalid.");
  const attendees = patch.attendees ? cleanAttendees(patch.attendees) : null;
  const context = patch.clientContext ? cleanContext(patch.clientContext) : null;
  const clientZone = patch.clientTimeZone === undefined ? undefined : cleanTimeZone(patch.clientTimeZone);
  await withTenant(ctx.orgId, async (q) => {
    if (clientZone !== undefined && clientZone !== before.clientTimeZone) await q.query("UPDATE accounts SET time_zone = $2 WHERE id = $1", [before.accountId, clientZone]);
    const text = context ? contextText(context, before.companyNotes) : null;
    await q.query(
      `UPDATE meeting_plans SET title = coalesce($2, title), scheduled_at = coalesce($3, scheduled_at), duration_minutes = coalesce($4, duration_minutes),
         agenda = CASE WHEN $5::boolean THEN $6 ELSE agenda END, attendees = coalesce($7::jsonb, attendees), client_context = coalesce($8::jsonb, client_context),
         company_notes_flagged = CASE WHEN $8::jsonb IS NULL THEN company_notes_flagged ELSE $9 END,
         status = CASE WHEN $10::boolean AND status = 'draft' THEN 'planned' ELSE status END,
         purpose = CASE WHEN $12::boolean THEN $13 ELSE purpose END,
         brief = CASE WHEN $11::boolean THEN NULL ELSE brief END, brief_engine = CASE WHEN $11::boolean THEN NULL ELSE brief_engine END,
         updated_at = now() WHERE id = $1`,
      [planId, clean(patch.title, 140), scheduledAt?.toISOString() ?? null, patch.durationMinutes ?? null, patch.agenda !== undefined, clean(patch.agenda, 2000),
       attendees ? JSON.stringify(attendees) : null, context ? JSON.stringify(context) : null, text ? detectInjection(text).length > 0 : false,
       Boolean(patch.confirm), Boolean(attendees || context || patch.agenda !== undefined), patch.purpose !== undefined, clean(patch.purpose, 300)],
    );
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: patch.confirm && before.status === "draft" ? "plan.confirmed" : "plan.updated", entityType: "meeting_plan", entityId: planId,
      metadata: { moved: Boolean(scheduledAt), attendeesChanged: Boolean(attendees) } });
  });
  if (!before.calendarEventId) return { calendarUpdated: false };
  const after = await getPlan(ctx, planId);
  await updateEvent(ctx, before.calendarEventId, eventInput(ctx, after, Boolean(patch.notifyAttendees)));
  await withTenant(ctx.orgId, (q) => recordAudit(q, ctx.orgId, { ...actor(ctx), action: "calendar.updated", entityType: "meeting_plan", entityId: planId, metadata: { notified: Boolean(patch.notifyAttendees) } }));
  return { calendarUpdated: true };
}

const agendaLines = (plan: Plan) => (plan.agenda ?? "").split(/\n+/).map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim()).filter(Boolean).slice(0, 12);

function eventInput(ctx: AuthContext, plan: Plan, sendInvites: boolean): EventInput {
  return {
    requestId: `${plan.id}`.replace(/-/g, ""), title: plan.title, startsAt: plan.scheduledAt, durationMinutes: plan.durationMinutes,
    timeZone: ctx.timeZone ?? "UTC", clientTimeZone: plan.clientTimeZone, agenda: agendaLines(plan), purpose: plan.purpose,
    attendees: plan.attendees.filter((a): a is Attendee & { email: string } => Boolean(a.email)).map((a) => ({ name: a.name, email: a.email })),
    sendInvites,
  };
}

export interface BookingCheck { ready: boolean; problems: string[]; warnings: string[]; invitees: number }

/** What would happen if the person booked now: nothing is sent until they confirm. */
export function bookingCheck(plan: Plan, now = new Date()): BookingCheck {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (plan.status === "held" || plan.status === "cancelled") problems.push(`This meeting is ${plan.status}.`);
  if (new Date(plan.scheduledAt) <= now) problems.push("The meeting time is in the past. Choose a new time first.");
  const withEmail = plan.attendees.filter((a) => a.email);
  const customersWithout = plan.attendees.filter((a) => a.side === "customer" && !a.email);
  if (!plan.attendees.some((a) => a.side === "customer")) warnings.push("No one from the client is on the list.");
  for (const a of customersWithout) warnings.push(`${a.name} has no email address, so they won’t get an invitation.`);
  if (!withEmail.length) problems.push("Add at least one attendee email so there is someone to invite.");
  return { ready: problems.length === 0, problems, warnings, invitees: withEmail.length };
}

/** Books the meeting in the person's own Google Calendar with a Meet link. Invitations go out only if they chose to send them. */
export async function bookPlan(ctx: AuthContext, planId: string, options: { sendInvites: boolean }): Promise<{ meetLink: string | null; calendarLink: string | null; invited: number }> {
  requirePermission(ctx, "transcript.process");
  if (!calendarAvailable()) throw new AppError("conflict", "Google Calendar is not set up on this site. Download the calendar file instead.");
  const plan = await getPlan(ctx, planId);
  if (plan.calendarEventId) throw new AppError("conflict", "This meeting is already in Google Calendar. Edit the plan to move it.");
  const check = bookingCheck(plan);
  if (!check.ready) throw new AppError("bad_request", "This meeting can't be booked yet.", check.problems);
  const booked = await createEvent(ctx, eventInput(ctx, plan, options.sendInvites));
  await withTenant(ctx.orgId, async (q) => {
    await q.query(
      `UPDATE meeting_plans SET calendar_event_id = $2, calendar_link = $3, meet_link = $4, invites_sent_at = CASE WHEN $5::boolean THEN now() ELSE NULL END,
         booked_by_name = $6, status = CASE WHEN status = 'draft' THEN 'planned' ELSE status END, updated_at = now() WHERE id = $1`,
      [planId, booked.eventId, booked.htmlLink, booked.meetLink, options.sendInvites, ctx.userName]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "calendar.booked", entityType: "meeting_plan", entityId: planId,
      metadata: { invited: options.sendInvites ? check.invitees : 0, meet: Boolean(booked.meetLink) } });
  });
  return { meetLink: booked.meetLink, calendarLink: booked.htmlLink, invited: options.sendInvites ? check.invitees : 0 };
}

export async function planIcs(ctx: AuthContext, planId: string): Promise<{ filename: string; body: string }> {
  const plan = await getPlan(ctx, planId);
  const body = buildIcs({
    uid: plan.id, title: plan.title, startsAt: plan.scheduledAt, durationMinutes: plan.durationMinutes, agenda: agendaLines(plan),
    description: inviteDescription({ startsAt: plan.scheduledAt, timeZone: ctx.timeZone ?? "UTC", clientTimeZone: plan.clientTimeZone, agenda: agendaLines(plan), purpose: plan.purpose }),
    attendees: plan.attendees.filter((a): a is Attendee & { email: string } => Boolean(a.email)).map((a) => ({ name: a.name, email: a.email })),
  });
  return { filename: `${plan.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "meeting"}.ics`, body };
}

export interface ChangeResult { calendarUpdated: boolean; mail: MailResult | null }

/** Guests can't email people from a shared sample workspace; everyone else is limited to a few rounds of emails an hour. */
async function mayEmail(ctx: AuthContext, notify: boolean | undefined) {
  if (!notify) return;
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces can’t email attendees. Sign up to send updates.");
  await enforce(`plan-mail:${ctx.userId}`, 20, 3600);
}

/**
 * Moves a planned meeting. If it is booked in Google Calendar, the event moves and Google tells attendees when asked to;
 * otherwise SalesPilot emails them a calendar update, again only when asked to.
 */
export async function reschedulePlan(ctx: AuthContext, planId: string, input: { scheduledAt: string; durationMinutes?: number; reason?: string; notifyAttendees?: boolean }): Promise<ChangeResult> {
  requirePermission(ctx, "transcript.process");
  const before = await getPlan(ctx, planId);
  if (before.status !== "planned" && before.status !== "draft") throw new AppError("conflict", `This meeting is ${before.status} and can't be moved.`);
  const at = new Date(input.scheduledAt);
  if (Number.isNaN(at.getTime())) throw new AppError("bad_request", "The new time is invalid.");
  if (at.getTime() <= Date.now()) throw new AppError("bad_request", "Choose a time in the future.");
  if (at.toISOString() === before.scheduledAt && (input.durationMinutes ?? before.durationMinutes) === before.durationMinutes) throw new AppError("bad_request", "That is the time it already has.");
  const reason = clean(input.reason, 300);
  await mayEmail(ctx, input.notifyAttendees && !before.calendarEventId);
  const sequence = await withTenant(ctx.orgId, async (q) => {
    const [row] = await q.query<{ ics_sequence: number }>(
      `UPDATE meeting_plans SET previous_scheduled_at = scheduled_at, scheduled_at = $2, duration_minutes = coalesce($3, duration_minutes),
         reschedule_count = reschedule_count + 1, change_reason = $4, ics_sequence = ics_sequence + 1, updated_at = now()
       WHERE id = $1 AND status IN ('planned','draft') RETURNING ics_sequence`,
      [planId, at.toISOString(), input.durationMinutes ?? null, reason]);
    if (!row) throw new AppError("conflict", "This meeting can no longer be moved.");
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "plan.rescheduled", entityType: "meeting_plan", entityId: planId,
      metadata: { from: before.scheduledAt, to: at.toISOString(), reason: Boolean(reason), notified: Boolean(input.notifyAttendees) } });
    return Number(row.ics_sequence);
  });
  const after = await getPlan(ctx, planId);
  if (before.calendarEventId) {
    await updateEvent(ctx, before.calendarEventId, eventInput(ctx, after, Boolean(input.notifyAttendees)));
    return { calendarUpdated: true, mail: null };
  }
  const mail = input.notifyAttendees ? await mailAttendees(ctx, after, { kind: "rescheduled", previousAt: before.scheduledAt, reason, sequence }) : null;
  return { calendarUpdated: false, mail };
}

export async function cancelPlan(ctx: AuthContext, planId: string, options: { notifyAttendees?: boolean; reason?: string } = {}): Promise<ChangeResult> {
  requirePermission(ctx, "transcript.process");
  const plan = await getPlan(ctx, planId);
  if (plan.status !== "planned" && plan.status !== "draft") throw new AppError("conflict", "Only an upcoming meeting can be cancelled.");
  const reason = clean(options.reason, 300);
  await mayEmail(ctx, options.notifyAttendees && !plan.calendarEventId);
  if (plan.calendarEventId) await cancelEvent(ctx, plan.calendarEventId, Boolean(options.notifyAttendees));
  const sequence = await withTenant(ctx.orgId, async (q) => {
    const rows = await q.query<{ ics_sequence: number }>(
      "UPDATE meeting_plans SET status = 'cancelled', cancelled_at = now(), change_reason = $2, ics_sequence = ics_sequence + 1, updated_at = now() WHERE id = $1 AND status IN ('planned','draft') RETURNING ics_sequence",
      [planId, reason]);
    if (!rows.length) throw new AppError("conflict", "Only an upcoming meeting can be cancelled.");
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "plan.cancelled", entityType: "meeting_plan", entityId: planId, metadata: { calendar: Boolean(plan.calendarEventId), notified: Boolean(options.notifyAttendees), reason: Boolean(reason) } });
    return Number(rows[0]!.ics_sequence);
  });
  if (plan.calendarEventId || !options.notifyAttendees) return { calendarUpdated: Boolean(plan.calendarEventId), mail: null };
  return { calendarUpdated: false, mail: await mailAttendees(ctx, plan, { kind: "cancelled", reason, sequence }) };
}

/** Used by the transcript pipeline before any analysis: the plan must exist, belong to the deal and not be used yet. */
export async function assertPlanUsable(q: Queryable, planId: string, dealId: string): Promise<void> {
  const [row] = await q.query<{ deal_id: string; status: string; meeting_id: string | null }>("SELECT deal_id, status, meeting_id FROM meeting_plans WHERE id = $1", [planId]);
  if (!row) throw new AppError("not_found", "Meeting plan not found.");
  if (row.deal_id !== dealId) throw new AppError("bad_request", "The meeting plan belongs to a different deal.");
  if (row.status === "cancelled") throw new AppError("conflict", "This meeting plan was cancelled.");
  if (row.status === "held" || row.meeting_id) throw new AppError("conflict", "This meeting plan already has a transcript.");
}

