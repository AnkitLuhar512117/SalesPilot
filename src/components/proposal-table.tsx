import Link from "next/link";
import type { listProposals } from "@/lib/services/meetings";
import { Empty, EngineBadge, Status, when } from "./ui";

export function ProposalTable({ proposals, empty }: { proposals: Awaited<ReturnType<typeof listProposals>>; empty: string }) {
  if (!proposals.length) return <Empty title={empty} href="/app/workspace" action="Process a transcript" />;
  return (
    <table className="table">
      <thead><tr><th>Proposal</th><th>Changes</th><th className="hidden md:table-cell">Created</th><th>Status</th></tr></thead>
      <tbody>{proposals.map((p) => (
        <tr key={p.id}>
          <td><Link className="link" href={`/app/meetings/${p.meetingId}#review`}>{p.dealName}</Link><span className="block text-xs text-ink-faint">{p.meetingTitle}</span><span className="mt-1 block"><EngineBadge engine={p.engine} /></span></td>
          <td>{p.changeCount}{p.reviewCount > 0 && <span className="block text-xs text-warn">{p.reviewCount} need review</span>}</td>
          <td className="hidden text-ink-soft md:table-cell">{when(p.createdAt)}</td>
          <td><Status value={p.status} /></td>
        </tr>
      ))}</tbody>
    </table>
  );
}
