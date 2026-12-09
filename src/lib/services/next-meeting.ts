/**
 * After a meeting is debriefed, a draft of the next one is prepared: an agenda built by rules from what is still open
 * (unanswered questions, promises in both directions, gaps in the CRM) and the same people. Nothing is booked or sent:
 * the person reviews the draft, then confirms or books it.
 */
import { actor, recordAudit } from "../audit/service";
import type { AuthContext } from "../auth/context";
import type { Queryable } from "../db/client";
import { findDeal, listContacts } from "../crm/repository";
import type { VerifiedFact } from "../domain/types";
import { parseDate } from "../domain/values";
import { clip } from "../guardrails/input-sanitizer";
import { shortCompany } from "../transcripts/title";
import { withCallDetails, type ContactDetail } from "../transcripts/contacts";

export interface DraftInput {
  dealId: string;
  meetingId: string;
  heldAt: Date;
  /** The planned start, for the time of day: a transcript added before the planned time is held "now", but the next meeting keeps the usual hour. */
  timeOfDay?: Date;
  openQuestions: string[];
  facts: VerifiedFact[];
  /** Attendees of the plan this meeting fulfilled, if any. */
  planAttendees: Array<{ name: string; role: string | null; side: "customer" | "vendor"; email: string | null }> | null;
  customerSpeakers: string[];
  /** Addresses and numbers said in the call: new ones replace old ones, and people the client asked to invite are added. */
  contactDetails?: ContactDetail[];
  /** Our side's people, so someone we asked to bring in is listed on our side. */
  vendorNames?: string[];
}

/** The quote says exactly what was promised; the statement is the fallback when the quote is very long. */
const promise = (f: VerifiedFact) => (f.quote && f.quote.length <= 160 ? `“${f.quote.replace(/^[“"]|[”"]$/g, "")}”` : clip(f.statement, 140));

export function nextAgenda(input: { openQuestions: string[]; facts: VerifiedFact[]; gaps: string[] }): string[] {
  const verified = input.facts.filter((f) => f.status === "verified");
  const lines = ["Recap what we agreed last time"];
  for (const f of verified.filter((x) => x.category === "vendor_commitment").slice(0, 3)) lines.push(`Report back on our promise: ${promise(f)}`);
  for (const f of verified.filter((x) => x.category === "customer_commitment").slice(0, 3)) lines.push(`Check their progress: ${promise(f)}`);
  // "Budget was not identified in this conversation" is a gap, already listed as "Confirm the budget".
  for (const q of input.openQuestions.filter((x) => !/was not identified in this conversation/i.test(x)).slice(0, 3)) lines.push(`Answer: ${clip(q, 140)}`);
  for (const g of input.gaps) lines.push(g);
  lines.push("Agree the next step, an owner and a date");
  return [...new Set(lines)].slice(0, 10);
}

/**
 * The drafted meeting's title and why it is held, in words the client reads in the invitation. Chosen by rules from
 * where the deal stands after this call; the person can change both before confirming.
 */
export function nextPurpose(input: { facts: VerifiedFact[]; gaps: string[]; accountName: string; dealName: string; openQuestions?: string[] }): { title: string; purpose: string } {
  const live = input.facts.filter((f) => f.status !== "rejected");
  const has = (...c: VerifiedFact["category"][]) => live.some((f) => c.includes(f.category));
  // "Could you send us a proposal?" can be left as an open question rather than read as a request.
  const proposalAsked = has("proposal_request") || (input.openQuestions ?? []).some((q) => /\b(send|share|see|get)\b.*\bproposal\b/i.test(q));
  const topic = input.dealName.replace(/^(.)(?=[a-z])/, (c) => c.toLowerCase());
  let kind: string;
  let purpose: string;
  if (has("signed_contract")) {
    kind = "Project kickoff";
    purpose = "To kick off the project together: agree the plan, the people on both sides and the first milestones.";
  } else if (has("negotiation")) {
    kind = "Final terms";
    purpose = "To settle the last points in the agreement and confirm the steps to signature.";
  } else if (proposalAsked) {
    kind = "Proposal review";
    purpose = `To walk you through our proposal for ${topic} and agree scope, price and timing.`;
  } else if (input.gaps.some((g) => /budget|signs off/i.test(g))) {
    kind = "Business case";
    purpose = `To go through the business case for ${topic}, and confirm the budget, the timing and who decides.`;
  } else if (has("requirement", "pain_point")) {
    kind = "Solution walkthrough";
    purpose = `To show how ${topic} would work for your team and agree what a first phase looks like.`;
  } else {
    kind = "Follow-up";
    purpose = "To pick up the open points from our last conversation and agree the next step together.";
  }
  return { title: clip(`${kind} with ${shortCompany(input.accountName)}`, 140), purpose };
}

/** A sensible default time: the deal's next meeting if one is recorded, otherwise a week after this one. The person changes it. */
export function suggestedTime(heldAt: Date, nextMeetingAt: string | null, now = new Date()): Date {
  if (nextMeetingAt && new Date(nextMeetingAt) > now) return new Date(nextMeetingAt);
  let at = new Date(heldAt.getTime() + 7 * 86_400_000);
  if (at <= now) at = new Date(now.getTime() + 2 * 86_400_000);
  // Avoid weekends.
  while ([0, 6].includes(at.getUTCDay())) at = new Date(at.getTime() + 86_400_000);
  at.setUTCMinutes(0, 0, 0);
  return at;
}

/** Hours and minutes on the clock in a time zone. */
function clockIn(at: Date, timeZone: string): [number, number] {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  return [Number(parts.find((p) => p.type === "hour")!.value), Number(parts.find((p) => p.type === "minute")!.value)];
}

/** How far a time zone is ahead of UTC at a moment, in milliseconds. */
function offsetAt(at: Date, timeZone: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(at).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - Math.floor(at.getTime() / 1000) * 1000;
}

/** The moment a day and clock time happen in a time zone (checked twice, for days when the clocks change). */
function atClock(y: number, m: number, d: number, hour: number, minute: number, timeZone: string): Date {
  const wall = Date.UTC(y, m - 1, d, hour, minute);
  const first = wall - offsetAt(new Date(wall), timeZone);
  return new Date(wall - offsetAt(new Date(first), timeZone));
}

const MEETING_TALK =/\b(schedule|let's (meet|talk|reconvene)|meet again|call|meeting|session|workshop|demo|review)\b/i;

/**
 * The next meeting's date when the conversation agreed one ("Let's schedule a review call on 18 December 2026"),
 * at the same time of day as this meeting (or as `timeOfDay`). Only a stated day counts, and only one after now. The person confirms it.
 */
export function agreedNextTime(facts: VerifiedFact[], heldAt: Date, now = new Date(), timeOfDay: Date = heldAt, timeZone = "UTC"): Date | null {
  const found: Date[] = [];
  // The clock time of this meeting where the organiser is, so "15 December" stays 15 December for them.
  const [hour, minute] = clockIn(timeOfDay, timeZone);
  for (const f of facts) {
    if (f.status === "rejected" || !["next_step", "timeline"].includes(f.category) || !MEETING_TALK.test(f.quote)) continue;
    const date = parseDate(f.quote, heldAt);
    if (!date?.dayStated) continue;
    const [y, m, d] = date.iso.split("-").map(Number) as [number, number, number];
    const at = atClock(y, m, d, hour, minute, timeZone);
    if (at > now) found.push(at);
  }
  return found.sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
}

export async function draftNextMeeting(q: Queryable, ctx: AuthContext, input: DraftInput): Promise<string | null> {
  const existing = await q.query("SELECT id FROM meeting_plans WHERE source_meeting_id = $1 LIMIT 1", [input.meetingId]);
  if (existing.length) return null;
  const deal = await findDeal(q, input.dealId);
  if (!deal || deal.stage.startsWith("closed")) return null;
  const gaps: string[] = [];
  if (deal.budgetAmount === null && !input.facts.some((f) => f.category === "budget" && f.status === "verified")) gaps.push("Confirm the budget");
  if (!deal.decisionMaker && !input.facts.some((f) => f.category === "decision_maker" && f.status === "verified")) gaps.push("Confirm who signs off");
  if (!deal.expectedCloseDate && !input.facts.some((f) => f.category === "timeline" && f.status === "verified")) gaps.push("Agree a decision date");
  const agenda = nextAgenda({ openQuestions: input.openQuestions, facts: input.facts, gaps });

  let attendees = input.planAttendees;
  if (!attendees?.length) {
    const contacts = await listContacts(q, { accountId: deal.accountId });
    const spoke = new Set(input.customerSpeakers.map((s) => s.toLowerCase()));
    attendees = [
      ...contacts.filter((c) => spoke.has(c.fullName.toLowerCase())).map((c) => ({ name: c.fullName, role: c.title, side: "customer" as const, email: c.email })),
      { name: ctx.userName, role: null, side: "vendor" as const, email: null },
    ];
  }
  attendees = withCallDetails(attendees, input.contactDetails ?? [], input.vendorNames ?? [ctx.userName]);
  const at = agreedNextTime(input.facts, input.heldAt, new Date(), input.timeOfDay ?? input.heldAt, ctx.timeZone ?? "UTC") ?? suggestedTime(input.heldAt, deal.nextMeetingAt);
  const { title, purpose } = nextPurpose({ facts: input.facts, gaps, accountName: deal.accountName, dealName: deal.name, openQuestions: input.openQuestions });
  const [row] = await q.query<{ id: string }>(
    `INSERT INTO meeting_plans (organization_id, deal_id, title, scheduled_at, duration_minutes, attendees, agenda, status, source_meeting_id, created_by, purpose)
     VALUES ($1,$2,$3,$4,30,$5::jsonb,$6,'draft',$7,$8,$9) RETURNING id`,
    [ctx.orgId, deal.id, title, at.toISOString(), JSON.stringify(attendees.slice(0, 20)), agenda.join("\n"), input.meetingId, ctx.userId, purpose]);
  await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "plan.drafted", entityType: "meeting_plan", entityId: row!.id, metadata: { sourceMeetingId: input.meetingId } });
  return row!.id;
}

/** After an approved update, the draft's gaps are worked out again from the CRM as it now stands. */
export async function refreshDraftAfterApproval(q: Queryable, dealId: string): Promise<void> {
  const deal = await findDeal(q, dealId);
  if (!deal) return;
  const drafts = await q.query<{ id: string; agenda: string | null }>("SELECT id, agenda FROM meeting_plans WHERE deal_id = $1 AND status = 'draft'", [dealId]);
  for (const d of drafts) {
    const lines = (d.agenda ?? "").split("\n").filter((l) =>
      !(l === "Confirm the budget" && deal.budgetAmount !== null) && !(l === "Confirm who signs off" && deal.decisionMaker) && !(l === "Agree a decision date" && deal.expectedCloseDate));
    await q.query("UPDATE meeting_plans SET agenda = $2, updated_at = now() WHERE id = $1", [d.id, lines.join("\n")]);
  }
}
