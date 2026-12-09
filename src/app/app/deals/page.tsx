import Link from "next/link";
import { ApiForm } from "@/components/actions";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { moneyView, showAmount } from "@/lib/money/fx";
import { can } from "@/lib/auth/context";
import { listDeals } from "@/lib/crm/repository";
import { withTenant } from "@/lib/db/client";
import { formatDate } from "@/lib/domain/values";
import { pageContext } from "@/lib/server/context";
import { stageLabel } from "@/lib/policy/engine";

export const metadata = { title: "Deals" };

export default async function Deals({ searchParams }: { searchParams: Promise<{ q?: string; account?: string }> }) {
  const ctx = await pageContext();
  const params = await searchParams;
  const search = params.q?.slice(0, 100) || undefined;
  const accountId = /^[0-9a-f-]{36}$/i.test(params.account ?? "") ? params.account : undefined;
  const [deals, fx] = await Promise.all([withTenant(ctx.orgId, (q) => listDeals(q, { search, accountId })), moneyView(ctx)]);
  return (
    <>
      <PageHeader title="Deals" description="Opportunities in your CRM." actions={<form className="flex gap-2"><input name="q" defaultValue={search} placeholder="Search deals" aria-label="Search deals" className="input" /><button className="btn-secondary">Search</button></form>} />
      <Card pad={false}>
        {deals.length ? (
          <table className="table">
            <thead><tr><th>Deal</th><th>Stage</th><th>Budget</th><th className="hidden md:table-cell">Expected close</th><th className="hidden md:table-cell">Decision-maker</th></tr></thead>
            <tbody>{deals.map((d) => (
              <tr key={d.id}>
                <td><Link className="link" href={`/app/deals/${d.id}`}>{d.name}</Link><span className="block text-xs text-ink-faint">{d.accountName}</span></td>
                <td><Badge tone="brand">{stageLabel(d.stage)}</Badge></td>
                <td className="tabular-nums">{showAmount(fx, d.budgetAmount, d.budgetCurrency ?? fx.base)}</td>
                <td className="hidden md:table-cell">{d.expectedCloseDate ? formatDate(d.expectedCloseDate) : "Unknown"}</td>
                <td className="hidden md:table-cell">{d.decisionMaker ?? "Unknown"}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty title="No deals found" />}
      </Card>
      {can(ctx, "transcript.process") && (
        <Card title="Add a deal" className="mt-5 max-w-lg">
          <ApiForm path="deals" submit="Create deal" done="Deal created." fields={[{ name: "accountName", label: "Account name", required: true, maxLength: 120 }, { name: "dealName", label: "Deal name", required: true, maxLength: 120 }, { name: "contactName", label: "Customer contact name (optional)", maxLength: 80 }]} />
        </Card>
      )}
    </>
  );
}
