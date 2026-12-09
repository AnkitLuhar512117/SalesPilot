import Link from "next/link";
import { Card, PageHeader, Stat, Status, when } from "@/components/ui";
import { dealTotal, formatAmount, moneyView, totalNote } from "@/lib/money/fx";
import { dealHealth } from "@/lib/intelligence/service";
import { STAGES, stageLabel } from "@/lib/policy/engine";
import { pageContext } from "@/lib/server/context";

export const metadata = { title: "Pipeline health" };

export default async function Pipeline() {
  const ctx = await pageContext();
  const [health, fx] = await Promise.all([dealHealth(ctx), moneyView(ctx)]);
  const totals = STAGES.filter((s) => s.key !== "closed_lost").map((s) => ({ stage: s, count: health.filter((h) => h.deal.stage === s.key).length, total: dealTotal(fx, health.filter((h) => h.deal.stage === s.key).map((h) => h.deal)) }));
  const note = totalNote(fx, totals.map((t) => t.total));
  return (
    <>
      <PageHeader title="Pipeline health" description="Risk signals and next best actions come from fixed rules over CRM data. No model scores a deal." />
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {totals.map(({ stage, count, total }) => <Stat key={stage.key} label={stage.label} value={count} detail={formatAmount(total.amount, total.currency)} />)}
      </div>
      {note && <p className="mt-2 text-xs text-ink-faint">{note}</p>}
      <div className="mt-5 space-y-4">
        {health.map((h) => (
          <Card key={h.deal.id} title={<span className="flex flex-wrap items-center gap-2"><Link className="link" href={`/app/deals/${h.deal.id}`}>{h.deal.name}</Link><span className="font-normal text-ink-faint">{stageLabel(h.deal.stage)}</span></span>} actions={<span className="flex items-center gap-2"><Status value={h.band} /><span className="text-sm tabular-nums">{h.score}/100</span></span>}>
            {h.risks.length ? (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Rule</th><th>Severity</th><th>Explanation</th><th className="hidden md:table-cell">Recommended action</th><th className="hidden lg:table-cell">Detected</th></tr></thead>
                <tbody>{h.risks.map((r) => <tr key={r.ruleId}><td className="font-mono text-xs">{r.ruleId}</td><td><Status value={r.severity} /></td><td>{r.explanation}<span className="block text-xs text-ink-faint">{Object.entries(r.supportingData).map(([k, v]) => `${k}: ${v ?? "none"}`).join(" · ")}</span></td><td className="hidden md:table-cell">{r.recommendedAction}</td><td className="hidden text-xs text-ink-faint lg:table-cell">{when(r.detectedAt)}</td></tr>)}</tbody></table></div>
            ) : <p className="text-sm text-ink-soft">{h.deal.stage.startsWith("closed") ? "Closed deal." : "No open risks."}</p>}
          </Card>
        ))}
      </div>
    </>
  );
}
