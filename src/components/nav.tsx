"use client";

import clsx from "clsx";
import { Activity, BadgeCheck, Bot, Building2, CalendarClock, ClipboardList, FileSearch, Gauge, HeartPulse, Network, LayoutDashboard, Menu, MessagesSquare, NotebookPen, Plug, Settings, Crown, Target, TrendingDown, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Logo } from "./logo";

const GROUPS = [
  ["Meeting loop", [["/app", "Dashboard", LayoutDashboard], ["/app/copilot", "Rep Copilot", Bot], ["/app/plans", "Before the meeting", CalendarClock], ["/app/workspace", "After the call", FileSearch], ["/app/meetings", "Meetings", MessagesSquare], ["/app/proposals", "CRM proposals", ClipboardList], ["/app/approvals", "Approval center", BadgeCheck]]],
  ["CRM", [["/app/clients", "Clients", Network], ["/app/accounts", "Accounts", Building2], ["/app/contacts", "Contacts", Users], ["/app/deals", "Deals", Target]]],
  ["Insights", [["/app/forecast", "Deals at risk", TrendingDown], ["/app/pipeline", "Pipeline health", HeartPulse], ["/app/prep", "Deal brief", NotebookPen], ["/app/reliability", "CRM reliability", Gauge]]],
  ["Governance", [["/app/activity", "Audit & activity", Activity], ["/app/integrations", "Integrations", Plug], ["/app/settings", "Settings", Settings]]],
] as const;

export function Nav({ owner, hidden = [] }: { owner: boolean; hidden?: string[] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const links = (
    <nav aria-label="Main" className="space-y-5">
      {[...GROUPS, ...(owner ? [["Owner", [["/app/owner", "Owner console", Crown]]] as const] : [])].map(([group, items]) => (
        <div key={group}>
          <p className="mb-1.5 px-3 text-[0.66rem] font-bold tracking-[0.18em] text-ink-faint uppercase">{group}</p>
          {items.filter(([href]) => !hidden.includes(href)).map(([href, label, Icon]) => {
            const active = href === "/app" ? path === href : path.startsWith(href);
            return (
              <Link key={href} href={href} data-tour={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
                className={clsx("group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-all duration-200", active ? "border border-ink bg-sun text-[#1c1b18]" : "border border-transparent text-ink-soft hover:bg-brand-soft hover:text-ink")}>
                <Icon size={17} aria-hidden className="transition-transform group-hover:-rotate-6" /> {label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
  return (
    <aside className="relative border-b border-line bg-surface lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-b-0" data-lenis-prevent>
      <div className="relative flex items-center justify-between px-5 py-5">
        <Logo href="/app" />
        <button className="btn-secondary px-2 py-1 lg:hidden" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Toggle navigation">{open ? <X size={18} /> : <Menu size={18} />}</button>
      </div>
      <div className={clsx("relative px-3 pb-6", open ? "rise block" : "hidden lg:block")}>{links}</div>
    </aside>
  );
}
