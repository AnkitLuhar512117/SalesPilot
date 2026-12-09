import { BadgeCheck, CalendarClock, CalendarPlus, FileText, Mail, MessagesSquare, PencilLine, Send, Video } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageHeader, Stat, money, whenIn } from "@/components/ui";
import { can } from "@/lib/auth/context";
import { AppError } from "@/lib/errors";
import { pageContext } from "@/lib/server/context";
import { clientMap, type TimelineKind } from "@/lib/services/clients";
import { BrainMap } from "./brain-map";

export const metadata = { title: "Client" };

const KIND: Record<TimelineKind, [typeof Mail, string]> = {
  plan: [CalendarClock, "Meeting planned"], meeting: [MessagesSquare, "Meeting held"], follow_up: [Send, "Follow-up"], proposal: [FileText, "CRM update proposed"],
  approval: [BadgeCheck, "Decision"], crm_change: [PencilLine, "CRM change"], document: [FileText, "Note or file"], booking: [Video, "Calendar"],
};

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageContext();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await clientMap(ctx, id).catch((e) => { if (e instanceof AppError && e.code === "not_found") notFound(); throw e; });
  const tz = ctx.timeZone ?? "UTC";
  const upcoming = data.timeline.filter((t) => t.upcoming).reverse();
  const past = data.timeline.filter((t) => !t.upcoming);
  const months = [...new Set(past.map((t) => t.at.slice(0, 7)))];
  const firstDeal = data.branches.find((b) => b.key === "deals")?.nodes[0];
  return (
    <>
      <PageHeader title={data.account.name} description={[data.account.industry, data.account.website].filter(Boolean).join(" · ") || "Client"}
        actions={can(ctx, "transcript.process") && firstDeal ? <Link href={`/app/plans/new?deal=${firstDeal.id}`} className="btn-primary"><CalendarPlus size={15} aria-hidden /> Plan a meeting</Link> : undefined} />
      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Deals" value={data.summary.deals} detail={data.summary.isNew ? "New client: no meeting yet" : undefined} />
        <Stat label="Open value" value={money(data.summary.openValue, data.summary.currency)} detail={data.summary.valueNote ?? undefined} />
        <Stat label="Meetings held" value={data.summary.meetingsHeld} detail={data.summary.nextMeetingAt ? `Next: ${whenIn(data.summary.nextMeetingAt, tz)}` : "Nothing planned"} />
        <Stat label="Waiting for approval" value={data.summary.pendingApprovals} />
      </div>

      <Card title="Client map" className="mt-5" actions={<span className="text-xs text-ink-faint">Choose a branch to open it</span>}>
        <BrainMap client={data.account.name} branches={data.branches} />
      </Card>

      <Card title="Timeline" className="mt-5">
        {upcoming.length > 0 && (
          <div className="mb-6">
            <p className="eyebrow mb-2">Coming up</p>
            <ol className="space-y-2">{upcoming.map((t, i) => <Event key={`u${i}`} event={t} tz={tz} />)}</ol>
          </div>
        )}
        {past.length === 0 && !upcoming.length && <p className="text-sm text-ink-faint">Nothing has happened with this client yet. Plan the first meeting to start the timeline.</p>}
        {months.map((m) => (
          <div key={m} className="mb-6 last:mb-0">
            <p className="eyebrow mb-2">{new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</p>
            <ol className="relative space-y-2 border-l border-line pl-5">{past.filter((t) => t.at.startsWith(m)).map((t, i) => <Event key={`${m}${i}`} event={t} tz={tz} rail />)}</ol>
          </div>
        ))}
      </Card>
    </>
  );
}

function Event({ event, tz, rail }: { event: { at: string; kind: TimelineKind; title: string; detail: string | null; link: string | null }; tz: string; rail?: boolean }) {
  const [Icon, label] = KIND[event.kind];
  const body = (
    <span className="flex items-start gap-3">
      <span className={`grid size-8 shrink-0 place-items-center rounded-full border border-line bg-surface ${rail ? "-ml-9" : ""}`}><Icon size={15} aria-hidden /></span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{event.title}</span>
        <span className="block text-xs text-ink-faint">{label} · {whenIn(event.at, tz)}</span>
        {event.detail && <span className="mt-0.5 block text-sm text-ink-soft">{event.detail}</span>}
      </span>
    </span>
  );
  return <li>{event.link ? <Link href={event.link} className="block rounded-xl px-2 py-1.5 hover:bg-brand-soft">{body}</Link> : <div className="px-2 py-1.5">{body}</div>}</li>;
}
