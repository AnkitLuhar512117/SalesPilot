import { ProposalTable } from "@/components/proposal-table";
import { Card, PageHeader } from "@/components/ui";
import { can, ROLE_LABELS } from "@/lib/auth/context";
import { pageContext } from "@/lib/server/context";
import { listProposals } from "@/lib/services/meetings";

export const metadata = { title: "Approval center" };

export default async function Approvals() {
  const ctx = await pageContext();
  const all = await listProposals(ctx);
  const waiting = all.filter((p) => ["pending", "failed", "applying"].includes(p.status));
  const decided = all.filter((p) => !waiting.includes(p));
  return (
    <>
      <PageHeader title="Approval center" description="Approval requires a manager or administrator, an explicit confirmation and a 30-minute code." />
      {!can(ctx, "proposal.approve") && <p className="mb-4 rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">You are signed in as {ROLE_LABELS[ctx.role]}. You can read proposals but cannot approve them.</p>}
      <Card title={`Waiting for a decision (${waiting.length})`} pad={false}><ProposalTable proposals={waiting} empty="Nothing is waiting for approval" /></Card>
      {decided.length > 0 && <Card title="Decided" pad={false} className="mt-5"><ProposalTable proposals={decided} empty="" /></Card>}
    </>
  );
}
