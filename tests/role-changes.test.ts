/**
 * Roles: each role's menu, what leadership may do, and every way a role can change. A role change is a request that
 * someone senior enough must confirm (a sales person's by a sales manager, leadership or an admin; a sales manager's
 * by leadership or an admin; leadership's by an admin; an admin's by the owner), never the person asking or the
 * person affected. Also removal, the last approver, and the guest workspace's "start over".
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approveProposal, requestConfirmation } from "../src/lib/approvals/service";
import { can, type AuthContext } from "../src/lib/auth/context";
import { MENU_PAGES, rolePages } from "../src/lib/auth/pages";
import { confirmerLabel, confirmerRoles, describeRoleChange, requestableRoles } from "../src/lib/auth/role-changes";
import { loadSamples, register, resetDemoWorkspace, resolveSession, setDemoRole, startDemo } from "../src/lib/auth/service";
import { cancelRoleChange, createInvite, decideRoleChange, listRoleChanges, markTourSeen, memberImpact, removeMember, requestRoleChange } from "../src/lib/auth/team";
import { asSystem, withTenant, type Database } from "../src/lib/db/client";
import { captureMailForTests } from "../src/lib/email/mailer";
import type { Role } from "../src/lib/domain/types";
import { SAMPLE_DEAL_NAMES } from "../src/lib/demo/seed";
import { createPlan } from "../src/lib/services/plans";
import { processTranscript } from "../src/lib/services/workflow";
import { closeTestDb, dealByName, openTestDb, sample } from "./helpers";

let db: Database;
let n = 0;
const ip = () => `roles-ip-${++n}`;

interface Person { ctx: AuthContext; refresh: () => Promise<AuthContext> }

async function signUp(email: string, extra: { role?: "rep" | "manager" | "leadership"; organizationName?: string; inviteToken?: string } = {}): Promise<Person> {
  const address = ip();
  const s = await register({ displayName: email.split("@")[0]!, email, password: "correct-horse-battery", organizationName: extra.organizationName ?? (extra.inviteToken ? undefined : "Roles Co"), role: extra.role, inviteToken: extra.inviteToken }, address, "http://localhost:3000");
  const refresh = async () => {
    const ctx = await resolveSession(s.token, address);
    if (!ctx) throw new Error("no session");
    return ctx;
  };
  return { ctx: await refresh(), refresh };
}
async function invite(by: AuthContext, email: string, role: Role) {
  const inv = await createInvite(by, { email, role });
  return signUp(email, { inviteToken: inv.link.split("/invite/")[1]! });
}

let teams = 0;
/** A workspace with every role: the owner (a sales manager), an admin, two sales people, a sales manager and leadership. */
async function team() {
  const t = ++teams;
  const owner = await signUp(`owner${t}@example.com`, { role: "manager", organizationName: `Team ${t}` });
  return {
    owner,
    admin: await invite(owner.ctx, `ada${t}@example.com`, "admin"),
    ravi: await invite(owner.ctx, `ravi${t}@example.com`, "rep"),
    rina: await invite(owner.ctx, `rina${t}@example.com`, "rep"),
    mo: await invite(owner.ctx, `mo${t}@example.com`, "manager"),
    lena: await invite(owner.ctx, `lena${t}@example.com`, "leadership"),
  };
}

beforeAll(async () => { db = await openTestDb(); });
afterAll(async () => { await closeTestDb(db); });

describe("each role's menu", () => {
  it("gives every role its own menu, built from the same permissions the API checks", () => {
    const menus = { rep: rolePages("rep"), manager: rolePages("manager"), leadership: rolePages("leadership"), admin: rolePages("admin") };
    expect(menus.admin).toEqual([...MENU_PAGES]);
    expect(menus.manager).toEqual(MENU_PAGES.filter((p) => p !== "/app/integrations"));
    // Leadership works like a sales manager (their home page differs: the pipeline overview).
    expect(menus.leadership).toEqual(menus.manager);
    expect(menus.rep).toEqual(MENU_PAGES.filter((p) => !["/app/approvals", "/app/forecast", "/app/reliability", "/app/activity", "/app/integrations"].includes(p)));
    expect(new Set(Object.values(menus).map((m) => m.join())).size).toBe(3);
  });

  it("says what a role change gains and loses", () => {
    expect(describeRoleChange("rep", "manager")).toMatchObject({ promoted: true, loses: [] });
    expect(describeRoleChange("rep", "manager").gains.join(" ")).toMatch(/approve CRM updates/);
    expect(describeRoleChange("rep", "leadership").loses).toEqual([]);
    expect(describeRoleChange("manager", "rep").promoted).toBe(false);
  });
});

describe("the confirmation chain", () => {
  it("names who confirms each change", () => {
    expect(confirmerRoles("rep", "manager")).toEqual(["manager", "leadership", "admin"]);
    expect(confirmerRoles("rep", "leadership")).toEqual(["leadership", "admin"]);
    expect(confirmerRoles("manager", "rep")).toEqual(["leadership", "admin"]);
    expect(confirmerRoles("manager", "leadership")).toEqual(["leadership", "admin"]);
    expect(confirmerRoles("leadership", "manager")).toEqual(["admin"]);
    expect(confirmerRoles("leadership", "rep")).toEqual(["admin"]);
    expect(confirmerRoles("rep", "admin")).toEqual([]);
    expect(confirmerRoles("admin", "manager")).toEqual([]);
    expect(confirmerLabel("rep", "manager")).toBe("a sales manager, leadership or a workspace admin");
    expect(confirmerLabel("leadership", "manager")).toBe("a workspace admin");
    expect(confirmerLabel("admin", "rep")).toBe("the workspace owner");
  });

  it("lets people ask only for changes below their own level", () => {
    const actor = (role: Role, more: Partial<{ isWorkspaceOwner: boolean; canManage: boolean; canInvite: boolean }> = {}) =>
      ({ userId: "me", role, isWorkspaceOwner: false, canManage: role === "admin", canInvite: role !== "rep", isDemo: false, ...more });
    const someone = (role: Role, isOwner = false) => ({ userId: "them", role, isOwner });
    expect(requestableRoles(actor("manager"), someone("rep"))).toEqual(["manager"]);
    expect(requestableRoles(actor("manager"), someone("manager"))).toEqual([]);
    expect(requestableRoles(actor("leadership"), someone("manager"))).toEqual(["rep", "leadership"]);
    expect(requestableRoles(actor("leadership"), someone("leadership"))).toEqual([]);
    expect(requestableRoles(actor("admin"), someone("leadership"))).toEqual(["rep", "manager"]);
    expect(requestableRoles(actor("admin"), someone("admin"))).toEqual([]);
    expect(requestableRoles(actor("rep"), someone("rep"))).toEqual([]);
    expect(requestableRoles(actor("manager", { isWorkspaceOwner: true }), someone("leadership"))).toEqual(["rep", "manager", "admin"]);
    expect(requestableRoles(actor("admin"), someone("rep", true))).toEqual([]);
    expect(requestableRoles({ ...actor("manager", { isWorkspaceOwner: true }), userId: "them" }, someone("manager", true))).toEqual(["rep", "leadership", "admin"]);
    expect(requestableRoles({ ...actor("admin"), isDemo: true }, someone("rep"))).toEqual([]);
  });

  it("a sales person's promotion waits until a sales manager, leadership or an admin confirms it", async () => {
    const { owner, ravi, rina, mo, lena, admin } = await team();
    const outbox = captureMailForTests();
    const asked = await requestRoleChange(mo.ctx, ravi.ctx.userId, { role: "manager", reason: "Top seller this quarter" });
    expect(asked).toMatchObject({ status: "pending", waitingFor: "a sales manager, leadership or a workspace admin", notified: 2, selfApproved: false });
    // Nothing has changed yet.
    expect((await ravi.refresh()).role).toBe("rep");
    // The people who may confirm are emailed (those with a confirmed address): not the one who asked, not the one affected.
    const emailed = outbox.filter((m) => m.subject.startsWith("Please confirm")).map((m) => m.to).sort();
    expect(emailed).toEqual([admin.ctx, lena.ctx].map((c) => c.userName + "@example.com").sort());
    expect(outbox.find((m) => m.subject.startsWith("Please confirm"))?.text).toMatch(/Top seller this quarter/);
    // Visible, with its status and who can confirm.
    const [view] = (await listRoleChanges(owner.ctx)).filter((r) => r.id === asked.requestId);
    expect(view).toMatchObject({ status: "pending", userName: ravi.ctx.userName, requestedBy: mo.ctx.userName, canDecide: true });
    expect(view!.confirmers.sort()).toEqual([admin.ctx.userName, lena.ctx.userName, owner.ctx.userName].sort());
    // A sales person sees only their own; and ravi sees the one about him.
    expect((await listRoleChanges(rina.ctx)).map((r) => r.id)).toEqual([]);
    expect((await listRoleChanges(ravi.ctx)).map((r) => r.id)).toEqual([asked.requestId]);

    await expect(decideRoleChange(mo.ctx, asked.requestId, { approve: true })).rejects.toThrow(/You asked for this change/);
    await expect(decideRoleChange(ravi.ctx, asked.requestId, { approve: true })).rejects.toThrow(/your own role/);
    await expect(decideRoleChange(rina.ctx, asked.requestId, { approve: true })).rejects.toThrow(/must be confirmed by/);
    await expect(requestRoleChange(owner.ctx, ravi.ctx.userId, { role: "leadership" })).rejects.toThrow(/already waiting/);

    await markTourSeen(ravi.ctx);
    const decided = await decideRoleChange(lena.ctx, asked.requestId, { approve: true, note: "Well deserved" });
    expect(decided.status).toBe("approved");
    const promoted = await ravi.refresh();
    expect(promoted.role).toBe("manager");
    expect(can(promoted, "proposal.approve")).toBe(true);
    // The sales manager's tour opens once; the sales person's has been seen.
    expect(promoted.tourSeen).toBe(false);
    expect(promoted.tourSeenRoles).toEqual(["rep"]);
    const mail = outbox.find((m) => m.to === ravi.ctx.userName + "@example.com" && m.subject.startsWith("Your role"));
    expect(mail?.subject).toBe(`Your role in ${owner.ctx.orgName} is now Sales manager`);
    expect(mail?.text).toMatch(new RegExp(`confirmed by ${lena.ctx.userName}`));
    expect(outbox.find((m) => m.to === mo.ctx.userName + "@example.com")?.subject).toBe(`Confirmed: ${ravi.ctx.userName} → Sales manager`);
    const [after] = (await listRoleChanges(owner.ctx)).filter((r) => r.id === asked.requestId);
    expect(after).toMatchObject({ status: "approved", decidedBy: lena.ctx.userName, note: "Well deserved", canDecide: false });
    await expect(decideRoleChange(admin.ctx, asked.requestId, { approve: false })).rejects.toThrow(/already approved/);
  });

  it("a sales manager's change needs leadership or an admin; another sales manager can't confirm it", async () => {
    const { owner, mo, lena, admin } = await team();
    const asked = await requestRoleChange(admin.ctx, mo.ctx.userId, { role: "leadership" });
    expect(asked.waitingFor).toBe("leadership or a workspace admin");
    // The owner is a sales manager here, so the owner can't confirm a change that makes someone leadership.
    await expect(decideRoleChange(owner.ctx, asked.requestId, { approve: true })).rejects.toThrow(/leadership or a workspace admin/);
    await decideRoleChange(lena.ctx, asked.requestId, { approve: false, note: "Not this year" });
    expect((await mo.refresh()).role).toBe("manager");
    const [view] = (await listRoleChanges(admin.ctx)).filter((r) => r.id === asked.requestId);
    expect(view).toMatchObject({ status: "rejected", decidedBy: lena.ctx.userName, note: "Not this year" });
  });

  it("only an admin confirms a change to leadership", async () => {
    const { owner, mo, lena, admin } = await team();
    const leader2 = await invite(owner.ctx, "lee-leader@example.com", "leadership");
    const asked = await requestRoleChange(owner.ctx, lena.ctx.userId, { role: "manager" });
    expect(asked.waitingFor).toBe("a workspace admin");
    await expect(decideRoleChange(leader2.ctx, asked.requestId, { approve: true })).rejects.toThrow(/a workspace admin/);
    await expect(decideRoleChange(mo.ctx, asked.requestId, { approve: true })).rejects.toThrow(/a workspace admin/);
    await decideRoleChange(admin.ctx, asked.requestId, { approve: true });
    expect((await lena.refresh()).role).toBe("manager");
  });

  it("making someone an admin or changing an admin is for the owner alone", async () => {
    const { owner, admin, ravi, mo } = await team();
    await expect(requestRoleChange(admin.ctx, ravi.ctx.userId, { role: "admin" })).rejects.toThrow(/Only the workspace owner/);
    const admin2 = await invite(owner.ctx, "ada-two@example.com", "admin");
    await expect(requestRoleChange(admin.ctx, admin2.ctx.userId, { role: "rep" })).rejects.toThrow(/Only the workspace owner/);
    await expect(requestRoleChange(mo.ctx, ravi.ctx.userId, { role: "leadership" })).rejects.toThrow(/can't be above yours/);
    await expect(requestRoleChange(admin.ctx, admin.ctx.userId, { role: "manager" })).rejects.toThrow(/Only the workspace owner can ask to change their own role/);
    // The owner asking for an admin: nobody else may confirm a change to admin, so it applies, recorded as self-approved.
    const made = await requestRoleChange(owner.ctx, ravi.ctx.userId, { role: "admin" });
    expect(made).toMatchObject({ status: "approved", selfApproved: true });
    expect((await ravi.refresh()).role).toBe("admin");
  });

  it("leadership can plan meetings and add calls too", async () => {
    const { owner, lena } = await team();
    await loadSamples(owner.ctx);
    expect(can(lena.ctx, "proposal.approve")).toBe(true);
    expect(can(lena.ctx, "transcript.process")).toBe(true);
    const deal = await dealByName(owner.ctx, SAMPLE_DEAL_NAMES.acme);
    const plan = await createPlan(lena.ctx, { dealId: deal.id, title: "Executive check-in", scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), durationMinutes: 30, attendees: [] } as never);
    expect(plan).toBeTruthy();
    const s = sample("acme-discovery");
    const debrief = await processTranscript(lena.ctx, { dealId: deal.id, format: "txt", text: s.transcript, title: s.title, mode: "demo" });
    expect(debrief.meetingId).toBeTruthy();
  });

  it("a promoted sales person still can't approve their own earlier update while someone else can", async () => {
    const { owner, ravi, lena } = await team();
    await loadSamples(owner.ctx);
    const deal = await dealByName(owner.ctx, SAMPLE_DEAL_NAMES.acme);
    const s = sample("acme-discovery");
    const submitted = await processTranscript(ravi.ctx, { dealId: deal.id, format: "txt", text: s.transcript, title: s.title, mode: "demo" });
    expect((await memberImpact(owner.ctx, ravi.ctx.userId)).pendingUpdates).toBe(1);
    const asked = await requestRoleChange(owner.ctx, ravi.ctx.userId, { role: "manager" });
    await decideRoleChange(lena.ctx, asked.requestId, { approve: true });
    await expect(requestConfirmation(await ravi.refresh(), submitted.proposalId!)).rejects.toThrow(/another manager or leader/);
  });

  it("a sales person moving to leadership hands over open deals once confirmed", async () => {
    const { owner, admin, ravi, rina, lena } = await team();
    await loadSamples(owner.ctx);
    await asSystem(async (q) => {
      const deals = await q.query<{ id: string }>("SELECT id FROM deals WHERE organization_id = $1 ORDER BY name", [owner.ctx.orgId]);
      await q.query("UPDATE deals SET owner_name = $2 WHERE id = ANY($1)", [deals.slice(0, 2).map((d) => d.id), rina.ctx.userName]);
      await q.query("UPDATE deals SET owner_name = $2, stage_key = 'closed_won' WHERE id = $1", [deals[2]!.id, rina.ctx.userName]);
    });
    const impact = await memberImpact(owner.ctx, rina.ctx.userId);
    expect(impact.openDeals).toBe(2);
    // Anyone else in the workspace can take them, leadership included.
    expect(impact.takeovers.map((t) => t.name)).toContain(lena.ctx.userName);
    await expect(requestRoleChange(owner.ctx, rina.ctx.userId, { role: "leadership", handOverTo: rina.ctx.userId })).rejects.toThrow(/someone else/);

    const asked = await requestRoleChange(owner.ctx, rina.ctx.userId, { role: "leadership", handOverTo: ravi.ctx.userId });
    expect(asked.waitingFor).toBe("leadership or a workspace admin");
    // Nothing moves before it's confirmed.
    const ownersBefore = await withTenant(owner.ctx.orgId, (q) => q.query("SELECT 1 FROM deals WHERE owner_name = $1", [ravi.ctx.userName]));
    expect(ownersBefore).toHaveLength(0);
    expect((await decideRoleChange(admin.ctx, asked.requestId, { approve: true })).handedOver).toBe(2);
    const owners = await withTenant(owner.ctx.orgId, (q) => q.query<{ owner_name: string; stage_key: string }>("SELECT owner_name, stage_key FROM deals WHERE owner_name = ANY($1)", [[ravi.ctx.userName, rina.ctx.userName]]));
    expect(owners.filter((d) => d.owner_name === ravi.ctx.userName)).toHaveLength(2);
    // A closed deal keeps the name of whoever won or lost it.
    expect(owners.filter((d) => d.owner_name === rina.ctx.userName).map((d) => d.stage_key)).toEqual(["closed_won"]);
    const leader = await rina.refresh();
    expect(leader.role).toBe("leadership");
    expect(can(leader, "pipeline.oversee")).toBe(true);
    expect(can(leader, "proposal.approve")).toBe(true);
  });

  it("a demoted approver's unused approval codes stop working once the demotion is confirmed", async () => {
    const { owner, mo, admin } = await team();
    await loadSamples(owner.ctx);
    const deal = await dealByName(owner.ctx, SAMPLE_DEAL_NAMES.acme);
    const s = sample("acme-discovery");
    const out = await processTranscript(owner.ctx, { dealId: deal.id, format: "txt", text: s.transcript, title: s.title, mode: "demo" });
    const { code } = await requestConfirmation(mo.ctx, out.proposalId!);
    const asked = await requestRoleChange(owner.ctx, mo.ctx.userId, { role: "rep" });
    await decideRoleChange(admin.ctx, asked.requestId, { approve: true });
    expect(await asSystem((q) => q.query("SELECT 1 FROM approval_tokens WHERE user_id = $1 AND used_at IS NULL", [mo.ctx.userId]))).toHaveLength(0);
    await expect(approveProposal(await mo.refresh(), out.proposalId!, { code: code!, confirm: true })).rejects.toThrow(/does not allow/);
  });

  it("a request can be withdrawn, expires after 7 days, and lapses if the person leaves", async () => {
    const { owner, admin, ravi, rina, mo } = await team();
    const first = await requestRoleChange(mo.ctx, ravi.ctx.userId, { role: "manager" });
    await expect(cancelRoleChange(admin.ctx, first.requestId)).rejects.toThrow(/Only the person who asked/);
    await cancelRoleChange(mo.ctx, first.requestId);
    const second = await requestRoleChange(mo.ctx, ravi.ctx.userId, { role: "manager" });
    await asSystem((q) => q.query("UPDATE role_change_requests SET expires_at = now() - interval '1 minute' WHERE id = $1", [second.requestId]));
    await expect(decideRoleChange(owner.ctx, second.requestId, { approve: true })).rejects.toThrow(/expired/);
    expect((await ravi.refresh()).role).toBe("rep");
    const third = await requestRoleChange(mo.ctx, rina.ctx.userId, { role: "manager" });
    await removeMember(owner.ctx, rina.ctx.userId);
    const statuses = Object.fromEntries((await listRoleChanges(owner.ctx)).map((r) => [r.id, r.status]));
    expect(statuses).toMatchObject({ [first.requestId]: "cancelled", [second.requestId]: "expired", [third.requestId]: "outdated" });
  });

  it("removing someone who left is immediate, can hand over their deals, and never removes the owner", async () => {
    const { owner, admin, ravi, rina } = await team();
    await loadSamples(owner.ctx);
    await asSystem((q) => q.query("UPDATE deals SET owner_name = $2 WHERE organization_id = $1", [owner.ctx.orgId, ravi.ctx.userName]));
    await expect(removeMember(admin.ctx, owner.ctx.userId)).rejects.toThrow(/owner/);
    await expect(removeMember(ravi.ctx, rina.ctx.userId)).rejects.toThrow(/does not allow/);
    const result = await removeMember(admin.ctx, ravi.ctx.userId, rina.ctx.userId);
    expect(result.handedOver).toBeGreaterThan(0);
    await expect(ravi.refresh()).rejects.toThrow(/no session/);
  });
});

describe("the last approver", () => {
  it("can't stop approving while others work in the workspace, so updates never wait with nobody to approve them", async () => {
    const boss = await signUp("boss@example.com", { role: "manager", organizationName: "Small Team" });
    const sam = await invite(boss.ctx, "sam@example.com", "rep");
    expect((await memberImpact(boss.ctx, boss.ctx.userId)).lastApprover).toBe(true);
    await expect(requestRoleChange(boss.ctx, boss.ctx.userId, { role: "rep" })).rejects.toThrow(/only person who can approve/);
    // In a team of two nobody else can confirm, so the owner's request applies, recorded as self-approved.
    expect(await requestRoleChange(boss.ctx, sam.ctx.userId, { role: "manager" })).toMatchObject({ status: "approved", selfApproved: true });
    expect((await requestRoleChange(boss.ctx, boss.ctx.userId, { role: "rep" })).status).toBe("approved");
    expect((await memberImpact(boss.ctx, sam.ctx.userId)).lastApprover).toBe(true);
    await expect(removeMember(boss.ctx, sam.ctx.userId)).rejects.toThrow(/only person who can approve/);
  });

  it("someone working alone may change their own role, recorded as self-approved", async () => {
    const solo = await signUp("founder@example.com", { role: "leadership", organizationName: "Solo" });
    expect(solo.ctx.role).toBe("leadership");
    expect((await requestRoleChange(solo.ctx, solo.ctx.userId, { role: "manager" })).selfApproved).toBe(true);
    expect((await solo.refresh()).role).toBe("manager");
  });
});

describe("guest workspaces", () => {
  const guest = async () => {
    const address = ip();
    const { token } = await startDemo(address);
    const refresh = async () => (await resolveSession(token, address))!;
    return { address, refresh, ctx: await refresh() };
  };

  it("tours are remembered per role, so each role's tour opens once", async () => {
    const g = await guest();
    expect(g.ctx.role).toBe("manager");
    await markTourSeen(g.ctx);
    await setDemoRole(g.ctx, "rep");
    const asRep = await g.refresh();
    expect(asRep.tourSeen).toBe(false);
    await markTourSeen(asRep);
    await setDemoRole(asRep, "manager");
    expect((await g.refresh()).tourSeen).toBe(true);
  });

  it("starting over gives this visitor fresh sample data and never touches another visitor's workspace", async () => {
    const a = await guest();
    const b = await guest();
    await withTenant(a.ctx.orgId, (q) => q.query("DELETE FROM deals"));
    const fresh = await resetDemoWorkspace(a.ctx, a.address);
    const newA = (await resolveSession(fresh.token, a.address))!;
    expect(newA.orgId).not.toBe(a.ctx.orgId);
    const count = (orgId: string) => withTenant(orgId, (q) => q.query<{ n: string }>("SELECT count(*) AS n FROM deals")).then((r) => Number(r[0]!.n));
    expect(await count(newA.orgId)).toBe(4);
    expect(await count(b.ctx.orgId)).toBe(4);
    expect(await asSystem((q) => q.query("SELECT 1 FROM organizations WHERE id = $1", [a.ctx.orgId]))).toHaveLength(0);
    await expect(requestRoleChange({ ...newA, role: "admin" }, newA.userId, { role: "rep" })).rejects.toThrow(/Guest workspaces/);
  });
});
