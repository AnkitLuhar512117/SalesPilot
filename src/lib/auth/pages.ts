/**
 * Which pages of the app each role sees. The menu shows only these, the tour visits only these, and pages a role may
 * not use check again themselves. Every rule is a permission, so the menu, the pages and the API always agree:
 *
 *   Sales person      plans meetings, adds calls, follows its CRM updates, reads the CRM and its own deals' health
 *   Sales manager     all of that, plus approvals, deals at risk, CRM reliability and the audit log
 *   Leadership        everything a manager sees; home is the pipeline overview
 *   Workspace admin   everything, plus integrations and managing people
 */
import type { Role } from "../domain/types";
import { can, ROLE_PERMISSIONS, type AuthContext, type Permission } from "./context";

export const PAGE_PERMISSION: Record<string, Permission> = {
  "/app/plans": "transcript.process",
  "/app/workspace": "transcript.process",
  "/app/approvals": "proposal.approve",
  "/app/forecast": "pipeline.oversee",
  "/app/reliability": "pipeline.oversee",
  "/app/activity": "pipeline.oversee",
  "/app/integrations": "org.manage",
};

/** Every page in the menu, in menu order. */
export const MENU_PAGES = [
  "/app", "/app/copilot", "/app/plans", "/app/workspace", "/app/meetings", "/app/proposals", "/app/approvals",
  "/app/clients", "/app/accounts", "/app/contacts", "/app/deals",
  "/app/forecast", "/app/pipeline", "/app/prep", "/app/reliability",
  "/app/activity", "/app/integrations", "/app/settings",
] as const;

export function pageAllowed(ctx: AuthContext, href: string): boolean {
  const permission = PAGE_PERMISSION[href];
  return !permission || can(ctx, permission);
}

/** The menu entries this person's role may not use. */
export function hiddenPages(ctx: AuthContext): string[] {
  return Object.keys(PAGE_PERMISSION).filter((href) => !pageAllowed(ctx, href));
}

/** The menu a role has, before anything a workspace owner gets on top. */
export function rolePages(role: Role): string[] {
  return MENU_PAGES.filter((href) => {
    const permission = PAGE_PERMISSION[href];
    return !permission || ROLE_PERMISSIONS[role].includes(permission);
  });
}
