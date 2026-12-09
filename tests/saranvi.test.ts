/**
 * Runs the Saranvi Pharma sample deal (docs/samples/06 to 09) through the whole loop with the rules engine:
 * a new client → discovery → technical deep-dive → proposal review → final call, approving each CRM update in between.
 * The expected results here are the ones docs/samples/PIPELINE_CHECKLIST.md tells people to look for.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approveProposal, requestConfirmation } from "../src/lib/approvals/service";
import { addDocument } from "../src/lib/intelligence/prep";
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
  const s = await register({ displayName: "Ishaan Kapoor", email: "ishaan@example.com", password: "correct-horse-battery", organizationName: "Northwind Advisory", role: "manager" }, "saranvi-ip", "http://localhost:3000");
  ctx = (await resolveSession(s.token, "saranvi-ip"))!;
});
afterAll(async () => { await closeTestDb(db); });

const read = (file: string) => readFileSync(`docs/samples/${file}`, "utf8");
const dealOf = (dealId: string) => withTenant(ctx.orgId, (q) => findDeal(q, dealId));
const approve = async (proposalId: string) => {
  const c = await requestConfirmation(ctx, proposalId);
  return approveProposal(ctx, proposalId, { code: c.code!, confirm: true });
};
const DUMP = process.env.SARANVI_DUMP;
const dump: string[] = [];
async function report(label: string, meetingId: string) {
  const m = await getMeeting(ctx, meetingId);
  dump.push(`\n=== ${label}`, `facts:`, ...m.evidence.map((f) => `  [${f.status}] ${f.category} (${f.speakerSide}) ${f.speaker}: ${f.quote}`),
    `proposal:`, ...(m.proposal?.changes ?? []).map((c) => `  ${c.field} = ${c.proposedValue} [${c.status}${c.conflicting ? ", conflicting" : ""}] ${c.warnings?.join(" | ") ?? ""}`));
  if (DUMP) writeFileSync(DUMP, dump.join("\n"));
  return m;
}
const changesOf = (m: Awaited<ReturnType<typeof getMeeting>>) => Object.fromEntries((m.proposal?.changes ?? []).map((c) => [c.field, c]));

// Times in IST, as the guide in the checklist plans them.
const MEETING_1 = "2026-11-30T05:30:00.000Z"; // Mon 30 Nov 2026, 11:00 IST
const MEETING_2 = "2026-12-03T09:30:00.000Z"; // Thu 3 Dec 2026, 15:00 IST
const MEETING_3 = "2026-12-05T05:30:00.000Z"; // Sat 5 Dec 2026, 11:00 IST
const MEETING_4 = "2026-12-05T12:30:00.000Z"; // Sat 5 Dec 2026, 18:00 IST

describe("sample deal: Saranvi Pharma Distribution", () => {
  let dealId = "";
  let nextPlanId = "";

  it("meeting 1, discovery: pains, requirements, the CFO and a competitor; moves to Qualification", async () => {
    // The "About the client" text and the sources, exactly as the client info sheet gives them.
    const blocks = [...read("10-client-info-saranvi-pharma.md").matchAll(/```\n([\s\S]*?)\n```/g)].map((m) => m[1]!);
    expect(blocks).toHaveLength(7); // goals, investment, anything else, then four sources
    const plan = await createPlan(ctx, {
      newCompany: { accountName: "Saranvi Pharma Distribution Pvt Ltd", dealName: "Batch tracking and cold-chain monitoring", industry: "Pharmaceutical distribution" },
      title: "Discovery call", scheduledAt: MEETING_1, durationMinutes: 30,
      attendees: [
        { name: "Priya Raghavan", role: "Head of Supply Chain", side: "customer" },
        { name: "Nikhil Joshi", role: "Warehouse Operations Manager", side: "customer" },
        { name: "Farah Sheikh", role: "IT Manager", side: "customer" },
        { name: "Ishaan Kapoor", role: "Account Executive", side: "vendor" },
        { name: "Meera Nair", role: "Solutions Engineer", side: "vendor" },
      ],
      agenda: "How the warehouses run today\nWhat prompted the conversation\nTiming, budget and who decides",
      clientContext: { goals: blocks[0], investment: blocks[1], other: blocks[2] },
    });
    dealId = plan.dealId;
    // Each source fits the form's 4,000 characters, is not held back as instructions, and is cited in the brief.
    const { accountId } = await getPlan(ctx, plan.planId);
    const kinds = ["note", "document", "research"] as const;
    for (const [i, content] of blocks.slice(3, 6).entries()) {
      expect(content.length).toBeLessThanOrEqual(4000);
      expect((await addDocument(ctx, { accountId, kind: kinds[i]!, title: `Source ${i + 1}`, content }, "demo")).flagged).toBe(false);
    }
    expect(blocks[6]!.length).toBeLessThanOrEqual(4000);
    expect(blocks[0]!.length).toBeLessThanOrEqual(2000);
    expect(blocks[1]!.length).toBeLessThanOrEqual(1000);
    expect(blocks[2]!.length).toBeLessThanOrEqual(3000);
    const brief = await preparePlan(ctx, plan.planId, "demo");
    expect(brief.sources.filter((s) => s.kind === "note" || s.kind === "document" || s.kind === "research")).toHaveLength(3);
    expect(brief.brief.accountOverview.some((line) => line.sources.some((id) => brief.sources.find((s) => s.id === id)?.kind === "research"))).toBe(true);
    const r = await processTranscript(ctx, { dealId, format: "txt", text: read("06-first-meeting-saranvi-pharma.txt"), title: "Discovery call", mode: "demo", planId: plan.planId });
    const m = await report("meeting 1", r.meetingId);
    expect(m.heldAt).toBe(MEETING_1);
    const c = changesOf(m);
    expect(c.stage_key!.proposedValue).toBe("qualification");
    expect(c.decision_maker).toMatchObject({ proposedValue: "Anand Kulkarni", status: "verified" });
    expect(c.competitor!.proposedValue).toBe("Ledgerline WMS");
    expect(c.budget_amount).toBeUndefined();
    expect(c.pain_points!.proposedValue).toMatch(/write-offs/);
    expect(c.customer_requirements!.proposedValue).toMatch(/Business Central/);
    // The go-live date is delivery, not signature: it is the implementation timeline, never offered as the close date.
    expect(c.expected_close_date).toBeUndefined();
    expect(c.implementation_timeline!.proposedValue).toMatch(/31 March 2027/);
    expect(c.next_step!.proposedValue).toMatch(/3 December 2026 at 3 pm/);
    // Small talk and explanations of today's process are not read as requirements or objections.
    expect(m.evidence.filter((f) => f.category === "requirement")).toHaveLength(5);
    expect(m.evidence.filter((f) => f.category === "objection")).toHaveLength(1);
    expect((await approve(r.proposalId!)).status).toBe("applied");
    expect(await dealOf(dealId)).toMatchObject({ stage: "qualification", decisionMaker: "Anand Kulkarni", competitor: "Ledgerline WMS" });
    nextPlanId = r.nextPlanId!;
  });

  it("meeting 2, technical deep-dive: the CFO confirms ₹1.2 crore and asks for a proposal; moves to Proposal", async () => {
    const draft = await getPlan(ctx, nextPlanId);
    await updatePlan(ctx, nextPlanId, {
      title: "Technical deep-dive and business case", scheduledAt: MEETING_2, confirm: true,
      attendees: [...draft.attendees.map((a) => ({ name: a.name, role: a.role ?? undefined, side: a.side })), { name: "Anand Kulkarni", role: "CFO", side: "customer" }],
    });
    await preparePlan(ctx, nextPlanId, "demo");
    const r = await processTranscript(ctx, { dealId, format: "txt", text: read("07-second-meeting-saranvi-pharma.txt"), title: "Technical deep-dive and business case", mode: "demo", planId: nextPlanId });
    const m = await report("meeting 2", r.meetingId);
    const c = changesOf(m);
    expect(c.budget_amount).toMatchObject({ proposedValue: "INR 12000000", status: "verified" });
    expect(c.stage_key!.proposedValue).toBe("proposal");
    if (c.expected_close_date) expect(c.expected_close_date.proposedValue).toBe("2026-12-15");
    expect((await approve(r.proposalId!)).status).toBe("applied");
    expect(await dealOf(dealId)).toMatchObject({ stage: "proposal", budgetAmount: 12000000 });
    nextPlanId = r.nextPlanId!;
  });

  it("meeting 3, proposal review: discount, payment terms and the liability cap; moves to Negotiation", async () => {
    const draft = await getPlan(ctx, nextPlanId);
    await updatePlan(ctx, nextPlanId, {
      title: "Proposal review", scheduledAt: MEETING_3, confirm: true,
      attendees: [...draft.attendees.map((a) => ({ name: a.name, role: a.role ?? undefined, side: a.side })), { name: "Sunita Rao", role: "Head of Procurement", side: "customer" }],
    });
    const r = await processTranscript(ctx, { dealId, format: "txt", text: read("08-third-meeting-saranvi-pharma.txt"), title: "Proposal review", mode: "demo", planId: nextPlanId });
    const m = await report("meeting 3", r.meetingId);
    const c = changesOf(m);
    expect(c.stage_key!.proposedValue).toBe("negotiation");
    expect(c.budget_amount).toBeUndefined();
    expect(c.next_step!.proposedValue).toMatch(/6 pm today/);
    expect(m.evidence.some((f) => f.category === "signed_contract")).toBe(false);
    expect(m.evidence.some((f) => f.category === "buying_intent" && f.speaker === "Anand Kulkarni")).toBe(true);
    expect(m.evidence.filter((f) => f.category === "negotiation").length).toBeGreaterThanOrEqual(3);
    expect((await approve(r.proposalId!)).status).toBe("applied");
    expect((await dealOf(dealId))!.stage).toBe("negotiation");
    nextPlanId = r.nextPlanId!;
  });

  it("final call: the customer says the agreement is signed; Closed Won", async () => {
    const draft = await getPlan(ctx, nextPlanId);
    await updatePlan(ctx, nextPlanId, {
      title: "Final call", scheduledAt: MEETING_4, confirm: true,
      attendees: [...draft.attendees.map((a) => ({ name: a.name, role: a.role ?? undefined, side: a.side })), { name: "Rohan Desai", role: "Customer Success Lead", side: "vendor" }],
    });
    const r = await processTranscript(ctx, { dealId, format: "txt", text: read("09-final-call-saranvi-pharma.txt"), title: "Final call", mode: "demo", planId: nextPlanId });
    const m = await report("final call", r.meetingId);
    const c = changesOf(m);
    expect(c.stage_key!.proposedValue).toBe("closed_won");
    expect(c.expected_close_date).toBeUndefined();
    expect(c.next_step!.proposedValue).toMatch(/9 December 2026 at 11 am/);
    // "Customer Success Lead" is a job title on the selling side: Rohan was added to the plan as a vendor attendee.
    expect(m.evidence.filter((f) => f.speaker === "Rohan Desai").every((f) => f.speakerSide === "vendor")).toBe(true);
    expect((await approve(r.proposalId!)).status).toBe("applied");
    expect((await dealOf(dealId))!.stage).toBe("closed_won");
  });
});
