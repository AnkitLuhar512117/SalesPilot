/** Each role sees only the menu entries it may use, and the API refuses the same team-wide reads. */
import { describe, expect, it } from "vitest";
import type { AuthContext } from "../src/lib/auth/context";
import { hiddenPages, pageAllowed } from "../src/lib/auth/pages";
import type { Role } from "../src/lib/domain/types";
import { routes } from "../src/lib/api/routes";

const as = (role: Role, extra: Partial<AuthContext> = {}): AuthContext =>
  ({ sessionId: "s", orgId: "o", orgName: "Org", userId: "u", userName: "Pat", role, isDemo: false, isOwner: false, ipHash: "h", ...extra });

describe("menu by role", () => {
  it("hides approvals and the team-wide pages from a sales person", () => {
    expect(hiddenPages(as("rep")).sort()).toEqual(["/app/activity", "/app/approvals", "/app/forecast", "/app/integrations", "/app/reliability"]);
    expect(pageAllowed(as("rep"), "/app/pipeline")).toBe(true);
    expect(pageAllowed(as("rep"), "/app/workspace")).toBe(true);
  });
  it("gives managers and leadership the team pages, and admins everything", () => {
    expect(hiddenPages(as("manager"))).toEqual(["/app/integrations"]);
    expect(hiddenPages(as("leadership"))).toEqual(["/app/integrations"]);
    expect(hiddenPages(as("admin"))).toEqual([]);
    // The workspace owner manages it whatever their sales role, so they see Integrations.
    expect(hiddenPages(as("manager", { isWorkspaceOwner: true }))).toEqual([]);
  });
  it("a sales person who created the workspace still does not approve", () => {
    expect(hiddenPages(as("rep", { isWorkspaceOwner: true }))).toContain("/app/approvals");
  });
  it("the API asks for the same permission as the pages", () => {
    const need = (path: string) => (routes.find((r) => r.method === "GET" && r.path === path) as { permission?: string } | undefined)?.permission;
    expect([need("reliability"), need("audit"), need("audit/verify")]).toEqual(["pipeline.oversee", "pipeline.oversee", "pipeline.oversee"]);
  });
});
