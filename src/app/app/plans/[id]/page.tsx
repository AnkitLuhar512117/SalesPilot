import { AlertTriangle, ArrowRight, CalendarClock, CalendarPlus, CheckCircle2, FileText, Handshake, HelpCircle, History, Lightbulb, ListChecks, ShieldCheck, Target, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LoopTrail, planProgress } from "@/components/loop";
import { Badge, Card, EngineBadge, PageHeader, RunSteps, Status, whenIn } from "@/components/ui";
import { can } from "@/lib/auth/context";
import { AppError } from "@/lib/errors";
import type { BriefResult, Cited } from "@/lib/intelligence/prep";
import { calendarStatus } from "@/lib/integrations/google-calendar";
import { aiStatus } from "@/lib/ratelimit/service";
import { pageContext } from "@/lib/server/context";
import { latestRun } from "@/lib/orchestrator/run";
import { getPlan } from "@/lib/services/plans";
import { BookingPanel, CancelledNote, CancelPlan, EditPlan, PrepareButton, PrintButton, ReschedulePlan } from "./plan-actions";

export const metadata = { title: "Meeting brief" };

function Cites({ ids }: { ids: string[] }) {
  return <>{ids.map((s) => <a key={s} href={`#source-${s}`} className="ml-1 rounded bg-sun/60 px-1 font-mono text-[0.68rem] font-bold text-[#1c1b18] no-underline hover:bg-sun">{s}</a>)}</>;
}

function Lines({ items, empty }: { items: Cited[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-ink-faint">{empty}</p>;
  return <ul className="space-y-2 text-sm">{items.map((item, i) => <li key={i} className="whitespace-pre-line">{item.text}<Cites ids={item.sources} /></li>)}</ul>;
}

function Insights({ brief, tz }: { brief: BriefResult; tz: string }) {
  const i = brief.insights;
  if (!i) return null;
  const missing = i.coverage.filter((c) => !c.coveredBy);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title={<span className="flex items-center gap-2"><History size={16} aria-hidden /> {i.newClient ? "A new client" : "Since the last meeting"} <span className="font-normal text-ink-faint">· worked out from the record</span></span>}>
        {i.newClient ? (
          <p className="text-sm text-ink-soft">No meeting or CRM change is on record for this client yet. Use this call to learn their goals, budget, timeline and who decides. The questions in this brief are aimed at exactly that.</p>
        ) : (
          <div className="space-y-3 text-sm">
            <p>{i.meetingsHeld} meeting{i.meetingsHeld === 1 ? "" : "s"} held{i.lastMeeting ? <>; the last was <strong>{i.lastMeeting.title}</strong> on {whenIn(i.lastMeeting.heldAt, tz)}.</> : "."}</p>
            {i.lastMeeting && i.lastMeeting.openQuestions.length > 0 && (
              <div><p className="text-xs font-bold text-ink-faint uppercase">Left open last time</p><ul className="mt-1 list-disc space-y-1 pl-5">{i.lastMeeting.openQuestions.slice(0, 5).map((q) => <li key={q}>{q}</li>)}</ul></div>
            )}
            {i.sinceLastMeeting.length > 0 ? (
              <div><p className="text-xs font-bold text-ink-faint uppercase">CRM changes since then</p><ul className="mt-1 space-y-1">{i.sinceLastMeeting.map((h, k) => <li key={k}><strong>{h.field}</strong>: <span className="text-ink-soft">{h.from ?? "empty"} → {h.to ?? "empty"}</span></li>)}</ul></div>
            ) : <p className="text-ink-faint">No CRM change since the last meeting.</p>}
          </div>
        )}
      </Card>
      <Card title={<span className="flex items-center gap-2"><Handshake size={16} aria-hidden /> Promises and people</span>}>
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          {([["We promised", i.promises.ours], ["They promised", i.promises.theirs]] as const).map(([label, list]) => (
            <div key={label}><p className="text-xs font-bold text-ink-faint uppercase">{label}</p>
              {list.length ? <ul className="mt-1 space-y-1">{list.map((x, k) => <li key={k}>{x.text}{x.due && <span className={x.overdue ? "text-bad" : "text-ink-faint"}> · {x.overdue ? "overdue since" : "due"} {x.due}</span>}</li>)}</ul> : <p className="mt-1 text-ink-faint">Nothing open.</p>}
            </div>
          ))}
        </div>
        {i.coverage.length > 0 && (
          <div className="mt-4 border-t border-line pt-3 text-sm">
            <p className="text-xs font-bold text-ink-faint uppercase">Buying roles</p>
            <ul className="mt-1 space-y-1">{i.coverage.map((c) => <li key={c.role} className="flex flex-wrap items-center gap-2"><span className="capitalize">{c.role.replace(/_/g, " ")}</span>{c.coveredBy ? <Badge tone="ok">{c.coveredBy}</Badge> : <Badge tone="warn">Unknown</Badge>}</li>)}</ul>
            {missing.length > 0 && <p className="mt-2 text-xs text-ink-soft">Find out who covers the unknown roles; a question for each is in the list.</p>}
          </div>
        )}
      </Card>
    </div>
  );
}

function BriefView({ brief, tz }: { brief: BriefResult; tz: string }) {
  const b = brief.brief;
  const newPeople = brief.attendees.filter((a) => a.side === "customer" && !a.inCrm);
  const known = [...b.accountOverview, ...b.dealContext, ...b.previousCommitments, ...b.customerRequirements, ...b.potentialObjections];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <EngineBadge engine={brief.engine} />
        <span className="text-ink-faint">Prepared {whenIn(brief.generatedAt, tz)}</span>
        {brief.engineNote && <span className="text-warn">{brief.engineNote}</span>}
        {brief.screening?.note && <span className="text-ink-faint">{brief.screening.note}</span>}
      </div>
      {brief.removed.map((r, i) => <p key={`${i}-${r}`} className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">{r}</p>)}

      <Card title={<span className="flex items-center gap-2"><Target size={16} aria-hidden /> The client in brief</span>} actions={brief.insights ? <Badge tone={brief.insights.newClient ? "warn" : "ok"}>{brief.insights.newClient ? "New client" : `Existing client · ${brief.insights.meetingsHeld} meeting${brief.insights.meetingsHeld === 1 ? "" : "s"}`}</Badge> : null}>
        <div className="grid gap-6 md:grid-cols-2">
          <div><p className="mb-2 text-xs font-bold text-ink-faint uppercase">Summary</p><Lines items={b.clientSummary ?? []} empty="Unknown — insufficient evidence." /></div>
          <div><p className="mb-2 text-xs font-bold text-ink-faint uppercase">Goals and investment</p><Lines items={b.goalsAndInvestment ?? []} empty="Not known yet. Ask about it in this call." /></div>
        </div>
      </Card>

      {(b.pointsToNote ?? []).length > 0 && (
        <Card title={<span className="flex items-center gap-2"><Lightbulb size={16} aria-hidden /> Points to note</span>}><Lines items={b.pointsToNote} empty="" /></Card>
      )}

      <Insights brief={brief} tz={tz} />

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Questions to ask", b.suggestedQuestions.length],
          ["Risks on the record", brief.risks.length],
          ["Next actions", brief.actions.length],
          ["New faces", newPeople.length],
        ].map(([label, n]) => (
          <div key={label} className="rounded-2xl border border-line bg-surface p-4">
            <p className="font-display text-3xl font-medium tabular-nums">{n}</p>
            <p className="text-xs font-semibold text-ink-soft">{label}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><HelpCircle size={16} aria-hidden /> Questions to ask</span>} className="lg:row-span-2">
          {b.suggestedQuestions.length ? (
            <ol className="space-y-2.5 text-sm">
              {b.suggestedQuestions.map((q, i) => (
                <li key={i} className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-sun font-mono text-xs font-bold text-[#1c1b18]">{i + 1}</span><span className="pt-0.5">{q.text}<Cites ids={q.sources} /></span></li>
              ))}
            </ol>
          ) : <p className="text-sm text-ink-faint">No open questions — the record looks complete.</p>}
          {b.missingInformation.length > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <p className="mb-2 text-xs font-bold text-ink-faint uppercase">Why these questions</p>
              <Lines items={b.missingInformation} empty="" />
            </div>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><AlertTriangle size={16} aria-hidden /> Risks <span className="font-normal text-ink-faint">· from rules, not a model</span></span>}
          actions={<span className="flex items-center gap-2 text-xs"><Status value={brief.riskBand} /> <span className="tabular-nums">{brief.riskScore}/100</span></span>}>
          {brief.risks.length ? (
            <ul className="space-y-3 text-sm">
              {brief.risks.map((r) => (
                <li key={r.ruleId} className="flex items-start gap-3">
                  <span className="shrink-0 pt-0.5"><Status value={r.severity} /></span>
                  <span><strong>{r.title}.</strong> <span className="text-ink-soft">{r.explanation}</span></span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-ink-faint">No risk rule is triggered on this deal.</p>}
        </Card>

        <Card title={<span className="flex items-center gap-2"><ListChecks size={16} aria-hidden /> Next actions</span>}>
          {brief.actions.length ? (
            <ul className="space-y-2.5 text-sm">{brief.actions.map((a) => <li key={a.ruleId}><strong>{a.title}</strong><span className="block text-ink-soft">{a.rationale}</span></li>)}</ul>
          ) : <p className="text-sm text-ink-faint">No action is suggested by the rules.</p>}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><Users size={16} aria-hidden /> Who’s coming</span>}>
          {brief.attendees.length ? (
            <ul className="space-y-2.5 text-sm">
              {brief.attendees.map((a) => (
                <li key={a.name} className="flex flex-wrap items-center justify-between gap-2">
                  <span><strong>{a.name}</strong>{a.role && <span className="text-ink-soft"> · {a.role}</span>}{a.buyingRole && <span className="text-ink-soft"> · CRM: {a.buyingRole}</span>}</span>
                  {a.side === "vendor" ? <Badge>Our team</Badge> : a.inCrm ? <Badge tone="ok">In the CRM</Badge> : <Badge tone="warn">Not in the CRM yet</Badge>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-ink-faint">No attendees were added to this plan.</p>}
        </Card>
        <Card title="Suggested agenda"><Lines items={b.agenda} empty="No agenda." /></Card>
      </div>

      <Card title={<span className="flex items-center gap-2"><FileText size={16} aria-hidden /> What we know <span className="font-normal text-ink-faint">· every line cites a source</span></span>}>
        <div className="grid gap-6 md:grid-cols-2">
          <div><p className="mb-2 text-xs font-bold text-ink-faint uppercase">Company and deal</p><Lines items={[...b.accountOverview, ...b.dealContext]} empty="Unknown — insufficient evidence." /></div>
          <div><p className="mb-2 text-xs font-bold text-ink-faint uppercase">People</p><Lines items={b.contactOverview} empty="No contacts on record." /></div>
          <div><p className="mb-2 text-xs font-bold text-ink-faint uppercase">Promises still open</p><Lines items={b.previousCommitments} empty="None recorded." /></div>
          <div><p className="mb-2 text-xs font-bold text-ink-faint uppercase">Needs and objections</p><Lines items={[...b.customerRequirements, ...b.potentialObjections]} empty="None recorded." /></div>
        </div>
        {!known.length && <p className="mt-4 text-xs text-ink-faint">The CRM knows little about this company yet. The questions above are the fastest way to fill it in.</p>}
      </Card>

      <Card title={<span className="flex items-center gap-2"><ShieldCheck size={16} aria-hidden /> Source of truth</span>}>
        <p className="mb-3 text-xs text-ink-faint">F = CRM record · P = your meeting plan · N/D = notes and documents · W = research you pasted. Only F sources are system records.</p>
        <ul className="space-y-2 text-sm">
          {brief.sources.map((s) => (
            <li key={s.id} id={`source-${s.id}`} className="scroll-mt-24 rounded-lg px-2 py-1 target:bg-sun/30">
              <span className="font-mono text-xs font-bold">{s.id}</span> <span className="text-xs text-ink-faint">{s.label}</span>
              <span className="block whitespace-pre-line text-ink-soft">{s.text}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageContext();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const plan = await getPlan(ctx, id).catch((e) => { if (e instanceof AppError && e.code === "not_found") notFound(); throw e; });
  const write = can(ctx, "transcript.process");
  const configured = (await aiStatus()).configured;
  const tz = ctx.timeZone ?? "UTC";
  const run = await latestRun(ctx, plan.id, "brief");
  const upcoming = plan.status === "planned" || plan.status === "draft";
  const booked = Boolean(plan.calendarEventId);
  // A draft can be booked in Google Calendar in the same click that confirms it.
  const calendar = write && plan.status === "draft" && !ctx.isDemo && !booked ? await calendarStatus(ctx) : null;
  return (
    <>
      <PageHeader title={plan.title} description={`${plan.accountName} · ${plan.dealName}`}
        actions={<div className="flex flex-wrap gap-2 print:hidden"><PrintButton />{write && upcoming && plan.status !== "draft" && <EditPlan plan={plan} booked={booked} draft={false} myTimeZone={tz} />}{write && upcoming && <ReschedulePlan plan={plan} booked={booked} me={ctx.userName} />}{write && upcoming && <CancelPlan plan={plan} booked={booked} me={ctx.userName} />}</div>} />

      {write && plan.status === "draft" && <div className="mb-5 print:hidden"><EditPlan plan={plan} booked={booked} draft calendar={calendar} myTimeZone={tz} /></div>}

      {plan.status !== "cancelled" && <Card className="mb-5 print:hidden"><LoopTrail done={planProgress(plan)} /></Card>}

      <div className="mb-5 grid gap-5 lg:grid-cols-[1fr_20rem]">
        <Card>
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            <div><dt className="text-xs font-bold text-ink-faint">When</dt><dd className="mt-1 flex items-center gap-1.5 font-semibold"><CalendarClock size={14} aria-hidden /> {whenIn(plan.scheduledAt, tz)}</dd><dd className="text-xs text-ink-soft">{plan.durationMinutes} minutes</dd>{plan.previousScheduledAt && plan.status !== "cancelled" && <dd className="mt-1 text-xs text-ink-faint">Moved from {whenIn(plan.previousScheduledAt, tz)}{plan.rescheduleCount > 1 ? ` (moved ${plan.rescheduleCount} times)` : ""}{plan.changeReason ? `. Reason: ${plan.changeReason}` : ""}</dd>}</div>
            <div><dt className="text-xs font-bold text-ink-faint">Status</dt><dd className="mt-1">{plan.status === "cancelled" ? <Badge>Cancelled</Badge> : plan.meetingId ? <Badge tone="ok">Held</Badge> : plan.status === "draft" ? <Badge tone="warn">Draft — not confirmed</Badge> : <Badge tone="brand">Planned</Badge>}</dd></div>
            <div><dt className="text-xs font-bold text-ink-faint">Deal</dt><dd className="mt-1"><Link href={`/app/deals/${plan.dealId}`} className="link">{plan.dealName}</Link></dd></div>
          </dl>
          {plan.purpose && <div className="mt-4 border-t border-line pt-4"><p className="text-xs font-bold text-ink-faint">Why we’re meeting (in the invitation)</p><p className="mt-1 text-sm">{plan.purpose}</p></div>}
          {plan.agenda && <div className="mt-4 border-t border-line pt-4"><p className="text-xs font-bold text-ink-faint">Your agenda</p><p className="mt-1 text-sm whitespace-pre-line">{plan.agenda}</p></div>}
          {(plan.clientContext.goals || plan.clientContext.investment) && (
            <div className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
              {plan.clientContext.goals && <div><p className="text-xs font-bold text-ink-faint">Their goals (your notes)</p><p className="mt-1 text-sm whitespace-pre-line text-ink-soft">{plan.clientContext.goals}</p></div>}
              {plan.clientContext.investment && <div><p className="text-xs font-bold text-ink-faint">Budget or investment (your notes)</p><p className="mt-1 text-sm whitespace-pre-line text-ink-soft">{plan.clientContext.investment}</p></div>}
            </div>
          )}
          {plan.sourceMeetingId && <p className="mt-4 border-t border-line pt-3 text-xs text-ink-faint">Drafted from <Link className="link" href={`/app/meetings/${plan.sourceMeetingId}`}>the previous meeting</Link>.</p>}
          {plan.companyNotes && (
            <div className="mt-4 border-t border-line pt-4">
              <p className="text-xs font-bold text-ink-faint">Your notes on the company {plan.companyNotesFlagged && <Badge tone="warn">Left out of the brief</Badge>}</p>
              <p className="mt-1 line-clamp-4 text-sm whitespace-pre-line text-ink-soft">{plan.companyNotes}</p>
            </div>
          )}
        </Card>

        <Card title="Next step" className="print:hidden">
          {plan.status === "cancelled" ? (
            <div className="text-sm text-ink-soft">
              <p>This meeting was cancelled{plan.cancelledAt ? ` on ${whenIn(plan.cancelledAt, tz)}` : ""}.{plan.changeReason ? ` Reason: ${plan.changeReason}` : ""}</p>
              <CancelledNote planId={plan.id} />
              {write && <Link href={`/app/plans/new?deal=${plan.dealId}`} className="btn-secondary mt-3 w-full"><CalendarPlus size={15} aria-hidden /> Plan a new meeting</Link>}
            </div>
          ) : plan.meetingId ? (
            <div className="space-y-3 text-sm">
              <p className="flex items-center gap-2 font-semibold text-ok"><CheckCircle2 size={16} aria-hidden /> Transcript added</p>
              {plan.proposalStatus && <p className="flex items-center gap-2">CRM update: <Status value={plan.proposalStatus} /></p>}
              <Link href={`/app/meetings/${plan.meetingId}`} className="btn-secondary w-full">Open the meeting <ArrowRight size={15} aria-hidden /></Link>
              {write && <Link href={`/app/plans/new?deal=${plan.dealId}`} className="btn-primary w-full"><CalendarPlus size={15} aria-hidden /> Plan the next meeting</Link>}
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="text-ink-soft">{plan.brief ? "Read the brief before the call. When the call is over, add the transcript here." : "Prepare the brief to get questions, risks and next actions."}</p>
              <PrepareButton planId={plan.id} configured={configured} refresh={Boolean(plan.brief)} />
              {write && (plan.status === "planned" || plan.status === "draft") && <Link href={`/app/workspace?plan=${plan.id}`} className="btn-secondary w-full">The call is done — add the transcript</Link>}
              <div className="border-t border-line pt-3"><BookingPanel planId={plan.id} booked={booked} meetLink={plan.meetLink} calendarLink={plan.calendarLink} invitesSentAt={plan.invitesSentAt} bookedByName={plan.bookedByName} canWrite={write} isDemo={ctx.isDemo} /></div>
            </div>
          )}
        </Card>
      </div>

      {plan.brief ? <BriefView brief={plan.brief} tz={tz} /> : (
        <Card><p className="py-6 text-center text-sm text-ink-faint">No brief yet.</p></Card>
      )}
      {plan.brief && <div className="mt-5 print:hidden"><RunSteps run={run} /></div>}
    </>
  );
}
