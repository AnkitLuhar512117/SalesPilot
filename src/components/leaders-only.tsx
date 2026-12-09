import { Lock } from "lucide-react";
import Link from "next/link";
import { Card, PageHeader } from "./ui";

/** Shown instead of a page that the person's role doesn't use. The menu hides these pages; this covers a link or a typed address. */
export function LeadersOnly({ title, children, who = "For sales managers, leadership and admins", back = { href: "/app/pipeline", label: "Your own deals’ risks are on Pipeline health" } }: {
  title: string; children: React.ReactNode; who?: string; back?: { href: string; label: string };
}) {
  return (
    <>
      <PageHeader title={title} />
      <Card><div className="flex flex-col items-center gap-3 py-8 text-center"><Lock size={28} aria-hidden className="text-ink-faint" /><p className="font-bold">{who}</p><p className="max-w-md text-sm text-ink-soft">{children} <Link href={back.href} className="link">{back.label}</Link>.</p></div></Card>
    </>
  );
}

/** For pages only the people who plan meetings and add calls use (sales people, sales managers and admins). */
export function SalesTeamOnly({ title, children }: { title: string; children: React.ReactNode }) {
  return <LeadersOnly title={title} who="For sales people, sales managers and admins" back={{ href: "/app/meetings", label: "Every meeting your team has had is in Meetings" }}>{children}</LeadersOnly>;
}
