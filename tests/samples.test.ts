/**
 * Runs the Stridewell Athletics sample deal (docs/samples/04 and 05) through the whole loop with the rules engine:
 * plan a new client → brief → transcript → approve → drafted next meeting → second brief → second transcript → approve.
 * The expected results here are the ones docs/samples/PIPELINE_CHECKLIST.md tells people to look for.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approveProposal, editProposal, requestConfirmation } from "../src/lib/approvals/service";
import type { AuthContext } from "../src/lib/auth/context";
import { register, resolveSession } from "../src/lib/auth/service";
import { findDeal } from "../src/lib/crm/repository";
import { withTenant, type Database } from "../src/lib/db/client";
import { getMeeting } from "../src/lib/services/meetings";
import { createPlan, getPlan, preparePlan, updatePlan } from "../src/lib/services/plans";
import { processTranscript } from "../src/lib/services/workflow";
import { closeTestDb, openTestDb } from "./helpers";

let db: Database;
let ctx: AuthContext;
beforeAll(async () => {
  db = await openTestDb();
  const s = await register({ displayName: "Ishaan Kapoor", email: "ishaan@example.com", password: "correct-horse-battery", organizationName: "Northwind Advisory", role: "manager" }, "samples-ip", "http://localhost:3000");
  ctx = (await resolveSession(s.token, "samples-ip"))!;
});
afterAll(async () => { await closeTestDb(db); });

const read = (file: string) => readFileSync(`docs/samples/${file}`, "utf8");
const dealOf = (dealId: string) => withTenant(ctx.orgId, (q) => findDeal(q, dealId));
const approve = async (proposalId: string) => {
  const c = await requestConfirmation(ctx, proposalId);
  return approveProposal(ctx, proposalId, { code: c.code!, confirm: true });
};
// 11:00 IST on a day already past, so the meeting keeps its planned time.
const FIRST_MEETING = "2026-12-05T05:30:00.000Z";

describe("sample deal: Stridewell Athletics", () => {
  let dealId = "";
  let nextPlanId = "";

  it("meeting 1: a new client's brief, debrief and approval", async () => {
    const plan = await createPlan(ctx, {
      newCompany: { accountName: "Stridewell Athletics India Pvt Ltd", dealName: "Launch allocation and replenishment", industry: "Sportswear retail" },
      title: "Discovery call", scheduledAt: FIRST_MEETING, durationMinutes: 45,
      attendees: [
        { name: "Tara Fernandes", role: "Director of Retail Operations", side: "customer" },
        { name: "Arjun Bhatt", role: "Merchandise Planning Manager", side: "customer" },
        { name: "Divya Menon", role: "Solutions Consultant", side: "vendor" },
      ],
      agenda: "How launches are allocated today\nWhat good looks like by the festive season\nBudget, timing and who decides",
    });
    dealId = plan.dealId;

    const brief = await preparePlan(ctx, plan.planId, "demo");
    expect(brief.brief.agenda[0]!.text).toBe("Introductions and what prompted this conversation");
    expect(brief.brief.agenda.map((a) => a.text).join(" ")).not.toMatch(/recap/i);
    expect(brief.brief.suggestedQuestions.map((q) => q.text)).toContain("What prompted you to look at this now, and what happens if nothing changes?");

    // No heldAt and no speaker sides sent: the plan supplies both, as the browser does.
    const r = await processTranscript(ctx, { dealId, format: "txt", text: read("04-first-meeting-stridewell.txt"), title: "Discovery call", mode: "demo", planId: plan.planId });
    const meeting = await getMeeting(ctx, r.meetingId);
    expect(meeting.heldAt).toBe(FIRST_MEETING);
    const changes = Object.fromEntries(meeting.proposal!.changes.map((c) => [c.field, c]));
    expect(changes.budget_amount!.proposedValue).toBe("INR 9000000");
    expect(changes.decision_maker).toMatchObject({ proposedValue: "Rhea Malhotra", status: "verified" });
    expect(changes.competitor!.proposedValue).toBe("Lumen Retail Analytics");
    // "live before the festive season, by 1 September 2027" is a go-live date, not a signature: no close date.
    expect(changes.expected_close_date).toBeUndefined();
    expect(changes.implementation_timeline!.proposedValue).toMatch(/1 September 2027/);
    expect(changes.pain_points!.proposedValue).toMatch(/sold out/);
    expect(changes.pain_points!.proposedValue).toMatch(/by hand/);
    expect(changes.stage_key!.proposedValue).toBe("qualification");
    expect(meeting.email.recipients.to.map((p) => p.name)).toEqual(["Tara Fernandes", "Arjun Bhatt"]);

    expect((await approve(r.proposalId!)).status).toBe("applied");
    expect(await dealOf(dealId)).toMatchObject({ stage: "qualification", budgetAmount: 9000000, decisionMaker: "Rhea Malhotra" });

    const next = await getPlan(ctx, r.nextPlanId!);
    expect(next.scheduledAt).toBe("2026-12-22T05:30:00.000Z");
    nextPlanId = next.id;
  });

  it("meeting 2: the CFO-level follow-up moves the deal to Proposal", async () => {
    const draft = await getPlan(ctx, nextPlanId);
    await updatePlan(ctx, nextPlanId, {
      title: "Data review", confirm: true,
      attendees: [...draft.attendees.map((a) => ({ name: a.name, role: a.role ?? undefined, side: a.side })), { name: "Rhea Malhotra", role: "VP Finance", side: "customer" }],
    });
    const brief = await preparePlan(ctx, nextPlanId, "demo");
    const agenda = brief.brief.agenda.map((a) => a.text);
    expect(agenda.filter((t) => /^recap/i.test(t))).toHaveLength(1);
    expect(agenda.filter((t) => /^agree/i.test(t))).toHaveLength(1);
    expect(brief.brief.suggestedQuestions.map((q) => q.text)).toContain("What does Rhea Malhotra need to see to approve this?");

    const r = await processTranscript(ctx, { dealId, format: "txt", text: read("05-second-meeting-stridewell.txt"), title: "Data review", mode: "demo", planId: nextPlanId });
    const meeting = await getMeeting(ctx, r.meetingId);
    const sides = Object.fromEntries((meeting.segments ?? []).map((s) => [s.speaker, s.side]));
    // Rhea from the plan; Karan from the company name in his label.
    expect(sides).toMatchObject({ "Rhea Malhotra": "customer", "Karan Shah": "customer", "Ishaan Kapoor": "vendor" });
    const changes = Object.fromEntries(meeting.proposal!.changes.map((c) => [c.field, c]));
    expect(changes.budget_amount).toMatchObject({ proposedValue: "INR 9500000", status: "verified" });
    // Rhea: "sign by 31 January 2027". Arjun, later: "procurement may push the signature to February". A person decides.
    expect(changes.expected_close_date).toMatchObject({ proposedValue: "2027-02-28", conflicting: true, status: "needs_review" });
    expect(changes.implementation_timeline).toBeUndefined();
    expect(changes.stage_key!.proposedValue).toBe("proposal");
    expect(meeting.email.recipients.to.map((p) => p.name)).toEqual(["Tara Fernandes", "Arjun Bhatt", "Rhea Malhotra", "Karan Shah"]);

    await expect(approve(r.proposalId!)).rejects.toThrow();
    await editProposal(ctx, r.proposalId!, meeting.proposal!.revision, [{ id: changes.expected_close_date!.id, proposedValue: "2027-01-31" }]);
    expect((await approve(r.proposalId!)).status).toBe("applied");
    expect(await dealOf(dealId)).toMatchObject({ stage: "proposal", budgetAmount: 9500000, expectedCloseDate: "2027-01-31", competitor: "Lumen Retail Analytics" });

    // Analysed before its planned day, the meeting is held "now", but the next one keeps the usual 11:00 IST.
    const next = await getPlan(ctx, r.nextPlanId!);
    expect(next.scheduledAt).toBe("2027-01-12T05:30:00.000Z");
    expect(next.attendees.map((a) => a.name)).toContain("Karan Shah");
  });
});

describe("sample deal: Kestrel Foods", () => {
  it("names the CFO in meeting 1 and needs a person to settle the close date in meeting 2", async () => {
    const plan = await createPlan(ctx, {
      newCompany: { accountName: "Kestrel Foods", dealName: "Demand forecasting", industry: "Food manufacturing" },
      title: "Discovery call", scheduledAt: "2026-12-05T04:00:00.000Z", durationMinutes: 45,
      attendees: [
        { name: "Vikram Shah", role: "Head of Operations", side: "customer" },
        { name: "Meera Nair", role: "Finance Controller", side: "customer" },
        { name: "Rohit Menon", role: "Solutions Consultant", side: "vendor" },
      ],
    });
    const r1 = await processTranscript(ctx, { dealId: plan.dealId, format: "txt", text: read("01-first-meeting-kestrel-foods.txt"), title: "Discovery call", mode: "demo", planId: plan.planId });
    const m1 = await getMeeting(ctx, r1.meetingId);
    const c1 = Object.fromEntries(m1.proposal!.changes.map((c) => [c.field, c]));
    // "Our CFO, Suresh Iyer, gives the final sign-off": the name, not just the role.
    expect(c1.decision_maker).toMatchObject({ proposedValue: "Suresh Iyer", status: "verified" });
    expect(c1.stage_key!.proposedValue).toBe("qualification");
    expect((await approve(r1.proposalId!)).status).toBe("applied");

    const draft = await getPlan(ctx, r1.nextPlanId!);
    await updatePlan(ctx, draft.id, {
      confirm: true,
      attendees: [...draft.attendees.map((a) => ({ name: a.name, role: a.role ?? undefined, side: a.side })), { name: "Suresh Iyer", role: "CFO", side: "customer" }],
    });
    const r2 = await processTranscript(ctx, { dealId: plan.dealId, format: "txt", text: read("02-second-meeting-kestrel-foods.txt"), title: "Follow-up", mode: "demo", planId: draft.id });
    const m2 = await getMeeting(ctx, r2.meetingId);
    const c2 = Object.fromEntries(m2.proposal!.changes.map((c) => [c.field, c]));
    expect(c2.decision_maker).toBeUndefined(); // already Suresh Iyer
    expect(c2.budget_amount!.proposedValue).toBe("INR 4500000");
    expect(c2.expected_close_date).toMatchObject({ proposedValue: "2027-01-20", conflicting: true });
    expect(c2.stage_key!.proposedValue).toBe("proposal");

    await expect(approve(r2.proposalId!)).rejects.toThrow();
    await editProposal(ctx, r2.proposalId!, m2.proposal!.revision, [{ id: c2.expected_close_date!.id, proposedValue: "2027-01-20" }]);
    expect((await approve(r2.proposalId!)).status).toBe("applied");
    expect(await dealOf(plan.dealId)).toMatchObject({ stage: "proposal", budgetAmount: 4500000, expectedCloseDate: "2027-01-20", decisionMaker: "Suresh Iyer" });
  });
});
