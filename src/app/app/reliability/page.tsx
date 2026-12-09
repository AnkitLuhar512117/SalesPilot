import { LeadersOnly } from "@/components/leaders-only";
import { Card, PageHeader, ScoreRing } from "@/components/ui";
import { pageAllowed } from "@/lib/auth/pages";
import { reliabilityReport } from "@/lib/intelligence/reliability";
import { pageContext } from "@/lib/server/context";

export const metadata = { title: "CRM reliability" };

export default async function Reliability() {
  const ctx = await pageContext();
  if (!pageAllowed(ctx, "/app/reliability")) return <LeadersOnly title="CRM reliability">How complete and trustworthy the whole team’s CRM is, for the people who look after it.</LeadersOnly>;
  const report = await reliabilityReport(ctx);
  return (
    <>
      <PageHeader title="CRM reliability" description="Every figure is counted from stored records. Model confidence is never used." />
      <Card><div className="flex flex-wrap items-center gap-6"><ScoreRing score={report.score} label="CRM reliability" /><div className="max-w-md"><p className="font-display text-xl">Overall reliability</p><p className="mt-1 text-sm text-ink-soft">{report.scoreFormula}</p></div></div></Card>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {report.metrics.map((m) => (
          <div key={m.key} className="card lift flex flex-col p-5">
            <p className="text-xs font-bold text-ink-faint">{m.label}</p>
            <p className="mt-2 font-display text-3xl font-semibold tabular-nums">{m.value === null ? "No data" : m.unit === "percent" ? `${m.value}%` : m.value}</p>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{m.detail}</p>
            <div className="mt-auto pt-4">
              {m.unit === "percent" && m.value !== null && <div className="mb-2.5 h-1.5 rounded-full bg-brand-soft" aria-hidden><div className="grow-x h-full rounded-full bg-brand" style={{ width: `${m.value}%` }} /></div>}
              <p className="border-t border-line pt-2.5 text-xs text-ink-faint">{m.formula}</p>
            </div>
          </div>
        ))}
      </div>
      <Card title="Invalid stage progression" className="mt-5">
        <ul className="space-y-1.5 text-sm">{report.invalidStages.map((i) => <li key={i.deal}><strong>{i.deal}:</strong> {i.reason}</li>)}{!report.invalidStages.length && <li>No deals are in a stage without its prerequisites.</li>}</ul>
      </Card>
    </>
  );
}
