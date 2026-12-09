import type { Role } from "../domain/types";
import { AppError } from "../errors";

export type Permission =
  | "crm.read" | "transcript.process" | "proposal.edit" | "proposal.approve" | "data.delete" | "org.manage" | "pipeline.oversee" | "team.invite";

/** Mirrors the role_permissions seed data (a test keeps the two in step). */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  rep: ["crm.read", "transcript.process"],
  manager: ["crm.read", "transcript.process", "proposal.edit", "proposal.approve", "data.delete", "pipeline.oversee", "team.invite"],
  // Leadership oversees and approves, and can also plan meetings and add calls (leaders join key client calls).
  leadership: ["crm.read", "transcript.process", "proposal.edit", "proposal.approve", "data.delete", "pipeline.oversee", "team.invite"],
  admin: ["crm.read", "transcript.process", "proposal.edit", "proposal.approve", "data.delete", "org.manage", "pipeline.oversee", "team.invite"],
};

export const ROLE_LABELS: Record<Role, string> = { rep: "Sales person", manager: "Sales manager", leadership: "Leadership", admin: "Workspace admin" };

/** Seniority, used so nobody can invite someone more senior than themselves. */
export const ROLE_RANK: Record<Role, number> = { rep: 1, manager: 2, leadership: 3, admin: 4 };

/** The roles a person may pick for themselves when they create their own workspace. */
export const SELF_SERVE_ROLES = ["rep", "manager", "leadership"] as const;

export interface AuthContext {
  sessionId: string;
  orgId: string;
  orgName: string;
  userId: string;
  userName: string;
  role: Role;
  isDemo: boolean;
  /** Platform owner (see auth/owner.ts). Grants the owner console, never access to other tenants' content. */
  isOwner: boolean;
  /** Signed up with a site owner address that isn't confirmed yet: owner rights wait for the confirmation. */
  ownerPending?: boolean;
  /** Created this workspace: may manage it (invite any role, remove people) whatever their sales role. */
  isWorkspaceOwner?: boolean;
  /** Present for web sessions; used for shared-quota accounting. */
  ipHash: string;
  /** Has finished or skipped the tour for their current role (stored on the account, per role). */
  tourSeen?: boolean;
  /** The roles whose tour this person has already seen, to tell a new role apart from a first visit. */
  tourSeenRoles?: Role[];
  /** IANA time zone for showing and entering times. */
  timeZone?: string;
  /** Set when the request came through an MCP access token; read-only tokens cannot change anything. */
  tokenScope?: "read" | "read_write";
}

const READ_ONLY: Permission[] = ["crm.read", "pipeline.oversee"];

export const can = (ctx: AuthContext, permission: Permission) => {
  if (ctx.tokenScope && (permission === "proposal.approve" || permission === "proposal.edit")) return false;
  if (ctx.tokenScope === "read" && !READ_ONLY.includes(permission)) return false;
  if ((permission === "org.manage" || permission === "team.invite") && ctx.isWorkspaceOwner) return true;
  return ROLE_PERMISSIONS[ctx.role]?.includes(permission) ?? false;
};

export function requirePermission(ctx: AuthContext, permission: Permission): void {
  if (can(ctx, permission)) return;
  if (ctx.tokenScope && (permission === "proposal.approve" || permission === "proposal.edit")) {
    throw new AppError("forbidden", "Approvals can only be made by a person in the SalesPilot app, never through an access token.");
  }
  if (ctx.tokenScope === "read" && ROLE_PERMISSIONS[ctx.role]?.includes(permission)) {
    throw new AppError("forbidden", "This access token is read-only. Create a read & write token in SalesPilot → Settings → Access tokens to do this.");
  }
  throw new AppError("forbidden", `Your role (${ROLE_LABELS[ctx.role]}) does not allow this action.`);
}
