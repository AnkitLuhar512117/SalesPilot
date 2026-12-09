import { CalendarClock, CalendarPlus, Users } from "lucide-react";
import Link from "next/link";
import { LoopTrail, planProgress } from "@/components/loop";
import { Badge, Card, Empty, PageHeader, Status, whenIn } from "@/components/ui";
import { can } from "@/lib/auth/context";
import { pageContext } from "@/lib/server/context";
import { listPlans, type PlanSummary } from "@/lib/services/plans";

export const metadata = { title: "Before the meeting" };

function PlanRow({ plan, tz }: { plan: PlanSummary; tz: string }) {
  const step = planProgress(plan);
  return (
    <li className="lift relative rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink-faint">{plan.accountName} · {plan.dealName}</p>
          <Link href={`/app/plans/${plan.id}`} className="mt-0.5 block text-base font-bold after:absolute after:inset-0">{plan.title}</Link>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
            <span className="flex items-center gap-1.5"><CalendarClock size={13} aria-hidden /> {whenIn(plan.scheduledAt, tz)} · {plan.durationMinutes} min{plan.previousScheduledAt && plan.status !== "cancelled" ? " · moved" : ""}</span>
            <span className="flex items-center gap-1.5"><Users size={13} aria-hidden /> {plan.attendees.length ? plan.attendees.map((a) => a.name).join(", ") : "No attendees added"}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {plan.status === "cancelled" ? <Badge>Cancelled</Badge> : plan.meetingId ? <Badge tone="ok">Held</Badge> : plan.status === "draft" ? <Badge tone="warn">Draft</Badge> : plan.hasBrief ? <Badge tone="brand">Brief ready</Badge> : <Badge tone="warn">No brief yet</Badge>}
          {plan.proposalStatus && <Status value={plan.proposalStatus} />}
        </div>
      </div>
      {plan.status !== "cancelled" && <LoopTrail done={step} className="mt-4 hidden md:flex" />}
    </li>
  );
}

export default async function Plans() {
  const ctx = await pageContext();
  const plans = await listPlans(ctx);
  const now = Date.now();
  const upcoming = plans.filter((p) => p.status === "planned").sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const held = plans.filter((p) => p.status === "held");
  const cancelled = plans.filter((p) => p.status === "cancelled");
  const overdue = upcoming.filter((p) => new Date(p.scheduledAt).getTime() < now);
  const write = can(ctx, "transcript.process");
  return (
    <>
      <PageHeader title="Before the meeting"
        description="Tell SalesPilot who you’re meeting, when and why. You get a brief with questions to ask, risks, next actions and the source behind every fact. After the call, add the transcript and the loop carries on."
        actions={write ? <Link href="/app/plans/new" className="btn-primary"><CalendarPlus size={16} aria-hidden /> Plan a meeting</Link> : undefined} />

      <Card className="mb-6"><LoopTrail done={upcoming.length ? (upcoming.some((p) => p.hasBrief) ? 2 : 1) : 0} /></Card>

      {!plans.length ? (
        <Card><Empty title="No meetings planned yet" hint="Plan your next customer meeting — for a deal in the CRM or a brand-new company — and get a sourced brief before you walk in." href={write ? "/app/plans/new" : undefined} action="Plan a meeting" /></Card>
      ) : (
        <div className="space-y-8">
          {overdue.length > 0 && (
            <p role="status" className="rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn">
              {overdue.length === 1 ? "One meeting’s time has passed" : `${overdue.length} meetings’ times have passed`} without a transcript. Add the transcript, or cancel the plan if it didn’t happen.
            </p>
          )}
          <section>
            <h2 className="mb-3 !font-sans text-sm font-bold">Upcoming <span className="font-normal text-ink-faint">· {upcoming.length}</span></h2>
            {upcoming.length ? <ul className="space-y-3">{upcoming.map((p) => <PlanRow key={p.id} plan={p} tz={ctx.timeZone ?? "UTC"} />)}</ul> : <p className="text-sm text-ink-faint">Nothing scheduled.</p>}
          </section>
          {held.length > 0 && (
            <section>
              <h2 className="mb-3 !font-sans text-sm font-bold">Held <span className="font-normal text-ink-faint">· {held.length}</span></h2>
              <ul className="space-y-3">{held.map((p) => <PlanRow key={p.id} plan={p} tz={ctx.timeZone ?? "UTC"} />)}</ul>
            </section>
          )}
          {cancelled.length > 0 && (
            <details className="faq">
              <summary className="cursor-pointer text-sm font-bold">Cancelled <span className="font-normal text-ink-faint">· {cancelled.length}</span></summary>
              <ul className="mt-3 space-y-3">{cancelled.map((p) => <PlanRow key={p.id} plan={p} tz={ctx.timeZone ?? "UTC"} />)}</ul>
            </details>
          )}
        </div>
      )}
    </>
  );
}
