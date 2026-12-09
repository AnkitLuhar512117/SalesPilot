/**
 * Emails attendees when a planned meeting is moved or cancelled, for meetings not booked through Google Calendar
 * (Google sends its own updates for those). Each message carries a calendar update or cancellation, so mail apps
 * move or remove the event. It is sent only when the person ticks "Email the attendees", never automatically.
 * Messages carry the meeting's title, time, agenda and the reason given; never transcript text or CRM values.
 */
import type { AuthContext } from "../auth/context";
import { asSystem } from "../db/client";
import { layout, mailWillSend, sendMail } from "../email/mailer";
import { buildIcs, inviteDescription, meetingWhy, timeIn } from "../integrations/google-calendar";
import type { Plan } from "./plans";

export interface MailResult { emailed: number; withoutEmail: string[]; mailConfigured: boolean }

const agendaOf = (plan: Plan) => (plan.agenda ?? "").split(/\n+/).map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim()).filter(Boolean).slice(0, 12);

async function organizer(ctx: AuthContext): Promise<{ name: string; email: string } | null> {
  const [row] = await asSystem((q) => q.query<{ email: string }>("SELECT email FROM users WHERE id = $1", [ctx.userId]));
  return row ? { name: ctx.userName, email: row.email } : null;
}

export async function mailAttendees(
  ctx: AuthContext,
  plan: Plan,
  change: { kind: "rescheduled"; previousAt: string; reason: string | null; sequence: number } | { kind: "cancelled"; reason: string | null; sequence: number },
): Promise<MailResult> {
  // The organiser isn't someone to tell.
  const withoutEmail = plan.attendees.filter((a) => !a.email && a.name !== ctx.userName).map((a) => a.name);
  const recipients = plan.attendees.filter((a): a is typeof a & { email: string } => Boolean(a.email));
  if (!mailWillSend()) return { emailed: 0, withoutEmail, mailConfigured: false };
  const tz = ctx.timeZone ?? "UTC";
  // The time on both sides when the client's time zone is known, each zone written out in full.
  const zones = [tz, ...(plan.clientTimeZone && plan.clientTimeZone !== tz ? [plan.clientTimeZone] : [])];
  const both = (iso: string) => zones.map((z) => timeIn(iso, z)).join("\n");
  const from = await organizer(ctx);
  const agenda = agendaOf(plan);
  const ics = buildIcs({
    uid: plan.id, title: plan.title, startsAt: plan.scheduledAt, durationMinutes: plan.durationMinutes, agenda,
    description: inviteDescription({ startsAt: plan.scheduledAt, timeZone: tz, clientTimeZone: plan.clientTimeZone, agenda, purpose: plan.purpose }),
    attendees: recipients.map((a) => ({ name: a.name, email: a.email })), organizer: from,
    method: change.kind === "cancelled" ? "CANCEL" : "REQUEST", sequence: change.sequence, location: plan.meetLink,
  });
  const details: Array<[string, string]> = change.kind === "rescheduled"
    ? [["New time", `${both(plan.scheduledAt)}\n${plan.durationMinutes} minutes`], ["Was", both(change.previousAt)]]
    : [["Was planned for", `${both(plan.scheduledAt)}\n${plan.durationMinutes} minutes`]];
  if (change.reason) details.push(["Reason", change.reason]);
  if (plan.meetLink && change.kind === "rescheduled") details.push(["Join", plan.meetLink]);
  const why = meetingWhy(plan.purpose, agenda);
  if (why && change.kind === "rescheduled") details.push(["Why we’re meeting", why]);
  details.push(["With", recipients.map((a) => a.name).concat(withoutEmail).join(", ")]);
  if (from) details.push(["Organised by", `${from.name} (${from.email})`]);

  let emailed = 0;
  for (const person of recipients) {
    const first = person.name.split(/\s+/)[0];
    // The subject gives each person the time in their own zone: the client's for the client's people, the organiser's for ours.
    const theirs = person.side === "customer" && plan.clientTimeZone ? plan.clientTimeZone : tz;
    const subject = change.kind === "rescheduled" ? `Moved: ${plan.title} — now ${timeIn(plan.scheduledAt, theirs)}` : `Cancelled: ${plan.title}`;
    const lines = change.kind === "rescheduled"
      ? [`Hi ${first},`, `${from?.name ?? "Your contact"} has moved “${plan.title}” with ${plan.accountName}. The calendar invitation attached updates your calendar.`]
      : [`Hi ${first},`, `${from?.name ?? "Your contact"} has cancelled “${plan.title}” with ${plan.accountName}. Your mail app can remove it from your calendar.`];
    const body = layout(change.kind === "rescheduled" ? "Meeting moved" : "Meeting cancelled", [...lines, "Reply to this email to reach them directly."], undefined, details);
    const sent = await sendMail({ to: person.email, subject, ...body, replyTo: from?.email, calendar: { method: change.kind === "cancelled" ? "CANCEL" : "REQUEST", content: ics } }, `plan.${change.kind}`);
    if (sent) emailed++;
  }
  return { emailed, withoutEmail, mailConfigured: true };
}
