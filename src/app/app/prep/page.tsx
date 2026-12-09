import { ApiForm } from "@/components/actions";
import { Card, PageHeader } from "@/components/ui";
import { can } from "@/lib/auth/context";
import { listDeals } from "@/lib/crm/repository";
import { withTenant } from "@/lib/db/client";
import { aiStatus } from "@/lib/ratelimit/service";
import { pageContext } from "@/lib/server/context";
import { PrepAgent } from "./prep-agent";

export const metadata = { title: "Sales prep" };

export default async function Prep({ searchParams }: { searchParams: Promise<{ deal?: string }> }) {
  const ctx = await pageContext();
  const deals = await withTenant(ctx.orgId, (q) => listDeals(q));
  const requested = (await searchParams).deal;
  const initial = deals.find((d) => d.id === requested)?.id ?? deals[0]?.id ?? "";
  const accounts = [...new Map(deals.map((d) => [d.accountId, d.accountName]))];
  const ai = await aiStatus();
  return (
    <>
      <PageHeader title="Call preparation" description="A pre-call brief where every factual line cites its source. It only reads the CRM." />
      <PrepAgent deals={deals.map((d) => ({ id: d.id, label: `${d.accountName} — ${d.name}` }))} initial={initial} configured={ai.configured} />
      {can(ctx, "transcript.process") && accounts.length > 0 && (
        <Card title="Add a source" className="mt-5 max-w-xl">
          <ApiForm path="prep/documents" submit="Add source" done="Added. Generate the brief again to include it." fields={[
            { name: "accountId", label: "Account", options: accounts, required: true },
            { name: "kind", label: "Type", options: [["note", "Note (N)"], ["document", "Document (D)"], ["research", "External research you pasted (W)"]], required: true },
            { name: "title", label: "Title", required: true, maxLength: 120 },
            { name: "content", label: "Content", textarea: true, required: true, maxLength: 4000 },
          ]} />
        </Card>
      )}
    </>
  );
}
