import { AlertTriangle, ArrowRight, BadgeCheck, Bot, CalendarClock, CalendarPlus, FileSearch, ListTodo, TrendingDown, Wallet } from "lucide-react";
import Link from "next/link";
import { AuditList } from "@/components/audit-list";
import { ResendVerification } from "@/components/account-forms";
import { GetStarted } from "@/components/get-started";
import { Badge, Bars, Card, Empty, EngineBadge, PageHeader, ScoreRing, Stat, Status, whenIn } from "@/components/ui";
import { can } from "@/lib/auth/context";
import { slipReport } from "@/lib/intelligence/slip";
import { dealTotal, formatAmount, moneyView, totalNote } from "@/lib/money/fx";
import { listPlans } from "@/lib/services/plans";
import { listRoleChanges } from "@/lib/auth/team";
import { listAudit } from "@/lib/audit/service";
import { reliabilityReport } from "@/lib/intelligence/reliability";
import { dealHealth } from "@/lib/intelligence/service";
import { STAGES } from "@/lib/policy/engine";
import { pageContext } from "@/lib/server/context";
import { listMeetings, listProposals } from "@/lib/services/meetings";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const ctx = await pageContext();
  const leader = can(ctx, "pipeline.oversee");
  const approver = can(ctx, "proposal.approve");
  const view = ctx.role === "rep" ? "rep" : ctx.role === "leadership" ? "leadership" : "manager";
  const tz = ctx.timeZone ?? "UTC";
  const [health, report, proposals, meetings, audit, plans, slip, fx] = await Promise.all([
    dealHealth(ctx), reliabilityReport(ctx), listProposals(ctx), listMeetings(ctx, { limit: 5 }), listAudit(ctx, { limit: 6 }), listPlans(ctx),
    leader ? slipReport(ctx, 90) : Promise.resolve(null), moneyView(ctx),
  ]);
  const roleRequests = (await listRoleChanges(ctx)).filter((r) => r.canDecide);
  const upcoming = plans.filter((p) => p.status === "planned" && new Date(p.scheduledAt) > new Date(Date.now() - 3 * 3_600_000)).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const drafts = plans.filter((p) => p.status === "draft").sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const allOpen = health.filter((h) => !h.deal.stage.startsWith("closed"));
  // A sales person sees their own deals first, when deals carry an owner name that matches theirs.
  const mine = allOpen.filter((h) => h.deal.ownerName === ctx.userName);
  const open = view === "rep" && mine.length ? mine : allOpen;
  const todo = [
    ...drafts.map((p) => ({ key: `d${p.id}`, href: `/app/plans/${p.id}`, text: `Confirm the drafted meeting: ${p.title}`, meta: whenIn(p.scheduledAt, tz) })),
    ...upcoming.filter((p) => !p.hasBrief).slice(0, 4).map((p) => ({ key: `b${p.id}`, href: `/app/plans/${p.id}`, text: `Prepare the brief for ${p.title}`, meta: whenIn(p.scheduledAt, tz) })),
    ...upcoming.filter((p) => p.attendees.some((a) => a.email) && !p.calendarLink).slice(0, 3).map((p) => ({ key: `c${p.id}`, href: `/app/plans/${p.id}`, text: `Book ${p.title} with Google Meet`, meta: whenIn(p.scheduledAt, tz) })),
  ].slice(0, 7);
  const atRisk = allOpen.filter((h) => h.band === "high");
  const pending = proposals.filter((p) => p.status === "pending");
  const titles = { rep: ["Your day", "Your meetings, your deals, and what to do next."], manager: ["Team today", "What’s waiting for your approval, and where the team needs help."], leadership: ["Pipeline overview", "Where the pipeline stands, what’s at risk and how reliable the CRM is."] } as const;
  // Totals in the currency this person chose; deals in a currency with no exchange rate are left out and named below.
  const stageTotals = STAGES.filter((s) => !s.key.startsWith("closed")).map((s) => ({ label: s.label, total: dealTotal(fx, open.filter((h) => h.deal.stage === s.key).map((h) => h.deal)) }));
  const stages = stageTotals.map((s) => ({ label: s.label, value: s.total.amount, text: formatAmount(s.total.amount, fx.target) }));
  const pipeline = dealTotal(fx, allOpen.map((h) => h.deal));
  const moneyNote = totalNote(fx, view === "rep" ? stageTotals.map((s) => s.total) : [pipeline]);
  return (
    <>
      <PageHeader title={titles[view][0]} description={titles[view][1]}
        actions={<div className="flex flex-wrap gap-2"><Link href="/app/copilot" className="btn-secondary"><Bot size={16} aria-hidden /> Ask the Copilot</Link>{can(ctx, "transcript.process") && <><Link href="/app/workspace" className="btn-secondary"><FileSearch size={16} aria-hidden /> Add a transcript</Link><Link href="/app/plans/new" className="btn-primary"><CalendarPlus size={16} aria-hidden /> Plan a meeting</Link></>}</div>} />
      {!health.length && <div className="mb-6"><GetStarted canWork={can(ctx, "transcript.process")} canInvite={can(ctx, "team.invite") && !ctx.isDemo} isOwner={Boolean(ctx.isWorkspaceOwner)} /></div>}

      {ctx.ownerPending && (
        <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-ink bg-surface px-5 py-4">
          <span className="text-sm"><span className="font-bold">Confirm your email to open the Owner console</span>
            <span className="block text-ink-soft">This is a site owner address. Owner rights start once you open the link in the email we sent, or sign in with Google.</span></span>
          <ResendVerification />
        </div>
      )}

      {roleRequests.length > 0 && (
        <Link href="/app/settings#role-changes" className="lift mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-ink bg-surface px-5 py-4">
          <span className="text-sm"><span className="font-bold">{roleRequests.length === 1 ? "A role change is" : `${roleRequests.length} role changes are`} waiting for your confirmation</span>
            <span className="block text-ink-soft">{roleRequests.slice(0, 3).map((r) => `${r.userName} → ${r.to === "rep" ? "Sales person" : r.to === "manager" ? "Sales manager" : r.to === "leadership" ? "Leadership" : "Workspace admin"}`).join(" · ")}</span></span>
          <span className="flex items-center gap-1 text-sm font-bold">Review <ArrowRight size={16} aria-hidden /></span>
        </Link>
      )}

      {slip && (slip.totals.likely_to_slip.count > 0 || slip.totals.at_risk.count > 0) && (
        <Link href="/app/forecast" className="lift mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-ink bg-sun px-6 py-5 text-[#1c1b18]">
          <span className="flex items-center gap-4">
            <TrendingDown size={28} aria-hidden />
            <span>
              <span className="block text-lg font-bold">{slip.totals.likely_to_slip.count} likely to slip · {slip.totals.at_risk.count} at risk</span>
              <span className="block text-sm">{formatAmount(slip.totals.likely_to_slip.amount + slip.totals.at_risk.amount, slip.money.currency)} closing in the next 90 days needs attention{slip.topReasons[0] ? ` — most often: ${slip.topReasons[0].title.toLowerCase()}` : ""}.</span>
            </span>
          </span>
          <span className="flex items-center gap-1 text-sm font-bold">See deals and reasons <ArrowRight size={16} aria-hidden /></span>
        </Link>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {view === "rep" ? (
          <>
            <Stat icon={<CalendarClock size={18} />} label="Upcoming meetings" value={upcoming.length} detail={`${upcoming.filter((p) => p.hasBrief).length} with a brief ready`} />
            <Stat icon={<ListTodo size={18} />} label="To do" value={todo.length} detail={drafts.length ? `${drafts.length} drafted meeting${drafts.length === 1 ? "" : "s"} to confirm` : "Briefs and bookings"} />
            <Stat icon={<BadgeCheck size={18} />} label="Updates waiting for a manager" value={pending.length} detail="Your CRM changes are applied once approved" />
          </>
        ) : (
          <>
            <Stat icon={<Wallet size={18} />} label="Open pipeline" value={formatAmount(pipeline.amount, fx.target)} detail={`${allOpen.length} open deals`} />
            <Stat icon={<AlertTriangle size={18} />} label="High-risk deals" value={atRisk.length} detail={atRisk[0] ? `Highest: ${atRisk[0].deal.name}` : "None right now"} />
            <Stat icon={<BadgeCheck size={18} />} label="Awaiting approval" value={pending.length} detail={approver ? "Only managers and leadership can approve" : "Proposed CRM updates"} />
          </>
        )}
      </div>
      {moneyNote && <p className="mt-2 text-xs text-ink-faint">{moneyNote}</p>}

      {approver && view !== "rep" && pending.length > 0 && (
        <Card title="Waiting for your approval" className="mt-5" pad={false} actions={<Link className="link text-xs" href="/app/approvals">Approval center</Link>}>
          <table className="table"><tbody>
            {pending.slice(0, 5).map((p) => (
              <tr key={p.id}>
                <td><Link className="link" href={`/app/meetings/${p.meetingId}#review`}>{p.accountName} · {p.dealName}</Link><span className="block text-xs text-ink-faint">{p.meetingTitle} · {p.changeCount} change{p.changeCount === 1 ? "" : "s"}{p.reviewCount ? `, ${p.reviewCount} to check` : ""}</span></td>
                <td className="text-right"><Link href={`/app/meetings/${p.meetingId}#review`} className="btn-secondary !py-1.5 !text-xs">Review</Link></td>
              </tr>
            ))}
          </tbody></table>
        </Card>
      )}

      {todo.length > 0 && view !== "leadership" && (
        <Card title={<span className="flex items-center gap-2"><ListTodo size={16} aria-hidden /> To do before your next calls</span>} className="mt-5" pad={false}>
          <ul className="divide-y divide-line">
            {todo.map((t) => <li key={t.key}><Link href={t.href} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm hover:bg-brand-soft"><span className="font-semibold">{t.text}</span><span className="text-xs text-ink-faint">{t.meta}</span></Link></li>)}
          </ul>
        </Card>
      )}

      <Card title="Next meetings" className="mt-5" pad={false} actions={<Link className="link text-xs" href="/app/plans">All meetings</Link>}>
        {upcoming.length ? (
          <table className="table"><tbody>
            {upcoming.slice(0, 4).map((p) => (
              <tr key={p.id}>
                <td><Link className="link" href={`/app/plans/${p.id}`}>{p.title}</Link><span className="block text-xs text-ink-faint">{p.accountName} · {whenIn(p.scheduledAt, tz)}</span></td>
                <td className="text-right whitespace-nowrap">{p.meetLink && <Badge tone="ok">Meet</Badge>} {p.hasBrief ? <Badge tone="brand">Brief ready</Badge> : <Badge tone="warn">No brief yet</Badge>}</td>
              </tr>
            ))}
          </tbody></table>
        ) : <Empty title="No meetings planned" hint="Plan your next customer meeting to get questions, risks and next actions before the call." href="/app/plans/new" action="Plan a meeting" />}
      </Card>
      {view !== "rep" && <div className="mt-5 grid gap-5 lg:grid-cols-[20rem_1fr]">
        <Card title="CRM reliability" actions={<Link className="link flex items-center gap-1 text-xs" href="/app/reliability">Details <ArrowRight size={13} aria-hidden /></Link>}>
          <div className="grid place-items-center gap-3 py-2 text-center"><ScoreRing score={report.score} label="CRM reliability" /><p className="text-xs text-ink-faint">Counted from your stored records</p></div>
        </Card>
        <Card title="Open pipeline by stage"><div className="flex h-full flex-col justify-center"><Bars rows={stages} /></div></Card>
      </div>}
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title={view === "rep" && mine.length ? "Your deals needing attention" : "Deals needing attention"} pad={false} actions={<Link className="link text-xs" href="/app/pipeline">Pipeline health</Link>}>
          {open.length ? (
            <table className="table"><tbody>
              {open.slice(0, 5).map((h) => (
                <tr key={h.deal.id}>
                  <td><Link className="link" href={`/app/deals/${h.deal.id}`}>{h.deal.name}</Link><span className="block text-xs text-ink-faint">{h.actions[0]?.title ?? "No action needed"}</span></td>
                  <td className="text-right whitespace-nowrap"><Status value={h.band} /> <span className="tabular-nums text-ink-faint">{h.score}</span></td>
                </tr>
              ))}
            </tbody></table>
          ) : <Empty title="No open deals yet" />}
        </Card>
        <Card title="Recent meetings" pad={false}>
          {meetings.length ? (
            <table className="table"><tbody>
              {meetings.map((m) => (
                <tr key={m.id}><td><Link className="link" href={`/app/meetings/${m.id}`}>{m.title}</Link><span className="mt-1 block"><EngineBadge engine={m.engine} /></span></td><td className="text-right">{m.proposalStatus && <Status value={m.proposalStatus} />}</td></tr>
              ))}
            </tbody></table>
          ) : <Empty title="No meetings yet" hint="Analyze a transcript to see evidence and CRM proposals." href="/app/workspace" action="Start" />}
        </Card>
      </div>
      <Card title="Latest activity" pad={false} className="mt-5"><AuditList events={audit} /></Card>
    </>
  );
}
