import { CalendarCheck2, CalendarPlus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiButton } from "@/components/actions";
import { Stepper } from "@/components/stepper";
import { Badge, Card, EngineBadge, PageHeader, RunSteps, whenIn } from "@/components/ui";
import { latestRun } from "@/lib/orchestrator/run";
import { checkProposal } from "@/lib/approvals/service";
import { listAudit } from "@/lib/audit/service";
import { can } from "@/lib/auth/context";
import { AppError } from "@/lib/errors";
import { dealHealth } from "@/lib/intelligence/service";
import { pageContext } from "@/lib/server/context";
import { getMeeting } from "@/lib/services/meetings";
import { AuditList } from "@/components/audit-list";
import { EmailEditor } from "./email-editor";
import { EvidenceExplorer } from "./evidence-explorer";
import { Impact } from "./impact";
import { ContactDetails } from "./contact-details";
import { ProposalReview } from "./proposal-review";

export const metadata = { title: "Meeting debrief" };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function MeetingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ replay?: string }> }) {
  const ctx = await pageContext();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const meeting = await getMeeting(ctx, id).catch((e) => {
    if (e instanceof AppError && e.code === "not_found") notFound();
    throw e;
  });
  const p = meeting.proposal;
  const violations = p && ["pending", "failed"].includes(p.status) && !p.expired ? await checkProposal(ctx, p.id) : [];
  const audit = await listAudit(ctx, { entityIds: [meeting.id, ...(p ? [p.id] : [])], limit: 50 });
  const health = p?.status === "applied" ? (await dealHealth(ctx, meeting.deal.id))[0] : undefined;
  const step = !p ? 3 : p.status === "applied" ? 7 : p.status === "rejected" ? 4 : p.status === "pending" ? 3 : 5;
  const pipeline = await latestRun(ctx, meeting.id, "debrief");
  const count = (s: string) => meeting.evidence.filter((e) => e.status === s).length;
  const list = (title: string, items: string[]) => items.length > 0 && (
    <div><h3 className="eyebrow mb-1">{title}</h3><ul className="list-disc space-y-1 pl-5 text-sm text-ink-soft">{items.map((i, n) => <li key={n}>{i}</li>)}</ul></div>
  );

  return (
    <>
      <PageHeader
        title={meeting.title}
        description={`${meeting.deal.accountName} · ${meeting.deal.name} · ${whenIn(meeting.heldAt, ctx.timeZone ?? "UTC")}`}
        actions={can(ctx, "data.delete") ? <ApiButton method="DELETE" path={`meetings/${meeting.id}`} redirectTo="/app/meetings" className="btn-danger" confirm="Delete this meeting, its transcript, evidence and proposal? Approved CRM changes stay on the deal.">Delete meeting data</ApiButton> : undefined}
      />
      <Stepper current={step} blocked={p?.status === "failed" || p?.status === "conflict" || p?.status === "rejected"} />

      <div className="space-y-5">
        {(await searchParams).replay && <p role="status" className="card border-brand/30 bg-brand-soft px-4 py-3 text-sm">This transcript was already processed for this deal. No duplicate was created and no analysis allowance was used.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <EngineBadge engine={meeting.engine} />
          <Badge tone="ok">{count("verified")} verified</Badge>
          <Badge tone="warn">{count("needs_review")} need review</Badge>
          <Badge tone="bad">{count("rejected")} rejected</Badge>
          {meeting.engineNote && <span className="text-xs text-warn">Why AI wasn’t used: {meeting.engineNote}</span>}
        </div>
        {meeting.transcript.flags.length > 0 && (
          <p className="rounded-lg bg-bad-soft px-4 py-3 text-sm text-bad">Guardrail: suspected prompt injection in segment {[...new Set(meeting.transcript.flags.map((f) => f.seq))].join(", ")} ({[...new Set(meeting.transcript.flags.map((f) => f.description))].join("; ")}). It was not followed, not sent for analysis, and cannot support any change.</p>
        )}

        <Card title={meeting.engine === "groq" ? "Meeting summary · written by a model, not verified evidence" : "Meeting digest"}>
          <div className="space-y-4">
            <p className="text-sm">{meeting.summary.executiveSummary}</p>
            {list("Meeting objectives", meeting.summary.meetingObjectives)}
            {list("Main discussion points", meeting.summary.discussionPoints)}
            {list("Open questions", meeting.summary.openQuestions)}
            {meeting.summary.narrativeWarnings.map((w) => <p key={w} className="text-xs text-warn">{w}</p>)}
          </div>
        </Card>

        {meeting.contactDetails.length > 0 && <ContactDetails details={meeting.contactDetails} />}

        <EvidenceExplorer evidence={meeting.evidence} segments={meeting.segments} warnings={meeting.transcript.warnings} />

        <div id="review" className="scroll-mt-4">
          {p ? (
            <ProposalReview key={`${p.revision}-${p.status}`} proposal={p} violations={violations} canApprove={can(ctx, "proposal.approve")} canEdit={can(ctx, "proposal.edit")} />
          ) : (
            <Card title="CRM proposal"><p className="text-sm text-ink-soft">No change is proposed: nothing in this transcript both passed verification and differs from the CRM record.</p></Card>
          )}
        </div>

        {health && <Impact health={health} history={meeting.history.filter((h) => h.proposalId === p!.id)} />}

        <EmailEditor meetingId={meeting.id} email={meeting.email} canWrite={can(ctx, "transcript.process")} />

        {meeting.plan && meeting.plan.questions.length > 0 && (
          <Card title={<span>Questions you planned to ask · <Link href={`/app/plans/${meeting.plan.id}`} className="link font-normal">{meeting.plan.title}</Link></span>}>
            <p className="mb-3 text-xs text-ink-faint">Check them against the evidence above. Anything still open is a good opener for the next meeting.</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-ink-soft">{meeting.plan.questions.map((q) => <li key={q}>{q}</li>)}</ul>
          </Card>
        )}

        {can(ctx, "transcript.process") && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-ink bg-sun px-6 py-5 text-[#1c1b18]">
            <div>
              <h2 className="!font-sans text-base font-bold">{meeting.nextPlan ? "The next meeting is drafted" : "Keep the loop going"}</h2>
              <p className="text-sm">
                {meeting.nextPlan
                  ? `${meeting.nextPlan.title} · ${whenIn(meeting.nextPlan.scheduledAt, ctx.timeZone)}. ${meeting.nextPlan.status === "draft" ? "The agenda comes from what's still open. Check it, then confirm and book it with Google Meet." : meeting.nextPlan.booked ? "It's booked in Google Calendar." : "It's confirmed; book it in Google Calendar when ready."}`
                  : p && p.status === "pending" ? "Once the CRM update is approved, plan the next meeting. Its brief will start from the updated record." : "Plan the next meeting with this customer. Its brief starts from the latest CRM record."}
              </p>
            </div>
            {meeting.nextPlan
              ? <Link href={`/app/plans/${meeting.nextPlan.id}`} className="btn inline-flex border-2 border-[#1c1b18] bg-[#1c1b18] text-[#fffcf5] hover:bg-black"><CalendarCheck2 size={16} aria-hidden /> {meeting.nextPlan.status === "draft" ? "Review the next meeting" : "Open the next meeting"}</Link>
              : <Link href={`/app/plans/new?deal=${meeting.deal.id}`} className="btn inline-flex border-2 border-[#1c1b18] bg-[#1c1b18] text-[#fffcf5] hover:bg-black"><CalendarPlus size={16} aria-hidden /> Plan the next meeting</Link>}
          </section>
        )}

        <RunSteps run={pipeline} />

        <Card title="Audit trail for this meeting" pad={false}><AuditList events={audit} /></Card>

        {meeting.run && (
          <details className="card p-4 text-sm">
            <summary className="cursor-pointer font-medium">Processing record</summary>
            <dl className="mt-3 grid gap-x-6 gap-y-1 text-xs text-ink-soft sm:grid-cols-2">
              <div>Model: {meeting.run.model}</div><div>Prompt version: {meeting.run.promptVersion}</div>
              <div>Validation: {meeting.run.validation}</div><div>Duration: {meeting.run.durationMs} ms</div>
              <div>Tokens in / out: {meeting.run.inputTokens ?? "—"} / {meeting.run.outputTokens ?? "—"}</div>
              <div className="break-all">Correlation ID: {meeting.run.correlationId}</div>
              <div className="sm:col-span-2">Guardrail events: {meeting.run.violations.join(", ") || "none"}</div>
            </dl>
          </details>
        )}
      </div>
    </>
  );
}
