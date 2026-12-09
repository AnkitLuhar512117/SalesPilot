import Link from "next/link";
import { Card, Empty, EngineBadge, PageHeader, Status, whenIn } from "@/components/ui";
import { pageContext } from "@/lib/server/context";
import { listMeetings } from "@/lib/services/meetings";

export const metadata = { title: "Meetings" };

export default async function Meetings() {
  const ctx = await pageContext();
  const meetings = await listMeetings(ctx, { limit: 100 });
  return (
    <>
      <PageHeader title="Meetings" description="Processed conversations with their debriefs and evidence." actions={<Link href="/app/workspace" className="btn-primary">New transcript</Link>} />
      <Card pad={false}>
        {meetings.length ? (
          <table className="table">
            <thead><tr><th>Meeting</th><th>Deal</th><th className="hidden md:table-cell">Held</th><th>Proposal</th></tr></thead>
            <tbody>{meetings.map((m) => (
              <tr key={m.id}>
                <td><Link className="link" href={`/app/meetings/${m.id}`}>{m.title}</Link><span className="mt-1 block"><EngineBadge engine={m.engine} /></span></td>
                <td>{m.dealName}<span className="block text-xs text-ink-faint">{m.accountName}</span></td>
                <td className="hidden text-ink-soft md:table-cell">{whenIn(m.heldAt, ctx.timeZone ?? "UTC")}</td>
                <td>{m.proposalStatus ? <Status value={m.proposalStatus} /> : <span className="text-xs text-ink-faint">No change</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty title="No meetings yet" href="/app/workspace" action="Process a transcript" />}
      </Card>
    </>
  );
}
