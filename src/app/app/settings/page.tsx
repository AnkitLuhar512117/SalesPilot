import { ApiButton } from "@/components/actions";
import { Badge, Card, PageHeader, Stat } from "@/components/ui";
import { can, ROLE_LABELS, ROLE_RANK } from "@/lib/auth/context";
import type { Role } from "@/lib/domain/types";
import { listInvites, listRoleChanges, listTeam, listWorkspaces } from "@/lib/auth/team";
import { confirmerLabel, requestableRoles } from "@/lib/auth/role-changes";
import { listAccessTokens } from "@/lib/auth/tokens";
import { config } from "@/lib/config";
import { mailConfigured } from "@/lib/email/mailer";
import { calendarStatus } from "@/lib/integrations/google-calendar";
import { aiStatus } from "@/lib/ratelimit/service";
import { pageContext } from "@/lib/server/context";
import { mfaStatus } from "@/lib/auth/mfa";
import { CalendarPanel, CurrencyPanel, InviteForm, MemberRow, MfaPanel, ProfileForm, RevokeInvite, RoleChanges, TokensPanel, WorkspaceSwitcher } from "./panels";
import { CURRENCIES, moneyView } from "@/lib/money/fx";

export const metadata = { title: "Settings" };

const ROLE_SUMMARY: Record<Role, string> = {
  rep: "You plan meetings and add calls; a sales manager or leadership approves the CRM updates.",
  manager: "You approve CRM updates, see the team’s risks, and can plan meetings and add calls too.",
  leadership: "You oversee the pipeline and approve CRM updates, and can plan meetings and add calls yourself.",
  admin: "You manage the workspace and its people, approve CRM updates, and can plan meetings and add calls.",
};

const CALENDAR_NOTES: Record<string, [string, "ok" | "warn" | "bad"]> = {
  connected: ["Google Calendar connected.", "ok"],
  denied: ["Google Calendar wasn’t connected: access was declined.", "warn"],
  scope: ["Tick the calendar permission on Google’s screen to book meetings.", "warn"],
  failed: ["Google Calendar couldn’t be connected. Please try again.", "bad"],
  guest: ["Guest workspaces can’t connect a calendar. Create an account first.", "warn"],
  unavailable: ["Google Calendar isn’t set up on this site.", "warn"],
};

export default async function Settings({ searchParams }: { searchParams: Promise<{ calendar?: string }> }) {
  const ctx = await pageContext();
  const c = config();
  const canInvite = can(ctx, "team.invite") && !ctx.isDemo;
  const [team, invites, workspaces, tokens, calendar, ai, mfa, fx, roleChanges] = await Promise.all([
    listTeam(ctx), canInvite ? listInvites(ctx) : Promise.resolve([]), listWorkspaces(ctx),
    ctx.isDemo ? Promise.resolve([]) : listAccessTokens(ctx), calendarStatus(ctx), aiStatus(), mfaStatus(ctx), moneyView(ctx), listRoleChanges(ctx),
  ]);
  const roleActor = { userId: ctx.userId, role: ctx.role, isWorkspaceOwner: Boolean(ctx.isWorkspaceOwner), canManage: can(ctx, "org.manage"), canInvite: can(ctx, "team.invite"), isDemo: ctx.isDemo };
  const waiting = new Map(roleChanges.filter((r) => r.status === "pending").map((r) => [r.userId, { to: r.to, confirmers: r.confirmers.length ? r.confirmers.join(", ") : confirmerLabel(r.from, r.to) }]));
  const note = CALENDAR_NOTES[(await searchParams).calendar ?? ""];
  const invitable = (Object.keys(ROLE_LABELS) as Role[]).filter((r) => (r === "admin" ? ctx.isWorkspaceOwner : ctx.isWorkspaceOwner || ROLE_RANK[r] <= ROLE_RANK[ctx.role]));
  const endpoint = `${(c.APP_URL || "").replace(/\/$/, "") || "https://your-site"}/api/mcp`;
  return (
    <>
      <PageHeader title="Settings" description="Your profile, your team, your calendar and connections to other tools." />
      {note && <p role="status" className={`rise mb-5 rounded-xl px-4 py-3 text-sm ${note[1] === "ok" ? "bg-ok-soft text-ok" : note[1] === "warn" ? "bg-warn-soft text-warn" : "bg-bad-soft text-bad"}`}>{note[0]}</p>}

      <Card title="Profile">
        <ProfileForm name={ctx.userName} timeZone={ctx.timeZone ?? "UTC"} isDemo={ctx.isDemo} zones={Intl.supportedValuesOf("timeZone")} />
        <p className="mt-3 text-xs text-ink-faint">Your role here: <strong>{ROLE_LABELS[ctx.role]}</strong>{ctx.isWorkspaceOwner ? " · you created this workspace" : ""}. {ROLE_SUMMARY[ctx.role]}{" "}
          {ctx.isDemo ? "Use “View as” at the top to see the app as another role." : ctx.isWorkspaceOwner ? "You can change your own role in Team below." : "Your role is set by the workspace owner or an admin."}</p>
      </Card>

      <Card title="Currency" className="mt-5" actions={<Badge>{fx.target}</Badge>}>
        <CurrencyPanel view={fx} currencies={[...CURRENCIES]} canManage={can(ctx, "org.manage")} isDemo={ctx.isDemo} />
      </Card>

      {can(ctx, "proposal.approve") && (
        <Card title="Approval security" className="mt-5" actions={<Badge tone={mfa.enabled ? "ok" : "warn"}>{mfa.enabled ? "Phone code on" : mfa.mustEnroll ? "Set up again" : "Phone code off"}</Badge>}>
          {ctx.isDemo ? <p className="text-sm text-ink-soft">Sign up to approve with a code from your phone, with backup codes in case you lose it. Guest workspaces show the code on screen.</p> : <MfaPanel status={mfa} />}
        </Card>
      )}

      <Card title="Team" pad={false} className="mt-5" actions={<Badge>{team.length} {team.length === 1 ? "person" : "people"}</Badge>}>
        <table className="table"><tbody>
          {team.map((m) => (
            <MemberRow key={m.userId} member={m} isSelf={m.userId === ctx.userId} waitingFor={waiting.get(m.userId) ?? null}
              roles={requestableRoles(roleActor, { userId: m.userId, role: m.role, isOwner: m.isOwner })}
              mayRemove={can(ctx, "org.manage") && !ctx.isDemo && m.userId !== ctx.userId && !m.isOwner && (Boolean(ctx.isWorkspaceOwner) || m.role !== "admin")} />
          ))}
        </tbody></table>
      </Card>

      {!ctx.isDemo && (roleChanges.length > 0 || can(ctx, "team.invite") || can(ctx, "org.manage")) && (
        <section id="role-changes" className="mt-5 scroll-mt-24">
          <Card title="Role changes" actions={<Badge tone={roleChanges.some((r) => r.canDecide) ? "warn" : undefined}>{roleChanges.filter((r) => r.status === "pending").length} waiting</Badge>}>
            <p className="mb-3 text-xs text-ink-faint">A role change happens only once someone senior enough confirms it: a sales person’s by a sales manager, leadership or an admin; a sales manager’s by leadership or an admin; leadership’s by an admin; an admin’s by the workspace owner. Never by the person who asked or the person it’s about.</p>
            <RoleChanges requests={roleChanges} />
          </Card>
        </section>
      )}

      {canInvite && (
        <Card title="Invite someone" className="mt-5">
          <InviteForm roles={invitable} mail={mailConfigured()} />
          {invites.length > 0 && (
            <div className="mt-5">
              <p className="label">Waiting to be accepted</p>
              <ul className="divide-y divide-line text-sm">
                {invites.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span><span className="font-semibold">{i.email}</span> <span className="text-ink-faint">· {ROLE_LABELS[i.role]} · expires {new Date(i.expiresAt).toLocaleDateString("en-GB")}</span></span>
                    <RevokeInvite id={i.id} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="Google Calendar and Meet">{ctx.isDemo ? <p className="text-sm text-ink-soft">Guest workspaces can’t connect a calendar. Sign up to book meetings with Google Meet; here you can download a calendar file (.ics) from any meeting plan.</p> : <CalendarPanel status={calendar} returnTo="/app/settings" />}</Card>
        <Card title="Workspaces">
          <WorkspaceSwitcher workspaces={workspaces} />
          <p className="mt-2 text-xs text-ink-faint">To join another team, open the invitation link its manager sends you.</p>
        </Card>
      </div>

      <Card title="Access tokens (MCP)" className="mt-5">{ctx.isDemo ? <p className="text-sm text-ink-soft">Connect Claude Code, Cursor or VS Code to SalesPilot with a personal access token. Guest workspaces can’t create tokens; sign up to use it.</p> : <TokensPanel tokens={tokens} endpoint={endpoint} enabled={c.MCP_ENABLED} />}</Card>

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <Stat label="SalesPilot AI" value={ai.available ? "On" : "Off"} detail={ai.reason ?? ai.model} />
        <Stat label="Shared requests today" value={`${ai.requestsToday} / ${ai.requestCap}`} detail="Main model · resets 00:00 UTC" />
        <Stat label="Shared tokens today" value={`${ai.tokensToday.toLocaleString("en-US")} / ${ai.tokenCap.toLocaleString("en-US")}`} detail="Includes reservations" />
      </div>

      <Card title="Data and privacy" className="mt-5">
        <p className="text-sm text-ink-soft">
          {ctx.isDemo
            ? `This guest workspace is yours alone: every visitor gets their own copy of the sample companies, so nothing you change here affects anyone else. It and everything in it is deleted ${c.DEMO_TTL_HOURS} hours after it was made.`
            : `Transcripts are deleted ${c.TRANSCRIPT_RETENTION_DAYS} days after processing. Approved CRM values remain.`} Individual meetings can be deleted from their page.
        </p>
        {ctx.isDemo && (
          <div className="mt-3 flex flex-wrap gap-3">
            <ApiButton path="demo/reset" redirectTo="/app" className="btn-secondary" confirm="Start over with a fresh copy of the sample companies? What you changed in this guest workspace is deleted.">Start over with fresh sample data</ApiButton>
            <ApiButton method="DELETE" path="demo" redirectTo="/" className="btn-danger" confirm="End your guest visit? This guest workspace and everything you added to it are deleted, and you are signed out. Other visitors aren’t affected.">End guest visit and delete my data</ApiButton>
          </div>
        )}
      </Card>
    </>
  );
}
