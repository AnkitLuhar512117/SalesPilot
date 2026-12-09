import { ProposalTable } from "@/components/proposal-table";
import { Card, PageHeader } from "@/components/ui";
import { pageContext } from "@/lib/server/context";
import { listProposals } from "@/lib/services/meetings";

export const metadata = { title: "CRM proposals" };

export default async function Proposals() {
  const proposals = await listProposals(await pageContext());
  return (
    <>
      <PageHeader title="CRM proposal center" description="Every suggested CRM change, in any state. A proposal changes nothing until a person approves it." />
      <Card pad={false}><ProposalTable proposals={proposals} empty="No proposals yet" /></Card>
    </>
  );
}
