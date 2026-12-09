import Link from "next/link";
import { Card, Empty, PageHeader } from "@/components/ui";
import { can } from "@/lib/auth/context";
import { listAccounts } from "@/lib/crm/repository";
import { withTenant } from "@/lib/db/client";
import { pageContext } from "@/lib/server/context";
import { FactCell } from "./account-facts";

export const metadata = { title: "Accounts" };

export default async function Accounts({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await pageContext();
  const search = (await searchParams).q?.slice(0, 100) || undefined;
  const accounts = await withTenant(ctx.orgId, (q) => listAccounts(q, { search }));
  const canEdit = can(ctx, "transcript.process");
  return (
    <>
      <PageHeader title="Accounts" description="The companies in your CRM. A missing region is guessed from the client’s time zone, website or email address, and a missing industry from the company’s name; set either with the pencil." actions={<form className="flex gap-2"><input name="q" defaultValue={search} placeholder="Search accounts" aria-label="Search accounts" className="input" /><button className="btn-secondary">Search</button></form>} />
      <Card pad={false}>
        {accounts.length ? (
          <table className="table">
            <thead><tr><th>Account</th><th>Industry</th><th className="hidden md:table-cell">Region</th><th>Deals</th></tr></thead>
            <tbody>{accounts.map((a) => (
              <tr key={a.id}><td><Link className="link" href={`/app/deals?account=${a.id}`}>{a.name}</Link><span className="block max-w-md text-xs text-ink-faint">{a.description}</span></td><td><FactCell accountId={a.id} field="industry" value={a.industry} guess={a.industryGuess} canEdit={canEdit} /></td><td className="hidden md:table-cell"><FactCell accountId={a.id} field="region" value={a.region} guess={a.regionGuess} canEdit={canEdit} /></td><td>{a.dealCount}</td></tr>
            ))}</tbody>
          </table>
        ) : <Empty title="No accounts found" />}
      </Card>
    </>
  );
}
