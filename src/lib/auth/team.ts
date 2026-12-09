/**
 * Teams: invitations, membership, roles, email verification, password reset and switching workspace.
 * Roles are only ever set by the server: a person chooses their own role only for a workspace they create;
 * everyone who joins an existing team gets the role in the invitation a manager sent.
 */
import { actor, recordAudit } from "../audit/service";
import { config } from "../config";
import { hashPassword, randomToken, sha256 } from "../crypto";
import { asSystem, type Queryable } from "../db/client";
import type { Role } from "../domain/types";
import { layout, mailConfigured, sendMail } from "../email/mailer";
import { AppError } from "../errors";
import { enforce } from "../ratelimit/service";
import { can, requirePermission, ROLE_LABELS, ROLE_RANK, type AuthContext } from "./context";
import { confirmerLabel, confirmerRoles, describeRoleChange, requestableRoles, roleChangeLines, type RoleActor } from "./role-changes";

const INVITE_DAYS = 7;
const VERIFY_HOURS = 48;
const RESET_MINUTES = 30;

export const siteUrl = (origin?: string) => (config().APP_URL || origin || "http://localhost:3000").replace(/\/$/, "");

export interface Invite { id: string; organizationId: string; organizationName: string; email: string; role: Role; invitedByName: string; expiresAt: string }

/** A usable invitation (not expired, revoked or accepted), or a clear error. */
export async function findInvite(q: Queryable, token: string): Promise<Invite> {
  const [row] = await q.query<Record<string, any>>(
    `SELECT i.*, o.name AS org_name FROM organization_invites i JOIN organizations o ON o.id = i.organization_id WHERE i.token_hash = $1`, [sha256(token)]);
  if (!row) throw new AppError("not_found", "This invitation link is not valid.");
  if (row.revoked_at) throw new AppError("forbidden", "This invitation was withdrawn. Ask your manager for a new one.");
  if (row.accepted_at) throw new AppError("conflict", "This invitation has already been used.");
  if (new Date(row.expires_at) < new Date()) throw new AppError("expired", "This invitation has expired. Ask your manager for a new one.");
  return { id: row.id, organizationId: row.organization_id, organizationName: row.org_name, email: row.email, role: row.role_key, invitedByName: row.invited_by_name, expiresAt: new Date(row.expires_at).toISOString() };
}

/** What the invitation page shows before the person signs up or signs in. */
export async function describeInvite(token: string): Promise<Pick<Invite, "organizationName" | "email" | "role" | "invitedByName" | "expiresAt">> {
  const invite = await asSystem((q) => findInvite(q, token));
  return { organizationName: invite.organizationName, email: invite.email, role: invite.role, invitedByName: invite.invitedByName, expiresAt: invite.expiresAt };
}

export async function joinByInvite(q: Queryable, invite: Invite, userId: string, userName: string): Promise<void> {
  const used = await q.query("UPDATE organization_invites SET accepted_at = now() WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id", [invite.id]);
  if (!used.length) throw new AppError("conflict", "This invitation has already been used.");
  await q.query(
    `INSERT INTO organization_members (organization_id, user_id, role_key) VALUES ($1,$2,$3)
     ON CONFLICT (organization_id, user_id) DO UPDATE SET role_key = EXCLUDED.role_key`, [invite.organizationId, userId, invite.role]);
  await recordAudit(q, invite.organizationId, { actorId: userId, actorName: userName, actorType: "user", action: "org.member_joined", entityType: "user", entityId: userId, metadata: { role: invite.role, inviteId: invite.id } });
}

/** A signed-in person whose email matches accepts an invitation to another workspace and moves their session there. */
export async function acceptInvite(ctx: AuthContext, token: string): Promise<{ organizationId: string }> {
  return asSystem(async (q) => {
    const invite = await findInvite(q, token);
    const [me] = await q.query<{ email: string }>("SELECT email FROM users WHERE id = $1", [ctx.userId]);
    if (me?.email !== invite.email) throw new AppError("forbidden", "This invitation was sent to a different email address. Sign in with that address.");
    await q.query("UPDATE users SET email_verified = true WHERE id = $1", [ctx.userId]);
    await joinByInvite(q, invite, ctx.userId, ctx.userName);
    await q.query("UPDATE sessions SET organization_id = $2 WHERE id = $1", [ctx.sessionId, invite.organizationId]);
    return { organizationId: invite.organizationId };
  });
}

/**
 * Invites a person by email. Managers and leadership can invite people up to their own seniority;
 * the workspace owner can invite any role. The link is emailed, and also returned so it can be shared by hand.
 */
export async function createInvite(ctx: AuthContext, input: { email: string; role: Role }, origin?: string): Promise<{ inviteId: string; link: string; emailed: boolean }> {
  requirePermission(ctx, "team.invite");
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces cannot invite people.");
  if (input.role === "admin" && !ctx.isWorkspaceOwner) throw new AppError("forbidden", "Only the workspace owner can invite an admin.");
  if (!ctx.isWorkspaceOwner && ROLE_RANK[input.role] > ROLE_RANK[ctx.role]) throw new AppError("forbidden", `You can't invite someone as ${ROLE_LABELS[input.role]}, which is more senior than your role.`);
  await enforce(`invite:${ctx.userId}`, 30, 3600);
  const email = input.email.trim().toLowerCase();
  const token = randomToken();
  const result = await asSystem(async (q) => {
    const member = await q.query("SELECT 1 FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = $1 AND u.email = $2", [ctx.orgId, email]);
    if (member.length) throw new AppError("conflict", "That person is already in this workspace.");
    // A newer invitation replaces any open one for the same address.
    await q.query("UPDATE organization_invites SET revoked_at = now() WHERE organization_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL", [ctx.orgId, email]);
    const [row] = await q.query<{ id: string }>(
      `INSERT INTO organization_invites (organization_id, email, role_key, token_hash, invited_by, invited_by_name, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [ctx.orgId, email, input.role, sha256(token), ctx.userId, ctx.userName, new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString()]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "org.member_invited", entityType: "invite", entityId: row!.id, metadata: { role: input.role } });
    return row!.id;
  });
  const link = `${siteUrl(origin)}/invite/${token}`;
  const body = layout(`${ctx.userName} invited you to ${ctx.orgName} on SalesPilot`, [
    `You’ve been invited to join as ${ROLE_LABELS[input.role]}.`,
    `SalesPilot prepares a brief before each client meeting and keeps the CRM accurate after it, with a person approving every change.`,
    `This invitation works for ${INVITE_DAYS} days, for ${email} only.`,
  ], { label: "Accept the invitation", url: link });
  const emailed = await sendMail({ to: email, subject: `${ctx.userName} invited you to ${ctx.orgName} on SalesPilot`, ...body }, "invite");
  return { inviteId: result, link, emailed };
}

export async function listInvites(ctx: AuthContext) {
  requirePermission(ctx, "team.invite");
  return asSystem(async (q) => (await q.query<Record<string, any>>(
    `SELECT id, email, role_key, invited_by_name, expires_at, created_at FROM organization_invites
      WHERE organization_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC`, [ctx.orgId]))
    .map((r) => ({ id: r.id as string, email: r.email as string, role: r.role_key as Role, invitedByName: r.invited_by_name as string, expiresAt: new Date(r.expires_at).toISOString() })));
}

export async function revokeInvite(ctx: AuthContext, inviteId: string): Promise<void> {
  requirePermission(ctx, "team.invite");
  await asSystem(async (q) => {
    const rows = await q.query("UPDATE organization_invites SET revoked_at = now() WHERE id = $1 AND organization_id = $2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id", [inviteId, ctx.orgId]);
    if (!rows.length) throw new AppError("not_found", "Invitation not found.");
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "org.invite_revoked", entityType: "invite", entityId: inviteId });
  });
}

export interface Member { userId: string; name: string; email: string; role: Role; isOwner: boolean; joinedAt: string; phoneCode?: "on" | "off" | "reset" }

export async function listTeam(ctx: AuthContext): Promise<Member[]> {
  requirePermission(ctx, "crm.read");
  // Whether someone has a phone code is shown only to people who can reset it.
  const admin = can(ctx, "org.manage");
  return asSystem(async (q) => (await q.query<Record<string, any>>(
    `SELECT u.id, u.display_name, CASE WHEN u.is_demo THEN 'guest' ELSE u.email END AS email, m.role_key, m.is_owner, m.created_at,
            u.totp_enabled_at IS NOT NULL AS phone_code, u.totp_must_enroll
       FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = $1 ORDER BY m.is_owner DESC, u.display_name`, [ctx.orgId]))
    .map((r) => ({
      userId: r.id, name: r.display_name, email: r.email, role: r.role_key, isOwner: r.is_owner, joinedAt: new Date(r.created_at).toISOString(),
      ...(admin ? { phoneCode: (r.phone_code ? "on" : r.totp_must_enroll ? "reset" : "off") as "on" | "off" | "reset" } : {}),
    })));
}

const APPROVER_ROLES: Role[] = ["manager", "leadership", "admin"];
const ROLE_REQUEST_DAYS = 7;

export interface MemberImpact {
  name: string;
  role: Role;
  /** Open deals with this person as owner, which can be handed to someone else. */
  openDeals: number;
  /** CRM updates they submitted that are still waiting for a decision (they stay waiting; an approver decides). */
  pendingUpdates: number;
  /** Upcoming meetings they booked on their own Google Calendar. */
  bookedMeetings: number;
  /** Whether they are the only person left who can approve CRM updates. */
  lastApprover: boolean;
  /** People who can take over their open deals. */
  takeovers: Array<{ userId: string; name: string }>;
}

interface MemberRecord { is_owner: boolean; role_key: Role; display_name: string; email: string; is_demo: boolean; email_verified: boolean }
interface Confirmer { user_id: string; display_name: string; email: string; email_verified: boolean; is_demo: boolean }
interface RequestRow { id: string; user_id: string; user_name: string; requested_by: string; from_role: Role; to_role: Role; hand_over_to: string | null }

const MEMBER_SQL = `SELECT m.is_owner, m.role_key, u.display_name, u.email, u.is_demo, u.email_verified
  FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = $1 AND m.user_id = $2`;

async function memberRow(q: Queryable, orgId: string, userId: string): Promise<MemberRecord> {
  const [row] = await q.query<MemberRecord>(MEMBER_SQL, [orgId, userId]);
  if (!row) throw new AppError("not_found", "That person is not in this workspace.");
  return row;
}

async function approversOtherThan(q: Queryable, orgId: string, userId: string): Promise<number> {
  const [row] = await q.query<{ n: string }>("SELECT count(*) AS n FROM organization_members WHERE organization_id = $1 AND user_id <> $2 AND role_key = ANY($3)", [orgId, userId, APPROVER_ROLES]);
  return Number(row!.n);
}

const actorOf = (ctx: AuthContext): RoleActor => ({
  userId: ctx.userId, role: ctx.role, isWorkspaceOwner: Boolean(ctx.isWorkspaceOwner), canManage: can(ctx, "org.manage"), canInvite: can(ctx, "team.invite"), isDemo: ctx.isDemo,
});

/** May this person ask for role changes at all (owner, admins, sales managers and leadership)? */
const mayAskForRoles = (ctx: AuthContext) => !ctx.isDemo && (can(ctx, "org.manage") || can(ctx, "team.invite"));

/** What changing or removing this person affects, shown before the change is asked for. */
export async function memberImpact(ctx: AuthContext, userId: string): Promise<MemberImpact> {
  if (!mayAskForRoles(ctx)) requirePermission(ctx, "org.manage");
  return asSystem(async (q) => {
    const target = await memberRow(q, ctx.orgId, userId);
    if (!requestableRoles(actorOf(ctx), { userId, role: target.role_key, isOwner: target.is_owner }).length && !can(ctx, "org.manage")) {
      throw new AppError("forbidden", "You can only see this for people whose role you can ask to change.");
    }
    const [counts] = await q.query<{ deals: string; pending: string; booked: string }>(
      `SELECT (SELECT count(*) FROM deals WHERE organization_id = $1 AND owner_name = $3 AND stage_key NOT LIKE 'closed%') AS deals,
              (SELECT count(*) FROM crm_proposals WHERE organization_id = $1 AND created_by = $2 AND status = 'pending') AS pending,
              (SELECT count(*) FROM meeting_plans WHERE organization_id = $1 AND created_by = $2 AND status = 'planned' AND calendar_event_id IS NOT NULL AND scheduled_at > now()) AS booked`,
      [ctx.orgId, userId, target.display_name]);
    const takeovers = await q.query<{ user_id: string; display_name: string }>(
      `SELECT m.user_id, u.display_name FROM organization_members m JOIN users u ON u.id = m.user_id
        WHERE m.organization_id = $1 AND m.user_id <> $2 ORDER BY u.display_name`, [ctx.orgId, userId]);
    return {
      name: target.display_name, role: target.role_key,
      openDeals: Number(counts!.deals), pendingUpdates: Number(counts!.pending), bookedMeetings: Number(counts!.booked),
      lastApprover: APPROVER_ROLES.includes(target.role_key) && (await approversOtherThan(q, ctx.orgId, userId)) === 0,
      takeovers: takeovers.map((t) => ({ userId: t.user_id, name: t.display_name })),
    };
  });
}

/** Refuses a change that would leave nobody to approve CRM updates while other people still work in the workspace. */
async function assertApproverRemains(q: Queryable, orgId: string, userId: string, name: string, from: Role, to: Role | null): Promise<boolean> {
  const loses = APPROVER_ROLES.includes(from) && (to === null || !APPROVER_ROLES.includes(to));
  if (!loses || (await approversOtherThan(q, orgId, userId)) > 0) return loses;
  const [others] = await q.query<{ n: string }>("SELECT count(*) AS n FROM organization_members WHERE organization_id = $1 AND user_id <> $2", [orgId, userId]);
  if (Number(others!.n) > 0) {
    throw new AppError("conflict", `${name} is the only person who can approve CRM updates. Make someone else a sales manager, leadership or admin first, so updates don’t wait with nobody to approve them.`);
  }
  return loses;
}

async function handOver(q: Queryable, orgId: string, userId: string, fromName: string, handOverTo: string | null | undefined): Promise<number> {
  if (!handOverTo) return 0;
  if (handOverTo === userId) throw new AppError("bad_request", "Choose someone else to take over the deals.");
  const [taker] = await q.query<{ display_name: string; role_key: Role }>(
    "SELECT u.display_name, m.role_key FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = $1 AND m.user_id = $2", [orgId, handOverTo]);
  if (!taker) throw new AppError("not_found", "The person taking over isn't in this workspace.");
  const moved = await q.query<{ id: string }>(
    "UPDATE deals SET owner_name = $3, updated_at = now() WHERE organization_id = $1 AND owner_name = $2 AND stage_key NOT LIKE 'closed%' RETURNING id",
    [orgId, fromName, taker.display_name]);
  return moved.length;
}

/**
 * The people who may confirm this change right now, read live (someone whose role changed since counts as changed).
 * Never the person asking or the person affected. With nobody in the right roles (a small team), the workspace owner.
 */
async function confirmers(q: Queryable, orgId: string, req: Pick<RequestRow, "user_id" | "requested_by" | "from_role" | "to_role">): Promise<Confirmer[]> {
  const roles = confirmerRoles(req.from_role, req.to_role);
  const base = `SELECT m.user_id, u.display_name, u.email, u.email_verified, u.is_demo FROM organization_members m JOIN users u ON u.id = m.user_id
    WHERE m.organization_id = $1 AND m.user_id <> $2 AND m.user_id <> $3`;
  if (roles.length) {
    const people = await q.query<Confirmer>(`${base} AND m.role_key = ANY($4) ORDER BY u.display_name`, [orgId, req.user_id, req.requested_by, roles]);
    if (people.length) return people;
  }
  return q.query<Confirmer>(`${base} AND m.is_owner`, [orgId, req.user_id, req.requested_by]);
}

async function expireOld(q: Queryable, orgId: string) {
  await q.query("UPDATE role_change_requests SET status = 'expired', decided_at = now() WHERE organization_id = $1 AND status = 'pending' AND expires_at < now()", [orgId]);
}

/** Applies a confirmed role change. Call inside the transaction that records the decision. */
async function applyRoleChange(q: Queryable, ctx: AuthContext, req: RequestRow, target: MemberRecord): Promise<number> {
  const losesApproval = await assertApproverRemains(q, ctx.orgId, req.user_id, target.display_name, target.role_key, req.to_role);
  const handedOver = await handOver(q, ctx.orgId, req.user_id, target.display_name, req.hand_over_to);
  await q.query("UPDATE organization_members SET role_key = $3 WHERE organization_id = $1 AND user_id = $2", [ctx.orgId, req.user_id, req.to_role]);
  // Codes they asked for while they could approve stop working at once.
  if (losesApproval) await q.query("UPDATE approval_tokens SET used_at = now() WHERE organization_id = $1 AND user_id = $2 AND used_at IS NULL", [ctx.orgId, req.user_id]);
  await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "org.member_role_changed", entityType: "user", entityId: req.user_id, metadata: { from: req.from_role, role: req.to_role, requestId: req.id, dealsHandedOver: handedOver } });
  return handedOver;
}

async function mailRoleChanged(ctx: AuthContext, target: MemberRecord, from: Role, to: Role, confirmedBy: string) {
  if (target.is_demo || !target.email_verified) return;
  const [org] = await asSystem((q) => q.query<{ require_approval_mfa: boolean }>("SELECT require_approval_mfa FROM organizations WHERE id = $1", [ctx.orgId]));
  const lines = [
    `Your role in ${ctx.orgName} was changed, confirmed by ${confirmedBy}.`,
    ...roleChangeLines(describeRoleChange(from, to)),
    ...(APPROVER_ROLES.includes(to) && !APPROVER_ROLES.includes(from) && org?.require_approval_mfa
      ? ["This workspace asks approvers for a code from their phone: set it up in Settings → Approval security before your first approval."] : []),
    "Your menu changes the next time you open a page, and a short tour shows what your new role can do.",
  ];
  await sendMail({ to: target.email, subject: `Your role in ${ctx.orgName} is now ${ROLE_LABELS[to]}`, ...layout(`You’re now ${ROLE_LABELS[to]}`, lines, { label: "Open SalesPilot", url: `${siteUrl()}/app` }) }, "role").catch(() => false);
}

export interface RoleRequestResult {
  requestId: string;
  status: "pending" | "approved";
  /** Who may confirm it, in words ("a sales manager, leadership or a workspace admin"). */
  waitingFor: string;
  /** How many people were emailed to confirm it. */
  notified: number;
  selfApproved: boolean;
}

/**
 * Asks for a role change. Nothing changes yet: the people allowed to confirm it are emailed, and it waits in
 * Settings → Role changes with its status. Only when nobody else in the workspace could ever confirm it (a team of
 * one or two) does the workspace owner's own request apply at once, recorded as self-approved.
 */
export async function requestRoleChange(ctx: AuthContext, userId: string, input: { role: Role; handOverTo?: string; reason?: string }): Promise<RoleRequestResult> {
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces can't change people's roles. Use “View as” at the top to try each role.");
  if (!mayAskForRoles(ctx)) requirePermission(ctx, "org.manage");
  await enforce(`role-request:${ctx.userId}`, 30, 3600);
  const reason = input.reason?.trim().slice(0, 300) || null;
  const outcome = await asSystem(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`members:${ctx.orgId}`]);
    await expireOld(q, ctx.orgId);
    const target = await memberRow(q, ctx.orgId, userId);
    if (input.role === target.role_key) throw new AppError("bad_request", `${target.display_name} is already ${ROLE_LABELS[input.role]}.`);
    if (!requestableRoles(actorOf(ctx), { userId, role: target.role_key, isOwner: target.is_owner }).includes(input.role)) {
      throw new AppError("forbidden", userId === ctx.userId ? "Only the workspace owner can ask to change their own role. Ask them to change yours."
        : target.is_owner ? "The workspace owner's role can only be changed by the owner."
          : input.role === "admin" || target.role_key === "admin" ? "Only the workspace owner can make someone an admin or change an admin."
            : `You can't ask for that change: ${target.display_name} must be junior to you, and the new role can't be above yours.`);
    }
    const open = await q.query("SELECT 1 FROM role_change_requests WHERE organization_id = $1 AND user_id = $2 AND status = 'pending'", [ctx.orgId, userId]);
    if (open.length) throw new AppError("conflict", `A role change for ${target.display_name} is already waiting for confirmation. Withdraw it in Settings → Role changes first.`);
    await assertApproverRemains(q, ctx.orgId, userId, target.display_name, target.role_key, input.role);
    if (input.handOverTo) {
      if (input.handOverTo === userId) throw new AppError("bad_request", "Choose someone else to take over the deals.");
      const [taker] = await q.query<{ role_key: Role }>("SELECT role_key FROM organization_members WHERE organization_id = $1 AND user_id = $2", [ctx.orgId, input.handOverTo]);
      if (!taker) throw new AppError("not_found", "The person taking over isn't in this workspace.");
    }

    const [row] = await q.query<{ id: string }>(
      `INSERT INTO role_change_requests (organization_id, user_id, user_name, from_role, to_role, hand_over_to, reason, requested_by, requested_by_name, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [ctx.orgId, userId, target.display_name, target.role_key, input.role, input.handOverTo ?? null, reason, ctx.userId, ctx.userName,
        new Date(Date.now() + ROLE_REQUEST_DAYS * 86_400_000).toISOString()]);
    const request: RequestRow = { id: row!.id, user_id: userId, user_name: target.display_name, requested_by: ctx.userId, from_role: target.role_key, to_role: input.role, hand_over_to: input.handOverTo ?? null };
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "org.role_change_requested", entityType: "user", entityId: userId, metadata: { from: target.role_key, role: input.role, requestId: request.id } });

    const people = await confirmers(q, ctx.orgId, request);
    if (people.length) return { request, target, people, selfApproved: false };
    if (!ctx.isWorkspaceOwner) throw new AppError("conflict", "Nobody in this workspace can confirm that change yet. Ask the workspace owner.");
    await q.query("UPDATE role_change_requests SET status = 'approved', decided_by = $2, decided_by_name = $3, decided_at = now(), self_approved = true WHERE id = $1", [request.id, ctx.userId, ctx.userName]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "org.role_change_approved", entityType: "user", entityId: userId, metadata: { requestId: request.id, selfApproved: true } });
    await applyRoleChange(q, ctx, request, target);
    return { request, target, people, selfApproved: true };
  });

  const { request, target, people, selfApproved } = outcome;
  const waitingFor = confirmerLabel(request.from_role, request.to_role);
  if (selfApproved) {
    if (userId !== ctx.userId) await mailRoleChanged(ctx, target, request.from_role, request.to_role, `${ctx.userName} (nobody else in the workspace could confirm it)`);
    return { requestId: request.id, status: "approved", waitingFor, notified: 0, selfApproved: true };
  }
  let notified = 0;
  const lines = roleChangeLines(describeRoleChange(request.from_role, request.to_role));
  for (const p of people.filter((x) => x.email_verified && !x.is_demo)) {
    const sent = await sendMail({
      to: p.email,
      subject: `Please confirm: ${target.display_name} → ${ROLE_LABELS[request.to_role]}`,
      ...layout("A role change needs your confirmation", [
        `${ctx.userName} asked to change ${target.display_name}’s role in ${ctx.orgName}. It doesn’t happen until someone confirms it.`,
        ...lines,
        ...(reason ? [`Reason given: ${reason}`] : []),
        `It can be confirmed by ${waitingFor}. The request expires in ${ROLE_REQUEST_DAYS} days.`,
      ], { label: "Review the request", url: `${siteUrl()}/app/settings#role-changes` }),
    }, "role-request").catch(() => false);
    if (sent) notified++;
  }
  return { requestId: request.id, status: "pending", waitingFor, notified, selfApproved: false };
}

export type RoleRequestStatus = "pending" | "approved" | "rejected" | "cancelled" | "expired" | "outdated";

export interface RoleRequestView {
  id: string; userId: string; userName: string; from: Role; to: Role; reason: string | null;
  requestedBy: string; createdAt: string; expiresAt: string;
  status: RoleRequestStatus;
  decidedBy: string | null; decidedAt: string | null; note: string | null; selfApproved: boolean;
  handOverToName: string | null;
  waitingFor: string;
  /** Who can confirm it now, by name (waiting requests only). */
  confirmers: string[];
  canDecide: boolean;
  canCancel: boolean;
}

/**
 * Waiting and recent role changes with their status. Everyone who can ask for, confirm or approve anything sees them
 * all; anyone else sees the ones about them.
 */
export async function listRoleChanges(ctx: AuthContext): Promise<RoleRequestView[]> {
  requirePermission(ctx, "crm.read");
  if (ctx.isDemo) return [];
  return asSystem(async (q) => {
    await expireOld(q, ctx.orgId);
    const wide = mayAskForRoles(ctx) || can(ctx, "proposal.approve");
    const rows = await q.query<Record<string, any>>(
      `SELECT r.*, h.display_name AS hand_over_name FROM role_change_requests r LEFT JOIN users h ON h.id = r.hand_over_to
        WHERE r.organization_id = $1 AND ($2 OR r.user_id = $3 OR r.requested_by = $3)
        ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 30`, [ctx.orgId, wide, ctx.userId]);
    const views: RoleRequestView[] = [];
    for (const r of rows) {
      const pending = r.status === "pending";
      const people = pending ? await confirmers(q, ctx.orgId, r as RequestRow) : [];
      views.push({
        id: r.id, userId: r.user_id, userName: r.user_name, from: r.from_role, to: r.to_role, reason: r.reason,
        requestedBy: r.requested_by_name, createdAt: new Date(r.created_at).toISOString(), expiresAt: new Date(r.expires_at).toISOString(),
        status: r.status, decidedBy: r.decided_by_name, decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null, note: r.decision_note, selfApproved: r.self_approved,
        handOverToName: r.hand_over_name ?? null,
        waitingFor: confirmerLabel(r.from_role, r.to_role),
        confirmers: people.map((p) => p.display_name),
        canDecide: pending && people.some((p) => p.user_id === ctx.userId),
        canCancel: pending && (r.requested_by === ctx.userId || (Boolean(ctx.isWorkspaceOwner) && r.user_id !== ctx.userId)),
      });
    }
    return views;
  });
}

/**
 * Confirms or turns down a role change. Only someone the chain allows decides, never the person who asked or the
 * person affected, and everything is checked again now: they must still have the role the request started from, and
 * someone who approves CRM updates must remain.
 */
export async function decideRoleChange(ctx: AuthContext, requestId: string, input: { approve: boolean; note?: string }): Promise<{ status: "approved" | "rejected"; handedOver: number }> {
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces don't have role changes to confirm.");
  const note = input.note?.trim().slice(0, 300) || null;
  const result = await asSystem(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`members:${ctx.orgId}`]);
    const [req] = await q.query<RequestRow & { status: string; expires_at: string }>("SELECT * FROM role_change_requests WHERE id = $1 AND organization_id = $2 FOR UPDATE", [requestId, ctx.orgId]);
    if (!req) throw new AppError("not_found", "That role change request wasn't found.");
    if (req.status !== "pending") throw new AppError("conflict", `This request is already ${req.status}.`);
    if (new Date(req.expires_at) < new Date()) {
      await q.query("UPDATE role_change_requests SET status = 'expired', decided_at = now() WHERE id = $1", [requestId]);
      return { expired: true as const };
    }
    if (req.user_id === ctx.userId) throw new AppError("forbidden", "Someone else must confirm a change to your own role.");
    if (req.requested_by === ctx.userId) throw new AppError("forbidden", "You asked for this change, so someone else must confirm it.");
    const people = await confirmers(q, ctx.orgId, req);
    if (!people.some((p) => p.user_id === ctx.userId)) throw new AppError("forbidden", `This change must be confirmed by ${confirmerLabel(req.from_role, req.to_role)}.`);
    const [target] = await q.query<MemberRecord>(MEMBER_SQL, [ctx.orgId, req.user_id]);
    if (!target || target.role_key !== req.from_role) {
      await q.query("UPDATE role_change_requests SET status = 'outdated', decided_at = now() WHERE id = $1", [requestId]);
      return { outdated: true as const };
    }
    const handedOver = input.approve ? await applyRoleChange(q, ctx, req, target) : 0;
    await q.query("UPDATE role_change_requests SET status = $2, decided_by = $3, decided_by_name = $4, decision_note = $5, decided_at = now() WHERE id = $1",
      [requestId, input.approve ? "approved" : "rejected", ctx.userId, ctx.userName, note]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: input.approve ? "org.role_change_approved" : "org.role_change_rejected", entityType: "user", entityId: req.user_id, metadata: { requestId, from: req.from_role, role: req.to_role } });
    const [requester] = await q.query<{ email: string; email_verified: boolean; is_demo: boolean }>("SELECT email, email_verified, is_demo FROM users WHERE id = $1", [req.requested_by]);
    return { req, target, handedOver, requester };
  });
  // Recorded first (outside the failed transaction), then reported.
  if ("expired" in result) throw new AppError("expired", "This request expired. Ask for the change again if it’s still needed.");
  if ("outdated" in result) throw new AppError("conflict", "Their role changed, or they left, since this was asked, so the request no longer applies.");
  const { req, target, handedOver, requester } = result;
  if (input.approve) await mailRoleChanged(ctx, target, req.from_role, req.to_role, ctx.userName);
  if (requester?.email_verified && !requester.is_demo) {
    await sendMail({
      to: requester.email,
      subject: `${input.approve ? "Confirmed" : "Not confirmed"}: ${req.user_name} → ${ROLE_LABELS[req.to_role]}`,
      ...layout(input.approve ? "The role change was confirmed" : "The role change was turned down", [
        `${ctx.userName} ${input.approve ? "confirmed" : "turned down"} your request to change ${req.user_name} from ${ROLE_LABELS[req.from_role]} to ${ROLE_LABELS[req.to_role]}.`,
        ...(note ? [`Their note: ${note}`] : []),
        input.approve ? "It applies from their next page." : "Nothing changed.",
      ], { label: "See role changes", url: `${siteUrl()}/app/settings#role-changes` }),
    }, "role-decision").catch(() => false);
  }
  return { status: input.approve ? "approved" : "rejected", handedOver };
}

/** Withdraws a waiting request: by the person who asked, or the workspace owner. */
export async function cancelRoleChange(ctx: AuthContext, requestId: string): Promise<void> {
  await asSystem(async (q) => {
    const [req] = await q.query<{ requested_by: string; user_id: string; status: string }>("SELECT requested_by, user_id, status FROM role_change_requests WHERE id = $1 AND organization_id = $2", [requestId, ctx.orgId]);
    if (!req) throw new AppError("not_found", "That role change request wasn't found.");
    if (req.status !== "pending") throw new AppError("conflict", `This request is already ${req.status}.`);
    if (req.requested_by !== ctx.userId && !(ctx.isWorkspaceOwner && req.user_id !== ctx.userId)) throw new AppError("forbidden", "Only the person who asked, or the workspace owner, can withdraw it.");
    await q.query("UPDATE role_change_requests SET status = 'cancelled', decided_by = $2, decided_by_name = $3, decided_at = now() WHERE id = $1", [requestId, ctx.userId, ctx.userName]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "org.role_change_cancelled", entityType: "user", entityId: req.user_id, metadata: { requestId } });
  });
}

/**
 * Removes someone from the workspace (they left the company). Immediate, not a request: when someone leaves, their
 * access has to end at once. Only the owner and admins can do it (an admin, only by the owner). The last person who
 * approves CRM updates can't be removed while others remain, and their open deals can be handed to someone else.
 */
export async function removeMember(ctx: AuthContext, userId: string, handOverTo?: string): Promise<{ handedOver: number }> {
  requirePermission(ctx, "org.manage");
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces can't remove people.");
  if (userId === ctx.userId) throw new AppError("forbidden", "You can't remove yourself here.");
  const out = await asSystem(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`members:${ctx.orgId}`]);
    const target = await memberRow(q, ctx.orgId, userId);
    if (target.is_owner) throw new AppError("forbidden", "The workspace owner can't be removed.");
    if (!ctx.isWorkspaceOwner && target.role_key === "admin") throw new AppError("forbidden", "Only the workspace owner can change or remove an admin.");
    await assertApproverRemains(q, ctx.orgId, userId, target.display_name, target.role_key, null);
    const handedOver = await handOver(q, ctx.orgId, userId, target.display_name, handOverTo);
    await q.query("DELETE FROM organization_members WHERE organization_id = $1 AND user_id = $2", [ctx.orgId, userId]);
    await q.query("DELETE FROM sessions WHERE organization_id = $1 AND user_id = $2", [ctx.orgId, userId]);
    await q.query("UPDATE access_tokens SET revoked_at = now() WHERE organization_id = $1 AND user_id = $2 AND revoked_at IS NULL", [ctx.orgId, userId]);
    await q.query("DELETE FROM google_connections WHERE organization_id = $1 AND user_id = $2", [ctx.orgId, userId]);
    await q.query("UPDATE approval_tokens SET used_at = now() WHERE organization_id = $1 AND user_id = $2 AND used_at IS NULL", [ctx.orgId, userId]);
    await q.query("UPDATE role_change_requests SET status = 'outdated', decided_at = now() WHERE organization_id = $1 AND user_id = $2 AND status = 'pending'", [ctx.orgId, userId]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "org.member_removed", entityType: "user", entityId: userId, metadata: { role: target.role_key, dealsHandedOver: handedOver } });
    return { handedOver, target };
  });
  if (!out.target.is_demo && out.target.email_verified) {
    await sendMail({ to: out.target.email, subject: `You were removed from ${ctx.orgName} on SalesPilot`,
      ...layout("You were removed from a workspace", [`${ctx.userName} removed you from ${ctx.orgName} on SalesPilot. You no longer have access to it; your past work stays with the team.`]) }, "role").catch(() => false);
  }
  return { handedOver: out.handedOver };
}

// ---------- email verification and password reset ----------

async function issueToken(q: Queryable, userId: string, purpose: "verify" | "reset", ttlMs: number): Promise<string> {
  const token = randomToken();
  await q.query("UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL", [userId, purpose]);
  await q.query("INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1,$2,$3,$4)", [userId, purpose, sha256(token), new Date(Date.now() + ttlMs).toISOString()]);
  return token;
}

async function useToken(q: Queryable, token: string, purpose: "verify" | "reset"): Promise<string> {
  const [row] = await q.query<{ user_id: string }>(
    "UPDATE email_tokens SET used_at = now() WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now() RETURNING user_id", [sha256(token), purpose]);
  if (!row) throw new AppError("expired", purpose === "verify" ? "This verification link is invalid or has expired." : "This reset link is invalid or has expired. Ask for a new one.");
  return row.user_id;
}

export async function sendVerificationEmail(userId: string, origin?: string): Promise<boolean> {
  if (!mailConfigured() && !process.env.VITEST) return false;
  const found = await asSystem(async (q) => {
    const [u] = await q.query<{ email: string; display_name: string; email_verified: boolean }>("SELECT email, display_name, email_verified FROM users WHERE id = $1 AND NOT is_demo", [userId]);
    if (!u || u.email_verified) return null;
    return { ...u, token: await issueToken(q, userId, "verify", VERIFY_HOURS * 3_600_000) };
  });
  if (!found) return false;
  const body = layout("Confirm your email address", [`Hi ${found.display_name.split(" ")[0]}, please confirm this address for your SalesPilot account.`, `The link works for ${VERIFY_HOURS} hours.`],
    { label: "Confirm my email", url: `${siteUrl(origin)}/verify?token=${found.token}` });
  return sendMail({ to: found.email, subject: "Confirm your email for SalesPilot", ...body }, "verify");
}

export async function resendVerification(ctx: AuthContext, origin?: string): Promise<{ sent: boolean }> {
  await enforce(`verify-resend:${ctx.userId}`, 3, 3600);
  return { sent: await sendVerificationEmail(ctx.userId, origin) };
}

export async function verifyEmail(token: string): Promise<void> {
  await asSystem(async (q) => {
    const userId = await useToken(q, token, "verify");
    await q.query("UPDATE users SET email_verified = true WHERE id = $1", [userId]);
  });
}

/** Always answers the same way, so it cannot be used to find out which emails have accounts. */
export async function requestPasswordReset(emailInput: string, ipHash: string, origin?: string): Promise<{ ok: true }> {
  const email = emailInput.trim().toLowerCase();
  await enforce(`reset-ip:${ipHash}`, 10, 3600);
  await enforce(`reset-email:${sha256(email)}`, 3, 3600);
  const found = await asSystem(async (q) => {
    const [u] = await q.query<{ id: string; display_name: string }>("SELECT id, display_name FROM users WHERE email = $1 AND NOT is_demo", [email]);
    return u ? { ...u, token: await issueToken(q, u.id, "reset", RESET_MINUTES * 60_000) } : null;
  });
  if (found) {
    const body = layout("Reset your SalesPilot password", [`Hi ${found.display_name.split(" ")[0]}, someone asked to reset the password for this account.`,
      `The link works for ${RESET_MINUTES} minutes. If it wasn’t you, ignore this email: nothing changes.`], { label: "Choose a new password", url: `${siteUrl(origin)}/reset?token=${found.token}` });
    await sendMail({ to: email, subject: "Reset your SalesPilot password", ...body }, "reset");
  }
  return { ok: true };
}

export async function resetPassword(token: string, password: string): Promise<void> {
  const hash = await hashPassword(password);
  await asSystem(async (q) => {
    const userId = await useToken(q, token, "reset");
    // The link was delivered to the inbox, so the address is verified too. Every existing session ends.
    await q.query("UPDATE users SET password_hash = $2, email_verified = true WHERE id = $1", [userId, hash]);
    await q.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
  });
}

// ---------- profile and workspaces ----------

export async function updateProfile(ctx: AuthContext, input: { displayName?: string; timeZone?: string }): Promise<void> {
  if (ctx.isDemo && input.displayName) throw new AppError("forbidden", "Guest workspaces can't change the name.");
  if (input.timeZone) {
    try { new Intl.DateTimeFormat("en-GB", { timeZone: input.timeZone }); } catch { throw new AppError("bad_request", "That time zone is not recognised."); }
  }
  await asSystem((q) => q.query("UPDATE users SET display_name = coalesce($2, display_name), time_zone = coalesce($3, time_zone) WHERE id = $1",
    [ctx.userId, input.displayName?.trim() || null, input.timeZone ?? null]));
}

/** The tour for this person's current role was finished or skipped: it does not open by itself again for that role. */
export async function markTourSeen(ctx: AuthContext): Promise<void> {
  await asSystem((q) => q.query(
    `UPDATE users SET tour_seen_at = coalesce(tour_seen_at, now()),
            tour_seen_roles = CASE WHEN $2 = ANY(tour_seen_roles) THEN tour_seen_roles ELSE array_append(tour_seen_roles, $2) END
      WHERE id = $1`, [ctx.userId, ctx.role]));
}

export async function listWorkspaces(ctx: AuthContext) {
  return asSystem(async (q) => (await q.query<Record<string, any>>(
    `SELECT o.id, o.name, m.role_key FROM organization_members m JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND (o.expires_at IS NULL OR o.expires_at > now()) ORDER BY o.name`, [ctx.userId]))
    .map((r) => ({ id: r.id as string, name: r.name as string, role: r.role_key as Role, current: r.id === ctx.orgId })));
}

export async function switchWorkspace(ctx: AuthContext, organizationId: string): Promise<void> {
  await asSystem(async (q) => {
    const member = await q.query("SELECT 1 FROM organization_members WHERE user_id = $1 AND organization_id = $2", [ctx.userId, organizationId]);
    if (!member.length) throw new AppError("forbidden", "You are not a member of that workspace.");
    await q.query("UPDATE sessions SET organization_id = $2 WHERE id = $1", [ctx.sessionId, organizationId]);
  });
}
