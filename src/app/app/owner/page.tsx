import { Activity, Building2, FileText, Users } from "lucide-react";
import { notFound } from "next/navigation";
import { Badge, Card, Empty, PageHeader, Stat, when } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/auth/context";
import type { Role } from "@/lib/domain/types";
import { ownerOverview } from "@/lib/owner/service";
import { aiStatus } from "@/lib/ratelimit/service";
import { pageContext } from "@/lib/server/context";

export const metadata = { title: "Owner console" };

export default async function Owner() {
  const ctx = await pageContext();
  if (!ctx.isOwner) notFound();
  const [data, ai] = await Promise.all([ownerOverview(ctx), aiStatus()]);
  const t = data.totals;
  return (
    <>
      <PageHeader title="Owner console" description="Everyone who has signed up, how the site is being used, and what people have written to you." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<Users size={18} />} label="People" value={t.people!} detail={`${t.guests} active guest workspaces`} />
        <Stat icon={<Building2 size={18} />} label="Workspaces" value={t.workspaces!} detail="Signed-up teams" />
        <Stat icon={<FileText size={18} />} label="Transcripts stored" value={t.transcripts!} detail={`${t.applied} CRM updates applied`} />
        <Stat icon={<Activity size={18} />} label="AI calls, 24 hours" value={t.analyses!} detail={ai.reason ?? `${ai.tokensToday.toLocaleString("en-US")} tokens today`} />
      </div>
      <Card title="People" pad={false} className="mt-5">
        {data.people.length ? (
          <table className="table">
            <thead><tr><th>Person</th><th>Workspace</th><th>Role</th><th>Meetings</th><th className="hidden md:table-cell">Joined</th></tr></thead>
            <tbody>{data.people.map((p) => (
              <tr key={p.email + p.workspace}>
                <td><span className="font-semibold">{p.name}</span><span className="block text-xs break-all text-ink-faint">{p.email}</span></td>
                <td>{p.workspace} {p.google && <Badge>Google</Badge>}</td>
                <td>{ROLE_LABELS[p.role as Role]}</td>
                <td className="tabular-nums">{p.meetings}</td>
                <td className="hidden text-xs text-ink-faint md:table-cell">{when(p.joined)}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty title="Nobody has signed up yet" />}
      </Card>
      <Card title="Contact messages" className="mt-5">
        {data.messages.length ? (
          <ul className="space-y-3">{data.messages.map((m) => (
            <li key={m.id} className="rounded-xl bg-canvas p-4">
              <p className="text-sm font-bold">{m.name} <a className="link font-normal break-all" href={`mailto:${m.email}`}>{m.email}</a></p>
              <p className="mt-1.5 text-sm break-words whitespace-pre-line">{m.message}</p>
              <p className="mt-2 text-xs text-ink-faint">{when(m.at)}</p>
            </li>
          ))}</ul>
        ) : <Empty title="No messages yet" />}
      </Card>
    </>
  );
}
