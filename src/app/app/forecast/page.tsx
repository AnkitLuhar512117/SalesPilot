import { CalendarClock, CalendarPlus } from "lucide-react";
import { LeadersOnly } from "@/components/leaders-only";
import Link from "next/link";
import { Badge, Bars, Card, Empty, money, PageHeader, when, whenIn, type Tone } from "@/components/ui";
import { can } from "@/lib/auth/context";
import { needsAttention, slipReport, SLIP_THRESHOLDS, type Outlook, type SlipDeal } from "@/lib/intelligence/slip";
import { stageLabel } from "@/lib/policy/engine";
import { pageContext } from "@/lib/server/context";
import { PrintButton } from "../plans/[id]/plan-actions";

export const metadata = { title: "Deals at risk" };

const OUTLOOK: Record<Outlook, [Tone, string]> = {
  likely_to_slip: ["bad", "Likely to slip"], at_risk: ["warn", "At risk"], on_track: ["ok", "On track"], no_close_date: ["neutral", "No close date"],
};
const WINDOWS = [["30", "Next 30 days"], ["60", "60 days"], ["90", "90 days"], ["all", "All open deals"]] as const;

function closeText(d: SlipDeal) {
  if (d.daysToClose === null) return "No close date";
  if (d.daysToClose < 0) return `${-d.daysToClose} days overdue`;
  if (d.daysToClose === 0) return "Closes today";
  return `Closes in ${d.daysToClose} days`;
}

function DealRow({ d, write, cur, tz }: { d: SlipDeal; write: boolean; cur: { currency: string; base: string }; tz: string }) {
  const own = d.currency || cur.base;
  const [tone, label] = OUTLOOK[d.outlook];
  const [main, ...rest] = d.reasons;
  return (
    <li className="rounded-2xl border border-line bg-surface p-5 break-inside-avoid">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink-faint">{d.accountName} · {stageLabel(d.stage)} · {d.owner ?? "Unassigned"}</p>
          <Link href={`/app/deals/${d.dealId}`} className="mt-0.5 block text-base font-bold hover:underline hover:decoration-sun hover:decoration-2">{d.dealName}</Link>
        </div>
        <div className="flex items-center gap-3 text-right">
          <div>
            <p className="font-display text-xl font-medium tabular-nums">{d.originalAmount === null ? "No value" : money(d.originalAmount, own)}</p>
            {own !== cur.currency && d.amount !== null && <p className="text-xs text-ink-faint tabular-nums">≈ {money(d.amount, cur.currency)}</p>}
            <p className={`text-xs font-semibold ${d.daysToClose !== null && d.daysToClose < 0 ? "text-bad" : "text-ink-soft"}`}>{closeText(d)}</p>
          </div>
          <Badge tone={tone}>{label}</Badge>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-3" title={`Slip score ${d.score} of 100`}>
        <span className="h-2 flex-1 overflow-hidden rounded-full bg-brand-soft" aria-hidden>
          <span className={`grow-x block h-full rounded-full ${d.score >= SLIP_THRESHOLDS.likely ? "bg-bad" : d.score >= SLIP_THRESHOLDS.atRisk ? "bg-warn" : "bg-ok"}`} style={{ width: `${Math.max(3, d.score)}%` }} />
        </span>
        <span className="w-20 text-right font-mono text-xs text-ink-faint">{d.score}/100</span>
      </div>

      {main ? (
        <div className="mt-4">
          <p className="text-sm"><span className="font-bold">Main reason: {main.title}.</span> <span className="text-ink-soft">{main.detail}</span></p>
          <p className="mt-1 text-sm"><span className="font-semibold">Do next:</span> {main.action}</p>
          {rest.length > 0 && (
            <details className="faq mt-3">
              <summary className="cursor-pointer text-xs font-bold text-ink-soft">+ {rest.length} more reason{rest.length > 1 ? "s" : ""}: {rest.map((r) => r.title).join(" · ")}</summary>
              <ul className="mt-2 space-y-2 border-l-2 border-sun pl-4 text-sm">
                {rest.map((r) => <li key={r.id}><strong>{r.title}.</strong> <span className="text-ink-soft">{r.detail}</span> <span className="block text-xs">→ {r.action}</span></li>)}
              </ul>
            </details>
          )}
        </div>
      ) : <p className="mt-4 text-sm text-ink-soft">No slip signal on the record.</p>}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-soft print:hidden">
        <span className="flex items-center gap-1.5"><CalendarClock size={13} aria-hidden /> {d.nextMeeting ? <>Next meeting {whenIn(d.nextMeeting.at, tz)}{d.nextMeeting.source === "plan" && " (planned in SalesPilot)"}</> : "No next meeting booked"}</span>
        {write && !d.nextMeeting && <Link href={`/app/plans/new?deal=${d.dealId}`} className="link flex items-center gap-1"><CalendarPlus size={13} aria-hidden /> Plan a meeting</Link>}
      </div>
    </li>
  );
}

export default async function Forecast({ searchParams }: { searchParams: Promise<{ window?: string }> }) {
  const ctx = await pageContext();
  if (!can(ctx, "pipeline.oversee")) return <LeadersOnly title="Deals at risk">This team-wide view is limited to leaders.</LeadersOnly>;
  const raw = (await searchParams).window ?? "90";
  const choice = WINDOWS.find(([v]) => v === raw)?.[0] ?? "90";
  const report = await slipReport(ctx, choice === "all" ? null : Number(choice));
  const t = report.totals;
  const write = can(ctx, "transcript.process");
  const risky = report.deals.filter(needsAttention);
  const others = report.deals.filter((d) => !risky.includes(d));

  return (
    <>
      <PageHeader title="Deals at risk of slipping"
        description="Which open deals may miss their close date, and the reason why. Worked out by fixed rules from your CRM records. Every reason shows the data behind it. It is not a statistical forecast."
        actions={<div className="print:hidden"><PrintButton /></div>} />

      <nav aria-label="Close-date window" className="mb-6 flex flex-wrap gap-2 print:hidden">
        {WINDOWS.map(([value, label]) => (
          <Link key={value} href={`/app/forecast?window=${value}`} aria-current={choice === value ? "page" : undefined}
            className={`rounded-full border px-4 py-1.5 text-sm font-semibold transition-colors ${choice === value ? "border-ink bg-sun text-[#1c1b18]" : "border-line bg-surface text-ink-soft hover:border-ink"}`}>{label}</Link>
        ))}
      </nav>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(["likely_to_slip", "at_risk", "on_track", "no_close_date"] as Outlook[]).map((o) => (
          <div key={o} className={`rounded-2xl border p-5 ${o === "likely_to_slip" ? "border-2 border-ink bg-surface" : "border-line bg-surface"}`}>
            <Badge tone={OUTLOOK[o][0]}>{OUTLOOK[o][1]}</Badge>
            <p className="mt-3 font-display text-4xl font-medium tabular-nums">{t[o].count}</p>
            <p className="text-sm text-ink-soft">{t[o].count === 1 ? "deal" : "deals"} · {money(t[o].amount, report.money.currency)}</p>
          </div>
        ))}
      </div>
      {report.money.note && <p className="mt-2 text-xs text-ink-faint">{report.money.note}</p>}

      {!report.deals.length ? (
        <Card className="mt-6"><Empty title="No open deals in this window" hint="Try a wider window, or add deals and meetings first." /></Card>
      ) : (
        <>
          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <Card title="Why deals are at risk">
              {report.topReasons.length ? (
                <Bars labelWidth="minmax(8rem,13rem)" rows={report.topReasons.slice(0, 7).map((r) => ({ label: r.title, value: r.deals, text: `${r.deals} · ${money(r.amount, report.money.currency)}` }))} />
              ) : <p className="text-sm text-ink-soft">No deal in this window is at risk.</p>}
              <p className="mt-4 text-xs text-ink-faint">Number of at-risk deals each reason applies to, and their combined value. A deal can have several reasons.</p>
            </Card>
            <Card title="By owner" pad={false}>
              {report.byOwner.length ? (
                <table className="table">
                  <thead><tr><th>Owner</th><th className="text-right">Likely to slip</th><th className="text-right">At risk</th><th className="text-right">Value at risk</th></tr></thead>
                  <tbody>{report.byOwner.map((o) => <tr key={o.owner}><td className="font-semibold">{o.owner}</td><td className="text-right tabular-nums">{o.likely}</td><td className="text-right tabular-nums">{o.atRisk}</td><td className="text-right tabular-nums">{money(o.amountAtRisk, report.money.currency)}</td></tr>)}</tbody>
                </table>
              ) : <p className="p-5 text-sm text-ink-soft">Nobody has an at-risk deal in this window.</p>}
            </Card>
          </div>

          {risky.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-3 !font-sans text-sm font-bold">Needs attention <span className="font-normal text-ink-faint">· {risky.length}</span></h2>
              <ul className="space-y-3">{risky.map((d) => <DealRow key={d.dealId} d={d} write={write} cur={report.money} tz={ctx.timeZone ?? "UTC"} />)}</ul>
            </section>
          )}
          {others.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-3 !font-sans text-sm font-bold">Everything else <span className="font-normal text-ink-faint">· {others.length}</span></h2>
              <ul className="space-y-3">{others.map((d) => <DealRow key={d.dealId} d={d} write={write} cur={report.money} tz={ctx.timeZone ?? "UTC"} />)}</ul>
            </section>
          )}
        </>
      )}

      <details className="faq mt-8 rounded-2xl border border-line bg-surface p-5 text-sm">
        <summary className="cursor-pointer font-bold">How the outlook is worked out</summary>
        <div className="mt-3 space-y-2 text-ink-soft">
          <p>Each open deal earns points for warning signs on its record: a close date that has passed (50) or is near while the deal is still early (30), a close date that keeps moving, a quiet customer (20 each), no decision-maker or budget (8–15), overdue promises or next steps (15), a stalled stage (12), no next meeting (10), a competitor or an unapproved CRM update (5). A deal with no close date gets 15 and is listed under “Needs attention” once it reaches {SLIP_THRESHOLDS.atRisk} points.</p>
          <p>{SLIP_THRESHOLDS.likely}+ points is <strong>likely to slip</strong>, {SLIP_THRESHOLDS.atRisk}–{SLIP_THRESHOLDS.likely - 1} is <strong>at risk</strong>, below that is <strong>on track</strong>. A meeting planned in SalesPilot counts as a next meeting. The score is capped at 100.</p>
          <p>Generated {when(report.generatedAt)}. Amounts are deal values from the CRM; deals without a value count as zero.</p>
        </div>
      </details>
    </>
  );
}
