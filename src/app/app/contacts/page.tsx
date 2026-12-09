import { Card, Empty, PageHeader } from "@/components/ui";
import { listContacts } from "@/lib/crm/repository";
import { withTenant } from "@/lib/db/client";
import { pageContext } from "@/lib/server/context";

export const metadata = { title: "Contacts" };

export default async function Contacts({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await pageContext();
  const search = (await searchParams).q?.slice(0, 100) || undefined;
  const contacts = await withTenant(ctx.orgId, (q) => listContacts(q, { search }));
  return (
    <>
      <PageHeader title="Contacts" description="Contact names help identify which transcript speakers are customers." actions={<form className="flex gap-2"><input name="q" defaultValue={search} placeholder="Search contacts" aria-label="Search contacts" className="input" /><button className="btn-secondary">Search</button></form>} />
      <Card pad={false}>
        {contacts.length ? (
          <table className="table">
            <thead><tr><th>Name</th><th>Account</th><th className="hidden md:table-cell">Email</th><th>Buying role</th></tr></thead>
            <tbody>{contacts.map((c) => (
              <tr key={c.id}><td className="font-medium">{c.fullName}<span className="block text-xs font-normal text-ink-faint">{c.title}</span></td><td>{c.accountName}</td><td className="hidden text-ink-soft md:table-cell">{c.email ?? "Unknown"}</td><td>{c.buyingRole ?? "Unknown"}</td></tr>
            ))}</tbody>
          </table>
        ) : <Empty title="No contacts found" />}
      </Card>
    </>
  );
}
