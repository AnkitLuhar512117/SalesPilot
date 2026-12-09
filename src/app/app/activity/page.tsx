import Link from "next/link";
import { AuditList } from "@/components/audit-list";
import { LeadersOnly } from "@/components/leaders-only";
import { Badge, Card, PageHeader } from "@/components/ui";
import { pageAllowed } from "@/lib/auth/pages";
import { listAudit, verifyAuditChain } from "@/lib/audit/service";
import { pageContext } from "@/lib/server/context";

export const metadata = { title: "Audit & activity" };

const FILTERS = [["", "All"], ["proposal.", "Proposals"], ["approval.", "Approvals"], ["crm.", "CRM"], ["transcript.", "Transcripts"], ["guardrail.", "Guardrails"]] as const;

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const ctx = await pageContext();
  if (!pageAllowed(ctx, "/app/activity")) return <LeadersOnly title="Audit & activity">The full record of who changed what across the workspace is for the people who oversee it. Each meeting still shows its own history.</LeadersOnly>;
  const requested = (await searchParams).type;
  const type = FILTERS.find(([k]) => k === requested)?.[0] || undefined;
  const [events, chain] = await Promise.all([listAudit(ctx, { action: type, limit: 200 }), verifyAuditChain(ctx)]);
  return (
    <>
      <PageHeader title="Audit & activity" description="Append-only and hash-chained. The application role cannot update or delete these rows." actions={<Badge tone={chain.valid ? "ok" : "bad"}>{chain.valid ? `Hash chain intact · ${chain.events} events` : "Hash chain broken"}</Badge>} />
      <div className="mb-3 flex flex-wrap gap-2">{FILTERS.map(([key, label]) => <Link key={key} href={key ? `?type=${key}` : "/app/activity"} className={(type ?? "") === key ? "btn-primary py-1 text-xs" : "btn-secondary py-1 text-xs"}>{label}</Link>)}</div>
      <Card pad={false}><AuditList events={events} /></Card>
    </>
  );
}
