import Link from "next/link";
import { Card, Status, when } from "@/components/ui";
import type { HistoryEntry } from "@/lib/crm/repository";
import type { DealHealth } from "@/lib/intelligence/service";
import { WRITABLE_FIELDS, type WritableField } from "@/lib/policy/engine";
import { displayValue } from "@/lib/proposals/generate";

export function Impact({ health, history }: { health: DealHealth; history: HistoryEntry[] }) {
  return (
    <div className="rise grid gap-5 lg:grid-cols-2">
      <Card title="What changed in the CRM" pad={false} actions={<Link className="link text-xs" href={`/app/deals/${health.deal.id}`}>Open deal</Link>}>
        <table className="table">
          <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td className="font-medium">{WRITABLE_FIELDS[h.field as WritableField]?.label ?? h.field}<span className="block text-xs font-normal text-ink-faint">{h.changedBy} · {when(h.changedAt)}</span></td>
                <td className="whitespace-pre-line text-ink-faint">{displayValue(h.field, h.oldValue)}</td>
                <td className="whitespace-pre-line">{displayValue(h.field, h.newValue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title={<span className="flex items-center gap-2">Recalculated risk <Status value={health.band} /> <span className="tabular-nums">{health.score}/100</span></span>}>
        <h3 className="eyebrow mb-1">Open risks</h3>
        <ul className="space-y-1.5 text-sm">{health.risks.map((r) => <li key={r.ruleId}><Status value={r.severity} /> <strong>{r.ruleId}</strong> {r.explanation}</li>)}{!health.risks.length && <li>None.</li>}</ul>
        <h3 className="eyebrow mt-4 mb-1">Next best actions</h3>
        <ol className="space-y-1.5 text-sm">{health.actions.map((a) => <li key={a.ruleId}><strong>{a.title}.</strong> <span className="text-ink-soft">{a.rationale}</span></li>)}{!health.actions.length && <li>No action recommended.</li>}</ol>
      </Card>
    </div>
  );
}
