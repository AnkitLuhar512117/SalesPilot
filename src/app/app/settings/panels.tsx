"use client";

import { Check, Copy, Download, KeyRound, Smartphone, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ErrorNote } from "@/components/actions";
import { api, describeError } from "@/components/client";
import type { Role } from "@/lib/domain/types";
import { confirmerLabel, describeRoleChange } from "@/lib/auth/role-changes";

const ROLE_OPTIONS: Array<[string, string]> = [["rep", "Sales person"], ["manager", "Sales manager"], ["leadership", "Leadership"], ["admin", "Workspace admin"]];

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(describeError(e));
    }
    setBusy(false);
  };
  return { busy, error, run };
}

export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-stretch gap-2">
      <input readOnly value={value} aria-label={label} className="input font-mono !text-xs" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className="btn-secondary shrink-0" onClick={async () => { await navigator.clipboard.writeText(value).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>
        {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />} {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** The zone list comes from the server: browsers and Node ship different lists, which would break hydration. */
export function ProfileForm({ name, timeZone, isDemo, zones }: { name: string; timeZone: string; isDemo: boolean; zones: string[] }) {
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setSaved(false);
    void run(async () => { await api("profile", { method: "PATCH", body: isDemo ? { timeZone: v.timeZone } : { displayName: v.displayName, timeZone: v.timeZone } }); setSaved(true); });
  };
  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <label className="block"><span className="label">Your name</span><input name="displayName" className="input" defaultValue={name} maxLength={80} disabled={isDemo} required /></label>
      <label className="block"><span className="label">Time zone (meeting times use it)</span>
        <select name="timeZone" className="input" defaultValue={timeZone}>{(zones.includes(timeZone) ? zones : [timeZone, ...zones]).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</select>
      </label>
      <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      {saved && <p role="status" className="text-sm text-ok sm:col-span-3">Saved.</p>}
      <div className="sm:col-span-3"><ErrorNote message={error} /></div>
    </form>
  );
}

interface Impact { name: string; role: string; openDeals: number; pendingUpdates: number; bookedMeetings: number; lastApprover: boolean; takeovers: Array<{ userId: string; name: string }> }
type MemberAction = { kind: "role"; role: Role } | { kind: "remove" };
const roleName = (r: string) => ROLE_OPTIONS.find(([k]) => k === r)?.[1] ?? r;

/**
 * One person in the team. A role change is asked for, not made: this shows what it changes and who must confirm it,
 * then sends it to them. Removing someone (they left) is immediate. Both first show what they affect, and let the
 * person's open deals go to someone else.
 */
export function MemberRow({ member, isSelf, roles, mayRemove, waitingFor }: {
  member: { userId: string; name: string; email: string; role: Role; isOwner: boolean; phoneCode?: "on" | "off" | "reset" };
  isSelf: boolean;
  /** Roles this viewer may ask for on this person's behalf; empty when they can't. */
  roles: Role[];
  mayRemove: boolean;
  /** A waiting request for this person, if any. */
  waitingFor?: { to: Role; confirmers: string } | null;
}) {
  const { busy, error, run } = useAction();
  const [pending, setPending] = useState<MemberAction | null>(null);
  const [impact, setImpact] = useState<Impact | null>(null);
  const [handOverTo, setHandOverTo] = useState("");
  const [reason, setReason] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const canAsk = roles.length > 0 && !waitingFor;

  const start = async (action: MemberAction) => {
    setPending(action); setImpact(null); setHandOverTo(""); setReason(""); setLoadError(null); setSent(null);
    try { setImpact(await api<Impact>(`team/${member.userId}/impact`, { method: "GET" })); } catch (e) { setLoadError(describeError(e)); }
  };
  const cancel = () => { setPending(null); setImpact(null); };
  const confirm = () => {
    if (!pending) return;
    const target = handOverTo || undefined;
    void run(async () => {
      if (pending.kind === "remove") {
        await api(`team/${member.userId}${target ? `?handOverTo=${target}` : ""}`, { method: "DELETE" });
      } else {
        const r = await api<{ status: "pending" | "approved"; waitingFor: string; notified: number; selfApproved: boolean }>(`team/${member.userId}`, {
          method: "PATCH", body: { role: pending.role, ...(target ? { handOverTo: target } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) },
        });
        setSent(r.status === "approved"
          ? "Changed: nobody else in the workspace could confirm it, so it applied at once (recorded as self-approved)."
          : `Sent for confirmation to ${r.waitingFor}${r.notified ? ` (${r.notified} emailed)` : ""}. Nothing changes until someone confirms it.`);
      }
      setPending(null);
    });
  };
  const change = pending?.kind === "role" ? describeRoleChange(member.role, pending.role) : null;
  const blocked = Boolean(impact?.lastApprover && (pending?.kind === "remove" || (pending?.kind === "role" && !["manager", "leadership", "admin"].includes(pending.role))));

  return (
    <>
      <tr>
        <td className="font-semibold">{member.name}{member.isOwner && <span className="ml-2 text-xs font-normal text-ink-faint">created the workspace</span>}{isSelf && <span className="ml-2 text-xs font-normal text-ink-faint">you</span>}</td>
        <td className="text-ink-soft">{member.email}</td>
        <td>
          {canAsk ? (
            <select className="input !w-auto !py-1.5 !text-xs" aria-label={`Ask to change ${member.name}’s role`} value={pending?.kind === "role" ? pending.role : member.role} disabled={busy}
              onChange={(e) => { const role = e.target.value as Role; if (role === member.role) cancel(); else void start({ kind: "role", role }); }}>
              <option value={member.role}>{roleName(member.role)}</option>
              {roles.map((r) => <option key={r} value={r}>Change to {roleName(r)}…</option>)}
            </select>
          ) : roleName(member.role)}
          {waitingFor && <span className="mt-1 block text-xs font-semibold text-warn">→ {roleName(waitingFor.to)} waiting for {waitingFor.confirmers}</span>}
        </td>
        {member.phoneCode && (
          <td className="text-xs whitespace-nowrap text-ink-soft">
            {member.phoneCode === "on" ? "Phone code on" : member.phoneCode === "reset" ? "Phone code reset: must set up again" : "No phone code"}
            {mayRemove && member.phoneCode === "on" && (
              <button className="ml-2 underline decoration-dotted underline-offset-2 hover:text-ink" disabled={busy}
                onClick={() => { if (window.confirm(`Reset ${member.name}’s phone code? Use this when they lost their phone and their backup codes. They can’t approve until they set up a phone again.`)) void run(() => api(`team/${member.userId}/mfa-reset`, { method: "POST" })); }}>
                Reset
              </button>
            )}
          </td>
        )}
        <td className="text-right">
          {mayRemove && (
            <button className="btn-secondary !px-2.5 !py-1.5 !text-xs" disabled={busy || pending?.kind === "remove"} onClick={() => void start({ kind: "remove" })}>
              <Trash2 size={13} aria-hidden /> Remove
            </button>
          )}
        </td>
      </tr>
      {(pending || error || sent) && (
        <tr>
          <td colSpan={5} className="!pt-0">
            {sent && <p role="status" className="rise rounded-lg bg-ok-soft px-3 py-2 text-sm text-ok">{sent}</p>}
            {pending && (
              <div className="rise space-y-3 rounded-xl border-2 border-ink bg-canvas p-4 text-sm" role="group" aria-label={pending.kind === "remove" ? `Remove ${member.name}` : `Ask to change ${member.name}’s role`}>
                <p className="font-bold">{pending.kind === "remove" ? `Remove ${member.name} from this workspace?` : `Ask to change ${isSelf ? "your" : `${member.name}’s`} role to ${roleName(pending.role)}?`}</p>
                {change && (
                  <ul className="list-disc space-y-1 pl-5 text-ink-soft">
                    <li><span className="font-semibold text-ink">Needs confirmation by {confirmerLabel(change.from, change.to)}</span>, never by you{isSelf ? "" : ` or ${member.name}`}. They get an email; nothing changes until one of them confirms. The request is visible below under Role changes, and expires after 7 days.</li>
                    {change.gains.length > 0 && <li><span className="font-semibold text-ink">Can then:</span> {change.gains.join("; ")}.</li>}
                    {change.loses.length > 0 && <li><span className="font-semibold text-ink">Can no longer:</span> {change.loses.join("; ")}.</li>}
                    {!change.gains.length && !change.loses.length && <li>Same permissions; the menu and home page change to match the role.</li>}
                    <li>Once confirmed, {isSelf ? "your" : "their"} menu changes on the next page, with a short tour of the new role.</li>
                  </ul>
                )}
                {pending.kind === "remove" && <p className="text-ink-soft">This is immediate, so someone who left loses access at once: their sessions, access tokens and calendar connection end. Meetings, approvals and history they made stay with the team.</p>}
                {loadError && <ErrorNote message={loadError} />}
                {!impact && !loadError && <p className="text-ink-faint">Checking what this affects…</p>}
                {impact && (
                  <>
                    {blocked && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-bad">{member.name} is the only person who can approve CRM updates. Make someone else a sales manager, leadership or admin first.</p>}
                    {impact.pendingUpdates > 0 && <p className="text-ink-soft">{impact.pendingUpdates} CRM update{impact.pendingUpdates === 1 ? "" : "s"} {isSelf ? "you" : "they"} submitted {impact.pendingUpdates === 1 ? "is" : "are"} still waiting; an approver decides as usual, never the person who submitted it while someone else can.</p>}
                    {impact.bookedMeetings > 0 && <p className="text-ink-soft">{impact.bookedMeetings} upcoming meeting{impact.bookedMeetings === 1 ? " is" : "s are"} on {isSelf ? "your" : "their"} Google Calendar{pending.kind === "remove" ? ". After removal the invitation can’t be changed from SalesPilot; tell the client if the meeting moves." : "."}</p>}
                    {impact.openDeals > 0 && (
                      <label className="block">
                        <span className="label">{impact.openDeals} open deal{impact.openDeals === 1 ? " has" : "s have"} {isSelf ? "you" : member.name} as owner</span>
                        <select className="input !w-auto" value={handOverTo} onChange={(e) => setHandOverTo(e.target.value)}>
                          <option value="">{pending.kind === "remove" ? "Leave their name on them" : `Keep them with ${isSelf ? "me" : member.name}`}</option>
                          {impact.takeovers.map((t) => <option key={t.userId} value={t.userId}>Hand them to {t.name}{pending.kind === "role" ? " once confirmed" : ""}</option>)}
                        </select>
                      </label>
                    )}
                    {pending.kind === "role" && (
                      <label className="block"><span className="label">Reason (optional, shown to whoever confirms)</span>
                        <input className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: promoted after Q3 results" /></label>
                    )}
                  </>
                )}
                <div className="flex flex-wrap gap-2">
                  <button className={pending.kind === "remove" ? "btn-danger" : "btn-primary"} disabled={busy || !impact || blocked} onClick={confirm}>{busy ? "Sending…" : pending.kind === "remove" ? "Remove now" : "Send for confirmation"}</button>
                  <button className="btn-secondary" disabled={busy} onClick={cancel}>Cancel</button>
                </div>
              </div>
            )}
            <ErrorNote message={error} />
          </td>
        </tr>
      )}
    </>
  );
}

interface RoleRequest {
  id: string; userName: string; from: Role; to: Role; reason: string | null; requestedBy: string; createdAt: string; expiresAt: string;
  status: "pending" | "approved" | "rejected" | "cancelled" | "expired" | "outdated";
  decidedBy: string | null; decidedAt: string | null; note: string | null; selfApproved: boolean; handOverToName: string | null;
  waitingFor: string; confirmers: string[]; canDecide: boolean; canCancel: boolean;
}

const STATUS_TEXT: Record<RoleRequest["status"], [string, string]> = {
  pending: ["Waiting for confirmation", "bg-warn-soft text-warn"],
  approved: ["Confirmed", "bg-ok-soft text-ok"],
  rejected: ["Turned down", "bg-bad-soft text-bad"],
  cancelled: ["Withdrawn", "bg-canvas text-ink-soft"],
  expired: ["Expired: nobody confirmed it in 7 days", "bg-canvas text-ink-soft"],
  outdated: ["No longer applies: their role changed or they left", "bg-canvas text-ink-soft"],
};

/** Every role change with its status and who decided: the chain of confirmation, visible to the team. */
export function RoleChanges({ requests }: { requests: RoleRequest[] }) {
  const { busy, error, run } = useAction();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  if (!requests.length) return <p className="text-sm text-ink-soft">No role changes yet. When someone asks for one, it waits here until someone senior enough confirms it.</p>;
  return (
    <div className="space-y-3">
      <ErrorNote message={error} />
      <ul className="divide-y divide-line">
        {requests.map((r) => {
          const [label, tone] = STATUS_TEXT[r.status];
          return (
            <li key={r.id} className="space-y-2 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p><span className="font-semibold">{r.userName}</span>: {roleName(r.from)} → <span className="font-semibold">{roleName(r.to)}</span></p>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${tone}`}>{label}</span>
              </div>
              <ol className="space-y-0.5 text-xs text-ink-soft">
                <li>1. Asked by {r.requestedBy} · {when(r.createdAt)}{r.reason ? ` · “${r.reason}”` : ""}{r.handOverToName ? ` · deals to ${r.handOverToName}` : ""}</li>
                {r.status === "pending"
                  ? <li>2. Waiting for {r.waitingFor}{r.confirmers.length ? ` (${r.confirmers.join(", ")})` : ""} · expires {when(r.expiresAt)}</li>
                  : r.decidedAt && <li>2. {label}{r.decidedBy ? ` by ${r.decidedBy}` : ""}{r.selfApproved ? " (nobody else could confirm it)" : ""} · {when(r.decidedAt)}{r.note ? ` · “${r.note}”` : ""}</li>}
              </ol>
              {(r.canDecide || r.canCancel) && (
                <div className="flex flex-wrap items-center gap-2">
                  {r.canDecide && (
                    <>
                      <input className="input !w-64 !py-1.5 !text-xs" maxLength={300} placeholder="Note (optional)" aria-label="Note" value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                      <button className="btn-primary !px-3 !py-1.5 !text-xs" disabled={busy}
                        onClick={() => { if (window.confirm(`Confirm: ${r.userName} becomes ${roleName(r.to)}? It applies from their next page.`)) void run(() => api(`role-changes/${r.id}/decision`, { body: { approve: true, ...(notes[r.id]?.trim() ? { note: notes[r.id]!.trim() } : {}) } })); }}>Confirm</button>
                      <button className="btn-secondary !px-3 !py-1.5 !text-xs" disabled={busy}
                        onClick={() => void run(() => api(`role-changes/${r.id}/decision`, { body: { approve: false, ...(notes[r.id]?.trim() ? { note: notes[r.id]!.trim() } : {}) } }))}>Turn down</button>
                    </>
                  )}
                  {r.canCancel && <button className="btn-secondary !px-3 !py-1.5 !text-xs" disabled={busy} onClick={() => void run(() => api(`role-changes/${r.id}/cancel`, { method: "POST" }))}>Withdraw</button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function InviteForm({ roles, mail }: { roles: string[]; mail: boolean }) {
  const { busy, error, run } = useAction();
  const [result, setResult] = useState<{ link: string; emailed: boolean } | null>(null);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const v = Object.fromEntries(new FormData(form)) as Record<string, string>;
    void run(async () => { const r = await api<{ link: string; emailed: boolean }>("invites", { body: v }); setResult(r); form.reset(); });
  };
  return (
    <div className="space-y-3">
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <label className="block"><span className="label">Their work email</span><input name="email" type="email" className="input" required maxLength={200} /></label>
        <label className="block"><span className="label">Role</span><select name="role" className="input">{ROLE_OPTIONS.filter(([k]) => roles.includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <button className="btn-primary" disabled={busy}>{busy ? "Inviting…" : "Invite"}</button>
      </form>
      {result && (
        <div className="rise space-y-2 rounded-xl border border-line bg-canvas p-3 text-sm">
          <p>{result.emailed ? "Invitation emailed. You can also share this link:" : mail ? "The email couldn’t be sent. Share this link yourself:" : "Email isn’t set up here, so share this link yourself:"}</p>
          <CopyField value={result.link} label="Invitation link" />
          <p className="text-xs text-ink-faint">It works once, for 7 days, and only for that email address.</p>
        </div>
      )}
      <ErrorNote message={error} />
    </div>
  );
}

export function RevokeInvite({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  return <span><button className="btn-secondary !px-2.5 !py-1.5 !text-xs" disabled={busy} onClick={() => run(() => api(`invites/${id}`, { method: "DELETE" }))}>Withdraw</button><ErrorNote message={error} /></span>;
}

export function WorkspaceSwitcher({ workspaces }: { workspaces: Array<{ id: string; name: string; role: string; current: boolean }> }) {
  const { busy, error, run } = useAction();
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-line">
        {workspaces.map((w) => (
          <li key={w.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span><span className="font-semibold">{w.name}</span> <span className="text-ink-faint">· {ROLE_OPTIONS.find(([k]) => k === w.role)?.[1] ?? w.role}</span></span>
            {w.current ? <span className="text-xs font-semibold text-ok">Current</span> : <button className="btn-secondary !px-2.5 !py-1.5 !text-xs" disabled={busy} onClick={() => run(() => api("workspaces/switch", { body: { organizationId: w.id } }))}>Switch</button>}
          </li>
        ))}
      </ul>
      <ErrorNote message={error} />
    </div>
  );
}

export function CalendarPanel({ status, returnTo }: { status: { available: boolean; connected: boolean; email: string | null; needsReconnect: boolean }; returnTo: string }) {
  const { busy, error, run } = useAction();
  const connect = `/api/google/calendar/connect?returnTo=${encodeURIComponent(returnTo)}`;
  if (!status.available) return <p className="text-sm text-ink-soft">Google Calendar isn’t set up on this site. You can still download a calendar file (.ics) from any meeting plan.</p>;
  return (
    <div className="space-y-3 text-sm">
      {status.connected ? (
        <p>Connected{status.email ? <> as <strong>{status.email}</strong></> : null}. Meetings you book get a Google Meet link, and Google emails the invitations when you choose to send them.</p>
      ) : status.needsReconnect ? (
        <p className="rounded-xl bg-warn-soft px-3 py-2 text-warn">The connection has expired. Reconnect to keep booking meetings.</p>
      ) : (
        <p className="text-ink-soft">Connect your Google Calendar to book meetings with a Meet link and send invitations from your own account. SalesPilot only adds, moves or cancels the events you book here, and only when you press the button.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {!status.connected && <a href={connect} className="btn-primary">{status.needsReconnect ? "Reconnect Google Calendar" : "Connect Google Calendar"}</a>}
        {(status.connected || status.needsReconnect) && <button className="btn-secondary" disabled={busy} onClick={() => run(() => api("calendar", { method: "DELETE" }))}>Disconnect</button>}
      </div>
      <ErrorNote message={error} />
    </div>
  );
}

interface TokenInfo { id: string; name: string; prefix: string; scope: "read" | "read_write"; expiresAt: string; lastUsedAt: string | null; revoked: boolean }

export function TokensPanel({ tokens, endpoint, enabled }: { tokens: TokenInfo[]; endpoint: string; enabled: boolean }) {
  const { busy, error, run } = useAction();
  const [created, setCreated] = useState<string | null>(null);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const v = Object.fromEntries(new FormData(form)) as Record<string, string>;
    void run(async () => { const r = await api<{ token: string }>("tokens", { body: { name: v.name, scope: v.scope, days: Number(v.days) } }); setCreated(r.token); form.reset(); });
  };
  if (!enabled) return <p className="text-sm text-ink-soft">The MCP server is turned off on this site.</p>;
  const active = tokens.filter((t) => !t.revoked && new Date(t.expiresAt) > new Date());
  return (
    <div className="space-y-4 text-sm">
      <p className="text-ink-soft">Use SalesPilot from Claude Code, Cursor, VS Code or any MCP client. A token acts as you, with your role. It can never approve a CRM update; that stays in the app.</p>
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
        <label className="block"><span className="label">Name</span><input name="name" className="input" required maxLength={60} placeholder="e.g. Claude Code on my laptop" /></label>
        <label className="block"><span className="label">Access</span><select name="scope" className="input"><option value="read">Read only</option><option value="read_write">Read & write</option></select></label>
        <label className="block"><span className="label">Expires</span><select name="days" className="input" defaultValue="30"><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select></label>
        <button className="btn-primary" disabled={busy}><KeyRound size={15} aria-hidden /> {busy ? "Creating…" : "Create token"}</button>
      </form>
      {created && (
        <div className="rise space-y-3 rounded-xl border border-ink bg-sun/40 p-3">
          <p className="font-semibold">Copy your token now. It won’t be shown again.</p>
          <CopyField value={created} label="Access token" />
          <p className="font-semibold">Claude Code</p>
          <CopyField value={`claude mcp add --transport http salespilot ${endpoint} --header "Authorization: Bearer ${created}"`} label="Claude Code command" />
          <p className="text-xs text-ink-soft">Cursor, VS Code and others: see the MCP guide in Docs for the JSON to paste. Keep the token out of shared files and repositories.</p>
        </div>
      )}
      {active.length > 0 && (
        <table className="table">
          <thead><tr><th>Name</th><th>Access</th><th>Last used</th><th>Expires</th><th /></tr></thead>
          <tbody>{active.map((t) => (
            <tr key={t.id}>
              <td><span className="font-semibold">{t.name}</span> <span className="font-mono text-xs text-ink-faint">{t.prefix}…</span></td>
              <td>{t.scope === "read" ? "Read only" : "Read & write"}</td>
              <td className="text-ink-soft">{t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleDateString("en-GB", { timeZone: "UTC" }) : "Never"}</td>
              <td className="text-ink-soft">{new Date(t.expiresAt).toLocaleDateString("en-GB", { timeZone: "UTC" })}</td>
              <td className="text-right"><button className="btn-secondary !px-2.5 !py-1.5 !text-xs" disabled={busy} onClick={() => run(() => api(`tokens/${t.id}`, { method: "DELETE" }))}>Revoke</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <ErrorNote message={error} />
    </div>
  );
}

type MfaStatusView = { enabled: boolean; enabledAt: string | null; required: boolean; canRequire: boolean; backupCodesLeft: number; mustEnroll: boolean };

/** A 6-digit code from the phone, or a backup code such as K7QFM-2XRAD. */
const isProof = (value: string) => /^\d{6}$/.test(value.replace(/\s/g, "")) || value.toUpperCase().replace(/[^A-Z2-7]/g, "").length === 10;

/** Backup codes are shown once, right after they are made. */
function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `SalesPilot backup codes for approvals\nEach code works once, in place of the code from your phone.\n\n${codes.join("\n")}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "salespilot-backup-codes.txt" });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="rise space-y-3 rounded-xl border-2 border-ink bg-canvas p-4" role="region" aria-label="Your backup codes">
      <p><strong>Save these backup codes now.</strong> If you lose your phone, each one works once in place of the phone code: to approve, to move to a new phone or to turn the phone code off. They won’t be shown again.</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-base sm:grid-cols-5" aria-label="Backup codes">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" onClick={async () => { await navigator.clipboard.writeText(text).catch(() => undefined); setCopied(true); }}>
          {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />} {copied ? "Copied" : "Copy all"}
        </button>
        <button type="button" className="btn-secondary" onClick={download}><Download size={15} aria-hidden /> Download .txt</button>
        <button type="button" className="btn-primary" onClick={onDone}>I’ve saved them</button>
      </div>
      <p className="text-xs text-ink-faint">Keep them somewhere safe and apart from your phone, such as a password manager or a printed copy.</p>
    </div>
  );
}

/**
 * Phone authenticator for approvals: scan, prove one code, save the backup codes. Moving to a new phone, new
 * backup codes and turning it off each need a current code or a backup code.
 */
export function MfaPanel({ status }: { status: MfaStatusView }) {
  const router = useRouter();
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string; moving: boolean } | null>(null);
  const [backup, setBackup] = useState<string[] | null>(null);
  const [task, setTask] = useState<"move" | "renew" | "off" | null>(null);
  const [code, setCode] = useState("");
  const [proof, setProof] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); router.refresh(); } catch (e) { setError(describeError(e)); }
    setBusy(false);
  };
  const open = (next: typeof task) => { setTask(next); setProof(""); setError(null); };
  const proofInput = (
    <input className="input w-48 text-center font-mono text-base tracking-widest uppercase" autoComplete="one-time-code" maxLength={12} placeholder="123456 or ABCDE-FGHIJ"
      aria-label="Code from your phone, or a backup code" value={proof} onChange={(e) => setProof(e.target.value)} />
  );
  const TASKS = {
    move: { intro: "Moving to a new phone? First prove it’s you with a code from your current phone, or with a backup code if the phone is lost.", button: "Continue", danger: false,
      act: async () => { setSetup(await api("mfa/setup", { body: { code: proof } })); setTask(null); setCode(""); } },
    renew: { intro: "Make 10 new backup codes. Your old backup codes stop working.", button: "Make new codes", danger: false,
      act: async () => { setBackup((await api<{ backupCodes: string[] }>("mfa/backup-codes", { body: { code: proof } })).backupCodes); setTask(null); } },
    off: { intro: "Type a current code, or a backup code, to turn the phone code off. Approvals will then show a code on screen instead.", button: "Turn off", danger: true,
      act: async () => { await api("mfa/disable", { body: { code: proof } }); setTask(null); } },
  } as const;

  if (backup) return <BackupCodes codes={backup} onDone={() => { setBackup(null); router.refresh(); }} />;

  return (
    <div className="space-y-4 text-sm">
      {setup ? (
        <div className="rise grid gap-4 sm:grid-cols-[auto_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="QR code to add SalesPilot to your authenticator app" width={180} height={180} className="rounded-lg bg-white p-2 ring-1 ring-line" />
          <ol className="list-decimal space-y-2 pl-5">
            {setup.moving && <li className="list-none -ml-5 rounded-lg bg-warn-soft px-3 py-2 text-warn">Scan this with your <strong>new</strong> phone. Your old phone keeps working until you finish.</li>}
            <li>Open your authenticator app and tap <strong>+</strong> → <strong>Scan a QR code</strong>.</li>
            <li>Can’t scan? Choose “Enter a setup key” and type: <span className="mt-1 block font-mono text-xs break-all">{setup.secret}</span></li>
            <li>Type the 6-digit code the app shows for SalesPilot:
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input className="input w-36 text-center font-mono text-lg tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000"
                  aria-label="6-digit code from the app" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
                <button className="btn-primary" disabled={busy || code.length !== 6} onClick={() => run(async () => {
                  const done = await api<{ backupCodes: string[] }>("mfa/confirm", { body: { code } });
                  setSetup(null); setCode(""); setBackup(done.backupCodes);
                })}>{setup.moving ? "Switch to this phone" : "Turn on"}</button>
                <button className="btn-secondary" onClick={() => setSetup(null)}>Cancel</button>
              </div>
            </li>
          </ol>
        </div>
      ) : status.enabled ? (
        <div className="space-y-3">
          <p className="flex items-center gap-2"><span className="inline-block size-2.5 rounded-full bg-ok" aria-hidden /> <strong>On.</strong> Approvals ask for the 6-digit code from your phone{status.enabledAt ? ` (since ${new Date(status.enabledAt).toLocaleDateString("en-GB", { timeZone: "UTC" })})` : ""}.</p>
          <p className={status.backupCodesLeft <= 3 ? "font-semibold text-warn" : "text-ink-soft"}>
            <KeyRound size={14} className="mr-1 inline" aria-hidden />
            {status.backupCodesLeft} of 10 backup codes left{status.backupCodesLeft <= 3 ? ": make new ones soon." : "."}
          </p>
          {!task && (
            <div className="flex flex-wrap gap-2">
              <button className="btn-secondary !py-1.5 !text-xs" onClick={() => open("move")}><Smartphone size={13} aria-hidden /> New or lost phone</button>
              <button className="btn-secondary !py-1.5 !text-xs" onClick={() => open("renew")}><KeyRound size={13} aria-hidden /> New backup codes</button>
              <button className="btn-secondary !py-1.5 !text-xs" onClick={() => open("off")}>Turn off</button>
            </div>
          )}
          {task && (
            <div className="rise space-y-2 rounded-lg bg-canvas p-3">
              <p>{TASKS[task].intro}</p>
              <div className="flex flex-wrap items-center gap-2">
                {proofInput}
                <button className={TASKS[task].danger ? "btn-danger" : "btn-primary"} disabled={busy || !isProof(proof)} onClick={() => run(TASKS[task].act)}>{TASKS[task].button}</button>
                <button className="btn-secondary" onClick={() => setTask(null)}>Cancel</button>
              </div>
              {task === "move" && <p className="text-xs text-ink-faint">Lost your phone and your backup codes? Ask a workspace admin to reset your phone code in Settings → Team.</p>}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {status.mustEnroll && <p role="status" className="rounded-lg bg-warn-soft px-3 py-2 text-warn"><strong>Your phone code was reset.</strong> Set it up again on your phone before you approve CRM updates.</p>}
          <p className="text-ink-soft">Approving a CRM update will ask for a code from your phone, so a stolen password or an unlocked laptop isn’t enough to change the CRM. Works with Google Authenticator, Microsoft Authenticator or Authy. You also get backup codes in case you lose the phone.</p>
          <button className="btn-primary" disabled={busy} onClick={() => run(async () => { setSetup(await api("mfa/setup", { method: "POST" })); setCode(""); })}>Set up authenticator</button>
        </div>
      )}
      {status.canRequire && (
        <label className="flex items-start gap-2 border-t border-line pt-3">
          <input type="checkbox" className="mt-0.5" checked={status.required} disabled={busy}
            onChange={(e) => { const required = e.target.checked; void run(async () => { await api("mfa/required", { method: "PUT", body: { required } }); }); }} />
          <span><strong>Require it for everyone who approves</strong> in this workspace. Approvers without an authenticator are asked to set one up first.</span>
        </label>
      )}
      {!status.canRequire && status.required && <p className="text-xs text-ink-faint">Your workspace requires an authenticator for approvals.</p>}
      <ErrorNote message={error} />
    </div>
  );
}

interface CurrencyView {
  target: string; base: string; rates: Record<string, number>; ratesUpdatedAt: string | null; ratesUpdatedBy: string | null; chosen: boolean;
  mode: "live" | "manual"; source: { name: string; url: string } | null; stale: boolean; liveUnavailable: boolean;
  manualRates: Record<string, number>; manualUpdatedAt: string | null;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const rateText = (r: number) => (r >= 100 ? r.toLocaleString("en-US", { maximumFractionDigits: 2 }) : r.toLocaleString("en-US", { maximumSignificantDigits: 5 }));

/**
 * The person's display currency, and for admins the workspace currency and where exchange rates come from:
 * live daily rates from a free public source (the default), or rates they type.
 */
export function CurrencyPanel({ view, currencies, canManage, isDemo }: { view: CurrencyView; currencies: string[]; canManage: boolean; isDemo: boolean }) {
  const mine = useAction();
  const admin = useAction();
  const refresh = useAction();
  const [base, setBase] = useState(view.base);
  const [mode, setMode] = useState(view.mode);
  const [rates, setRates] = useState<Record<string, string>>(Object.fromEntries(Object.entries(view.manualRates).map(([c, r]) => [c, String(r)])));
  const [saved, setSaved] = useState(false);
  const usable = currencies.filter((c) => c === view.base || view.rates[c]);
  const changeBase = (next: string) => { setBase(next); if (next !== view.base) setRates({}); };
  const saveRates = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    const clean = Object.fromEntries(Object.entries(rates).filter(([c, v]) => c !== base && v.trim() !== "").map(([c, v]) => [c, Number(v)]));
    void admin.run(async () => { await api("currency/workspace", { method: "PUT", body: { base, mode, rates: clean } }); setSaved(true); });
  };
  const liveShown = view.mode === "live" && view.source && view.ratesUpdatedAt;
  return (
    <div className="space-y-5">
      <label className="block max-w-sm"><span className="label">Show money in</span>
        <select className="input" value={view.chosen ? view.target : ""} disabled={mine.busy}
          onChange={(e) => void mine.run(async () => { await api("currency/display", { method: "PUT", body: { currency: e.target.value || null } }); })}>
          <option value="">The workspace currency ({view.base})</option>
          {usable.filter((c) => c !== view.base).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <span className="mt-1.5 block text-xs text-ink-faint">Totals on the dashboard, pipeline, deals at risk and clients are shown in this currency. Each amount is still stored as it was said in the meeting, and a converted amount is marked with ≈.</span>
      </label>
      <ErrorNote message={mine.error} />

      <div className="rounded-xl border border-line bg-canvas/60 p-3 text-xs text-ink-soft">
        {liveShown ? (
          <p>Live rates.{view.stale && <span className="text-warn"> They couldn’t be refreshed lately, so they may be out of date.</span>}</p>
        ) : view.mode === "live" ? (
          <p className="text-warn">Live rates couldn’t be fetched yet{Object.keys(view.manualRates).length ? ", so the workspace’s own rates are used" : ". Amounts in other currencies are left out of totals until they can be"}.</p>
        ) : (
          <p>This workspace uses rates typed by an admin{view.manualUpdatedAt ? `, last set ${day(view.manualUpdatedAt)}${view.ratesUpdatedBy ? ` by ${view.ratesUpdatedBy}` : ""}` : ""}.</p>
        )}
        {Object.keys(view.rates).length > 0 && (
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums sm:grid-cols-3">
            {currencies.filter((c) => c !== view.base && view.rates[c]).map((c) => <span key={c}>1 {c} = {rateText(view.rates[c]!)} {view.base}</span>)}
          </div>
        )}
      </div>

      {canManage && !isDemo && (
        <form onSubmit={saveRates} className="border-t border-line pt-5">
          <p className="text-sm font-semibold">Workspace currency and exchange rates <span className="font-normal text-ink-faint">· admins</span></p>
          <label className="mt-3 block max-w-sm"><span className="label">Workspace currency</span>
            <select className="input" value={base} onChange={(e) => changeBase(e.target.value)}>{currencies.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </label>
          <fieldset className="mt-4">
            <legend className="label">Exchange rates</legend>
            <div className="space-y-2 text-sm">
              <label className="flex items-start gap-2"><input type="radio" name="fx-mode" className="mt-1" checked={mode === "live"} onChange={() => setMode("live")} />
                <span><span className="font-semibold">Live, updated daily</span><span className="block text-xs text-ink-faint">From a free public source, no account or key needed. If it can’t be reached, the last rates are kept, or the rates below are used.</span></span></label>
              <label className="flex items-start gap-2"><input type="radio" name="fx-mode" className="mt-1" checked={mode === "manual"} onChange={() => setMode("manual")} />
                <span><span className="font-semibold">Set by hand</span><span className="block text-xs text-ink-faint">Only the rates typed below are used, for example your finance team’s monthly rates.</span></span></label>
            </div>
          </fieldset>
          {base !== view.base && <p className="mt-2 text-xs text-warn">Rates are written in the workspace currency, so type them again for {base}.</p>}
          <p className="mt-4 text-xs text-ink-soft">{mode === "live" ? "Your own rates, used only when live rates can’t be fetched. Optional." : `How much one unit of each currency is worth in ${base}. Leave a currency empty if you don’t use it: amounts in it are then shown as they were said and left out of totals, with a note saying so.`}</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {currencies.filter((c) => c !== base).map((c) => (
              <label key={c} className="flex items-center gap-2 text-sm">
                <span className="w-14 shrink-0 tabular-nums text-ink-soft">1 {c} =</span>
                <input className="input py-1 tabular-nums" inputMode="decimal" type="number" min="0" step="any" aria-label={`${base} per 1 ${c}`} value={rates[c] ?? ""}
                  onChange={(e) => setRates({ ...rates, [c]: e.target.value })} />
                <span className="shrink-0 text-ink-faint">{base}</span>
              </label>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button className="btn-primary" disabled={admin.busy}>{admin.busy ? "Saving…" : "Save currency settings"}</button>
            {view.mode === "live" && (
              <button type="button" className="btn-secondary" disabled={refresh.busy} onClick={() => void refresh.run(async () => { await api("currency/refresh", { body: {} }); })}>
                {refresh.busy ? "Checking…" : "Refresh live rates now"}
              </button>
            )}
            {saved && <span role="status" className="text-sm text-ok">Saved.</span>}
          </div>
          <div className="mt-2"><ErrorNote message={admin.error ?? refresh.error} /></div>
        </form>
      )}
    </div>
  );
}
