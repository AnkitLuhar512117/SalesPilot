import { LogOut } from "lucide-react";
import { ApiButton, RoleSwitcher } from "@/components/actions";
import { Nav } from "@/components/nav";
import { Tour, TourButton } from "@/components/tour";
import { Badge } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/auth/context";
import { hiddenPages, MENU_PAGES, rolePages } from "@/lib/auth/pages";
import { pageContext } from "@/lib/server/context";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await pageContext();
  const role = ctx.role === "admin" ? "Admin & sales manager" : ROLE_LABELS[ctx.role];
  const hidden = hiddenPages(ctx);
  const pages = MENU_PAGES.filter((href) => !hidden.includes(href));
  // A role this person hasn't had before, after having another one: a promotion or other change. The tour marks the
  // pages that none of their earlier roles had.
  const seenRoles = (ctx.tourSeenRoles ?? []).filter((r) => r !== ctx.role);
  const roleChanged = !ctx.isDemo && !ctx.tourSeen && seenRoles.length > 0;
  const known = new Set(seenRoles.flatMap(rolePages));
  const fresh = pages.filter((href) => !known.has(href));
  return (
    <div className="min-h-screen lg:flex">
      <Nav owner={ctx.isOwner} hidden={hidden} />
      <div className="min-w-0 flex-1">
        <div className="sticky top-0 z-30 bg-canvas flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-2.5 sm:px-8">
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <span className="grid size-9 place-items-center rounded-full border-2 border-ink bg-sun font-display text-[#1c1b18] text-base font-semibold" aria-hidden>{(ctx.isDemo ? "G" : ctx.userName).slice(0, 1).toUpperCase()}</span>
            <span className="leading-tight">
              <span className="block font-bold">{ctx.isDemo ? "Guest workspace" : ctx.userName}</span>
              <span className="block text-xs text-ink-faint">{ctx.isDemo ? "Sample data · fictional companies" : `${ctx.orgName} · ${role}`}</span>
            </span>
            {ctx.isOwner && <Badge tone="brand">Owner</Badge>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {ctx.isDemo && <RoleSwitcher role={ctx.role} />}
            <TourButton />
            <ApiButton path="auth/logout" redirectTo="/" className="btn-secondary"><LogOut size={15} aria-hidden /> Sign out</ApiButton>
          </div>
        </div>
        <main className="mx-auto max-w-6xl px-5 py-8 pb-32 sm:px-8">{children}</main>
        <Tour key={`${ctx.userId}:${ctx.role}`} role={ctx.role} pages={pages} fresh={fresh} roleChanged={roleChanged}
          name={ctx.isDemo ? "" : ctx.userName.split(" ")[0]!} isDemo={ctx.isDemo} seen={Boolean(ctx.tourSeen)} />
      </div>
    </div>
  );
}
