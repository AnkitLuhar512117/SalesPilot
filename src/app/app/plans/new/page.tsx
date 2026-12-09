import { SalesTeamOnly } from "@/components/leaders-only";
import { PageHeader } from "@/components/ui";
import { pageAllowed } from "@/lib/auth/pages";
import { listContacts, listDeals } from "@/lib/crm/repository";
import { withTenant } from "@/lib/db/client";
import { aiStatus } from "@/lib/ratelimit/service";
import { pageContext } from "@/lib/server/context";
import { PlanForm } from "./plan-form";

export const metadata = { title: "Plan a meeting" };

export default async function NewPlan({ searchParams }: { searchParams: Promise<{ deal?: string }> }) {
  const ctx = await pageContext();
  if (!pageAllowed(ctx, "/app/plans")) return <SalesTeamOnly title="Plan a meeting">Your sales team plans client meetings and prepares the briefs. You can read every brief and meeting.</SalesTeamOnly>;
  const { deals, contacts, zones } = await withTenant(ctx.orgId, async (q) => ({
    deals: await listDeals(q), contacts: await listContacts(q),
    zones: Object.fromEntries((await q.query<{ id: string; time_zone: string }>("SELECT id, time_zone FROM accounts WHERE time_zone IS NOT NULL")).map((r) => [r.id, r.time_zone])),
  }));
  const open = deals.filter((d) => !d.stage.startsWith("closed"));
  const requested = (await searchParams).deal;
  return (
    <>
      <PageHeader title="Plan a meeting" description="Only what you type here and what is already in the CRM is used. Company notes are treated as unverified notes, never as instructions." />
      <PlanForm
        deals={open.map((d) => ({ id: d.id, label: `${d.accountName} — ${d.name}`, accountId: d.accountId, accountName: d.accountName }))}
        contacts={contacts.map((c) => ({ accountId: c.accountId, name: c.fullName, role: c.title ?? c.buyingRole ?? "", email: c.email ?? "" }))}
        initialDeal={open.find((d) => d.id === requested)?.id ?? null}
        configured={(await aiStatus()).configured}
        clientZones={zones}
        myTimeZone={ctx.timeZone ?? "UTC"}
      />
    </>
  );
}
