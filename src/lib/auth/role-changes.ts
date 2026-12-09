/**
 * Role changes in words, and who may ask for and confirm them. Pure: used by the server to decide, and by the
 * settings page to explain before anything is sent.
 */
import type { Role } from "../domain/types";
import { ROLE_LABELS, ROLE_PERMISSIONS, type Permission } from "./context";

const ABILITY: Partial<Record<Permission, string>> = {
  "transcript.process": "plan meetings, add call transcripts and keep client records up to date",
  "proposal.approve": "approve CRM updates (never their own while someone else can)",
  "pipeline.oversee": "see deals at risk, CRM reliability and the audit log for the whole team",
  "team.invite": "invite people to the workspace",
  "org.manage": "manage the workspace: people, roles and integrations",
};

export interface RoleChange { from: Role; to: Role; promoted: boolean; gains: string[]; loses: string[] }

const RANK: Record<Role, number> = { rep: 1, manager: 2, leadership: 3, admin: 4 };

export function describeRoleChange(from: Role, to: Role): RoleChange {
  const had = new Set(ROLE_PERMISSIONS[from]);
  const has = new Set(ROLE_PERMISSIONS[to]);
  const words = (ps: Permission[]) => ps.map((p) => ABILITY[p]).filter((w): w is string => Boolean(w));
  return {
    from, to, promoted: RANK[to] > RANK[from],
    gains: words([...has].filter((p) => !had.has(p))),
    loses: words([...had].filter((p) => !has.has(p))),
  };
}

export function roleChangeLines(change: RoleChange): string[] {
  const lines = [`${ROLE_LABELS[change.from]} → ${ROLE_LABELS[change.to]}.`];
  if (change.gains.length) lines.push(`Can now: ${change.gains.join("; ")}.`);
  if (change.loses.length) lines.push(`Can no longer: ${change.loses.join("; ")}.`);
  if (!change.gains.length && !change.loses.length) lines.push("Same permissions; the menu and home page change to match the role.");
  return lines;
}

/**
 * Who confirms a role change: someone more senior than the person's current role and at least as senior as the new
 * one. A sales person's change: a sales manager, leadership or an admin. A sales manager's: leadership or an admin.
 * Leadership's: an admin only. Anything to or from admin: the workspace owner only (an empty list).
 */
export function confirmerRoles(from: Role, to: Role): Role[] {
  if (from === "admin" || to === "admin") return [];
  return (Object.keys(RANK) as Role[]).filter((r) => RANK[r] > RANK[from] && RANK[r] >= RANK[to]);
}

const ROLE_A: Record<Role, string> = { rep: "a sales person", manager: "a sales manager", leadership: "leadership", admin: "a workspace admin" };

export function confirmerLabel(from: Role, to: Role): string {
  const names = confirmerRoles(from, to).map((r) => ROLE_A[r]);
  if (!names.length) return "the workspace owner";
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

export interface RoleActor { userId: string; role: Role; isWorkspaceOwner: boolean; canManage: boolean; canInvite: boolean; isDemo: boolean }

/**
 * The roles this person may ask for on someone's behalf (never the role they have now). The owner may ask for any
 * role, their own included; an admin for anyone but admins; a sales manager or leadership for people junior to them,
 * up to their own level. Asking is not changing: someone else confirms (see confirmerRoles).
 */
export function requestableRoles(actor: RoleActor, target: { userId: string; role: Role; isOwner: boolean }): Role[] {
  if (actor.isDemo) return [];
  const all = (Object.keys(RANK) as Role[]).filter((r) => r !== target.role);
  if (target.userId === actor.userId) return actor.isWorkspaceOwner ? all : [];
  if (target.isOwner) return [];
  if (actor.isWorkspaceOwner) return all;
  if (actor.canManage) return target.role === "admin" ? [] : all.filter((r) => r !== "admin");
  if (actor.canInvite && RANK[target.role] < RANK[actor.role]) return all.filter((r) => r !== "admin" && RANK[r] <= RANK[actor.role]);
  return [];
}
