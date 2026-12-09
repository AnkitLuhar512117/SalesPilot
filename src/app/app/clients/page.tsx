import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Badge, Card, Empty, PageHeader, money, whenIn } from "@/components/ui";
import { pageContext } from "@/lib/server/context";
import { listClients } from "@/lib/services/clients";
import { guessIndustry } from "@/lib/crm/places";

export const metadata = { title: "Clients" };

export default async function Clients() {
  const ctx = await pageContext();
  const clients = await listClients(ctx);
  const tz = ctx.timeZone ?? "UTC";
  // Which rates were used is the same for every card, so it is said once; what a card left out stays on that card.
  const split = (note: string | null) => {
    const at = note?.indexOf("Not counted:") ?? -1;
    return at < 0 ? { rates: note, left: null } : { rates: note!.slice(0, at).trim() || null, left: note!.slice(at) };
  };
  const ratesNote = clients.map((c) => split(c.valueNote).rates).find(Boolean);
  return (
    <>
      <PageHeader title="Clients" description="Each client’s full story: every meeting, follow-up, CRM update and decision, on a timeline and a map." />
      {clients.length === 0 ? <Card><Empty title="No clients yet" hint="Plan a meeting with a new company and it appears here." href="/app/plans/new" action="Plan a meeting" /></Card> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {clients.map((c) => (
            <li key={c.id}>
              <Link href={`/app/clients/${c.id}`} className="card lift group block h-full p-5">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-display text-xl font-medium">{c.name}</p>
                  <ArrowRight size={17} aria-hidden className="mt-1 shrink-0 text-ink-faint transition-transform group-hover:translate-x-1" />
                </div>
                <p className="text-xs text-ink-faint">{c.industry ?? (guessIndustry(c.name) ? `${guessIndustry(c.name)!.value} (guessed from the name)` : "Industry not recorded")}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.isNew ? <Badge tone="warn">New client</Badge> : <Badge>{c.meetingsHeld} meeting{c.meetingsHeld === 1 ? "" : "s"}</Badge>}
                  {c.worstBand && <Badge tone={c.worstBand === "high" ? "bad" : c.worstBand === "medium" ? "warn" : "neutral"}>{c.worstBand === "high" ? "High" : c.worstBand === "medium" ? "Medium" : "Low"} risk</Badge>}
                  {c.pendingApprovals > 0 && <Badge tone="warn">{c.pendingApprovals} to approve</Badge>}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div><dt className="text-ink-faint">Open value</dt><dd className="font-semibold tabular-nums">{money(c.openValue, c.currency)}</dd>{split(c.valueNote).left && <dd className="text-[11px] text-ink-faint">{split(c.valueNote).left}</dd>}</div>
                  <div><dt className="text-ink-faint">Next meeting</dt><dd className="font-semibold">{c.nextMeetingAt ? whenIn(c.nextMeetingAt, tz).replace(/ \d{4}/, "") : "None planned"}</dd></div>
                </dl>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {ratesNote && <p className="mt-4 text-xs text-ink-faint">{ratesNote}</p>}
    </>
  );
}
