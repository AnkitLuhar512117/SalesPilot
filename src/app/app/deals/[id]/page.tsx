import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Empty, PageHeader, Status, when } from "@/components/ui";
import { dealCurrency, moneyView, showAmount } from "@/lib/money/fx";
import { listActivities, listHistory } from "@/lib/crm/repository";
import { withTenant } from "@/lib/db/client";
import { dealHealth } from "@/lib/intelligence/service";
import { stageLabel, WRITABLE_FIELDS, type WritableField } from "@/lib/policy/engine";
import { currentValue } from "@/lib/proposals/generate";
import { displayValue } from "@/lib/proposals/display";
import { pageContext } from "@/lib/server/context";
import { listMeetings } from "@/lib/services/meetings";

export const metadata = { title: "Deal" };

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageContext();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const health = (await dealHealth(ctx, id))[0];
  if (!health) notFound();
  const { deal } = health;
  const [activities, history] = await withTenant(ctx.orgId, async (q) => [await listActivities(q, id), await listHistory(q, id)] as const);
  const meetings = await listMeetings(ctx, { dealId: id });
  const fx = await moneyView(ctx);
  return (
    <>
      <PageHeader title={deal.name} description={`${deal.accountName} · ${stageLabel(deal.stage)} · deal value ${showAmount(fx, deal.amount, dealCurrency(fx, deal))} · record version ${deal.version}`} actions={<Link className="btn-secondary" href={`/app/prep?deal=${deal.id}`}>Prepare for a call</Link>} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="CRM record" pad={false}>
          <table className="table"><tbody>
            {(Object.keys(WRITABLE_FIELDS) as WritableField[]).map((f) => (
              <tr key={f}><td className="w-44 text-ink-soft">{WRITABLE_FIELDS[f].label}</td><td className="whitespace-pre-line">{f === "budget_amount" && deal.budgetAmount !== null ? showAmount(fx, deal.budgetAmount, deal.budgetCurrency ?? fx.base) : displayValue(f, currentValue(deal, f))}</td></tr>
            ))}
          </tbody></table>
        </Card>
        <div className="space-y-5">
          <Card title={<span className="flex items-center gap-2">Risk <Status value={health.band} /> {health.score}/100</span>}>
            <ul className="space-y-2 text-sm">{health.risks.map((r) => <li key={r.ruleId}><Status value={r.severity} /> <strong>{r.title}</strong> <span className="text-xs text-ink-faint">{r.ruleId}</span><span className="block text-ink-soft">{r.explanation}</span></li>)}{!health.risks.length && <li>No open risks.</li>}</ul>
          </Card>
          <Card title="Next best actions">
            <ol className="space-y-2 text-sm">{health.actions.map((a) => <li key={a.ruleId}><strong>{a.title}</strong><span className="block text-ink-soft">{a.rationale}</span></li>)}{!health.actions.length && <li>No action recommended.</li>}</ol>
          </Card>
        </div>
      </div>
      <Card title="Deal history" pad={false} className="mt-5">
        {history.length ? (
          <table className="table"><thead><tr><th>Field</th><th>Previous</th><th>New</th><th>By</th></tr></thead><tbody>
            {history.map((h) => <tr key={h.id}><td>{WRITABLE_FIELDS[h.field as WritableField]?.label ?? h.field}</td><td className="whitespace-pre-line text-ink-faint">{displayValue(h.field, h.oldValue)}</td><td className="whitespace-pre-line">{displayValue(h.field, h.newValue)}</td><td className="text-xs text-ink-soft">{h.changedBy}<span className="block">{when(h.changedAt)}</span></td></tr>)}
          </tbody></table>
        ) : <Empty title="No changes recorded" />}
      </Card>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="Activities"><ul className="space-y-2 text-sm">{activities.map((a) => <li key={a.id}><span className="text-xs text-ink-faint uppercase">{a.kind}</span> {a.summary}<span className="block text-xs text-ink-faint">{when(a.occurredAt)}{a.dueDate ? ` · due ${a.dueDate}` : ""}</span></li>)}{!activities.length && <li>No activity.</li>}</ul></Card>
        <Card title="Meetings"><ul className="space-y-2 text-sm">{meetings.map((m) => <li key={m.id}><Link className="link" href={`/app/meetings/${m.id}`}>{m.title}</Link></li>)}{!meetings.length && <li><Link className="link" href="/app/workspace">Process the first transcript</Link></li>}</ul></Card>
      </div>
    </>
  );
}
