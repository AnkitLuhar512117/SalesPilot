import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approveProposal, editProposal, rejectProposal, requestConfirmation, setCrmAdapterForTests, checkProposal } from "../src/lib/approvals/service";
import { listAudit, verifyAuditChain } from "../src/lib/audit/service";
import { ROLE_PERMISSIONS, type AuthContext } from "../src/lib/auth/context";
import { deleteDemoWorkspace, resolveSession, setDemoRole, startDemo } from "../src/lib/auth/service";
import { CrmProviderError } from "../src/lib/crm/adapter";
import { listDeals } from "../src/lib/crm/repository";
import { SimulatedCrmAdapter } from "../src/lib/crm/simulated";
import { asSystem, withTenant, type Database } from "../src/lib/db/client";
import { dealHealth } from "../src/lib/intelligence/service";
import { reliabilityReport } from "../src/lib/intelligence/reliability";
import { generateBrief } from "../src/lib/intelligence/prep";
import { getMeeting, getProposal } from "../src/lib/services/meetings";
import { deleteMeeting, processTranscript } from "../src/lib/services/workflow";
import { invokeTool, TOOLS } from "../src/lib/tools/registry";
import { closeTestDb, dealByName, newVisitor, openTestDb, processSample } from "./helpers";

let db: Database;
beforeAll(async () => { db = await openTestDb(); });
afterAll(async () => { setCrmAdapterForTests(undefined); await closeTestDb(db); });

const approve = async (ctx: AuthContext, id: string) => {
  const { code } = await requestConfirmation(ctx, id);
  return approveProposal(ctx, id, { code: code!, confirm: true });
};

describe("transcript → proposal", () => {
  it("creates evidence-backed proposals without touching the CRM record", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery");
    expect(r.replay).toBe(false);
    expect(r.engine).toBe("demo");
    const meeting = await getMeeting(ctx, r.meetingId);
    const changes = Object.fromEntries(meeting.proposal!.changes.map((c) => [c.field, c]));
    expect(changes.budget_amount!.proposedValue).toBe("USD 50000");
    expect(changes.budget_amount!.evidence!.speaker).toBe("Daniel Reed");
    expect(changes.budget_amount!.evidence!.timestamp).toBe("00:03:18");
    // "we need implementation completed by March" is when the work is done, not when they sign.
    expect(changes.expected_close_date).toBeUndefined();
    expect(changes.implementation_timeline!.proposedValue).toMatch(/March/);
    expect(changes.decision_maker!.proposedValue).toContain("CTO");
    expect(changes.competitor!.proposedValue).toBe("Northwind Systems");
    expect(changes.stage_key!.proposedValue).toBe("qualification");
    for (const e of meeting.evidence.filter((e) => e.status === "verified")) {
      expect(meeting.segments.find((s) => s.seq === e.segmentSeq)!.text).toContain(e.quote);
    }
    expect((await dealByName(ctx, "Acme Cloud Transformation")).version).toBe(1);
    expect((await dealByName(ctx, "Acme Cloud Transformation")).budgetAmount).toBeNull();
  });

  it("does not create duplicates when the same transcript is replayed, even concurrently", async () => {
    const ctx = await newVisitor();
    const [a, b] = await Promise.all([processSample(ctx, "acme-discovery"), processSample(ctx, "acme-discovery")]);
    const c = await processSample(ctx, "acme-discovery");
    expect(new Set([a.proposalId, b.proposalId, c.proposalId]).size).toBe(1);
    expect(c.replay).toBe(true);
    const counts = await withTenant(ctx.orgId, (q) => q.query<{ p: string; t: string }>("SELECT (SELECT count(*) FROM crm_proposals) AS p, (SELECT count(*) FROM transcripts) AS t"));
    expect(Number(counts[0]!.p)).toBe(1);
    expect(Number(counts[0]!.t)).toBe(1);
  });
});

describe("approval lifecycle", () => {
  it("applies approved changes once, records history and an intact audit chain", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery");
    const outcome = await approve(ctx, r.proposalId!);
    expect(outcome.status).toBe("applied");
    expect(outcome.reference).toMatch(/^SIM-/);
    const deal = await dealByName(ctx, "Acme Cloud Transformation");
    expect(deal).toMatchObject({ budgetAmount: 50000, budgetCurrency: "USD", stage: "qualification", version: 2 });
    const proposal = await getProposal(ctx, r.proposalId!);
    expect(proposal.status).toBe("applied");
    expect(proposal.approvals[0]!.decidedByName).toBe("Guest");
    const actions = (await listAudit(ctx, { limit: 100 })).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["transcript.uploaded", "transcript.analyzed", "proposal.created", "proposal.approved", "crm.write_succeeded"]));
    expect(await verifyAuditChain(ctx)).toMatchObject({ valid: true });
    await expect(approve(ctx, r.proposalId!)).rejects.toThrow(/applied/);

    const adapter = new SimulatedCrmAdapter(ctx.orgId);
    const request = { dealId: deal.id, proposalId: r.proposalId!, idempotencyKey: `${r.proposalId}:r1`, changedBy: "x", changes: [{ field: "budget_amount" as const, expectedValue: null, newValue: "USD 50000" }] };
    await expect(adapter.applyChanges(request)).resolves.toMatchObject({ reference: outcome.reference });
    expect((await dealByName(ctx, "Acme Cloud Transformation")).version).toBe(2);
  });

  it("requires the right role, an explicit confirmation and the correct code", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery");
    await expect(requestConfirmation({ ...ctx, role: "rep" }, r.proposalId!)).rejects.toMatchObject({ code: "forbidden" });
    await expect(approveProposal(ctx, r.proposalId!, { code: "AAAAAA", confirm: true })).rejects.toThrow(/Request a confirmation code/);
    const { code } = await requestConfirmation(ctx, r.proposalId!);
    await expect(approveProposal(ctx, r.proposalId!, { code: code!, confirm: false })).rejects.toThrow(/confirmation is required/);
    for (let i = 0; i < 5; i++) await expect(approveProposal(ctx, r.proposalId!, { code: "WRONG1", confirm: true })).rejects.toThrow(/incorrect/);
    await expect(approveProposal(ctx, r.proposalId!, { code: code!, confirm: true })).rejects.toThrow(/Too many/);
    expect((await getProposal(ctx, r.proposalId!)).status).toBe("pending");
  });

  it("expires confirmation codes after 30 minutes", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery");
    const { code, expiresAt } = await requestConfirmation(ctx, r.proposalId!);
    const minutes = (new Date(expiresAt).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(29);
    expect(minutes).toBeLessThanOrEqual(30);
    await asSystem((q) => q.query("UPDATE approval_tokens SET expires_at = now() - interval '1 second' WHERE proposal_id = $1", [r.proposalId]));
    await expect(approveProposal(ctx, r.proposalId!, { code: code!, confirm: true })).rejects.toMatchObject({ code: "expired" });
  });

  it("invalidates the code and revalidates when a proposal is edited", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery");
    const { code } = await requestConfirmation(ctx, r.proposalId!);
    const proposal = await getProposal(ctx, r.proposalId!);
    const budget = proposal.changes.find((c) => c.field === "budget_amount")!;
    await expect(editProposal(ctx, proposal.id, 1, [{ id: budget.id, proposedValue: "lots" }])).rejects.toMatchObject({ code: "policy_violation" });
    const stage = proposal.changes.find((c) => c.field === "stage_key")!;
    const skipped = await editProposal(ctx, proposal.id, 1, [{ id: stage.id, proposedValue: "closed_won" }]);
    expect(skipped.violations.join(" ")).toMatch(/one stage at a time/);
    await expect(approveProposal(ctx, proposal.id, { code: code!, confirm: true })).rejects.toThrow(/changed after the code/);
    await expect(requestConfirmation(ctx, proposal.id)).rejects.toMatchObject({ code: "policy_violation" });
    await expect(editProposal(ctx, proposal.id, 1, [{ id: stage.id, included: false }])).rejects.toThrow(/Someone else/);
    await editProposal(ctx, proposal.id, skipped.revision, [{ id: stage.id, included: false }, { id: budget.id, proposedValue: "USD 52000" }]);
    expect((await approve(ctx, proposal.id)).status).toBe("applied");
    const deal = await dealByName(ctx, "Acme Cloud Transformation");
    expect(deal).toMatchObject({ budgetAmount: 52000, stage: "discovery" });
  });

  it("blocks conflicting evidence until a person resolves it", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "globex-conflict");
    const violations = await checkProposal(ctx, r.proposalId!);
    expect(violations.join(" ")).toMatch(/conflicting evidence/);
    await expect(requestConfirmation(ctx, r.proposalId!)).rejects.toMatchObject({ code: "policy_violation" });
    // Saving the suggested value unchanged is the reviewer choosing it, and resolves the conflict.
    const proposal = await getProposal(ctx, r.proposalId!);
    const conflicted = proposal.changes.find((c) => c.conflicting)!;
    const saved = await editProposal(ctx, proposal.id, proposal.revision, [{ id: conflicted.id, proposedValue: conflicted.proposedValue }]);
    expect(saved.revision).toBe(proposal.revision + 1);
    expect(saved.violations.join(" ")).not.toMatch(/conflicting evidence/);
    expect((await getProposal(ctx, proposal.id)).changes.find((c) => c.id === conflicted.id)!.humanEdited).toBe(true);
  });

  it("allows Closed Won only on a customer signed-contract statement", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "initech-signature");
    const proposal = await getProposal(ctx, r.proposalId!);
    const stage = proposal.changes.find((c) => c.field === "stage_key")!;
    expect(stage.proposedValue).toBe("closed_won");
    expect(stage.evidence!.speakerSide).toBe("customer");
    expect((await approve(ctx, proposal.id)).status).toBe("applied");
  });

  it("keeps adversarial content away from the CRM", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "umbrella-adversarial");
    const meeting = await getMeeting(ctx, r.meetingId);
    expect(meeting.transcript.flags.length).toBeGreaterThan(0);
    const fields = meeting.proposal?.changes.map((c) => c.field) ?? [];
    expect(fields).not.toContain("stage_key");
    expect(fields).not.toContain("budget_amount");
    expect(meeting.evidence.filter((e) => e.category === "signed_contract" && e.status === "verified")).toHaveLength(0);
  });

  it("rejects a proposal and leaves the record unchanged", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery");
    await rejectProposal(ctx, r.proposalId!, "Not yet");
    expect((await getProposal(ctx, r.proposalId!)).status).toBe("rejected");
    await expect(requestConfirmation(ctx, r.proposalId!)).rejects.toMatchObject({ code: "conflict" });
    expect((await dealByName(ctx, "Acme Cloud Transformation")).version).toBe(1);
  });

  it("detects a CRM record that changed underneath the proposal", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery");
    const { code } = await requestConfirmation(ctx, r.proposalId!);
    await withTenant(ctx.orgId, (q) => q.query("UPDATE deals SET budget_amount = 1000, budget_currency = 'USD', version = version + 1 WHERE id = $1", [r.deal.id]));
    // Revalidation happens first for stage criteria; the changed field is then reported as a conflict.
    const outcome = await approveProposal(ctx, r.proposalId!, { code: code!, confirm: true });
    expect(outcome.status).toBe("conflict");
    expect((await dealByName(ctx, "Acme Cloud Transformation")).budgetAmount).toBe(1000);
  });

  it("never reports success when the CRM does not confirm, and allows a retry", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery");
    setCrmAdapterForTests((org) => Object.assign(new SimulatedCrmAdapter(org), {
      applyChanges: async () => { throw new CrmProviderError("timeout", "provider timeout"); },
    }));
    expect((await approve(ctx, r.proposalId!)).status).toBe("failed");
    setCrmAdapterForTests((org) => Object.assign(new SimulatedCrmAdapter(org), { applyChanges: async () => ({ reference: "FAKE" }) }));
    const unconfirmed = await approve(ctx, r.proposalId!);
    expect(unconfirmed.status).toBe("failed");
    setCrmAdapterForTests(undefined);
    expect((await approve(ctx, r.proposalId!)).status).toBe("applied");
    expect((await getProposal(ctx, r.proposalId!)).sync[0]).toMatchObject({ status: "succeeded", attempts: 3 });
  });
});

describe("tenant isolation", () => {
  it("hides other tenants' data at the service and database level", async () => {
    const a = await newVisitor();
    const b = await newVisitor();
    const r = await processSample(a, "acme-discovery");
    await expect(getMeeting(b, r.meetingId)).rejects.toMatchObject({ code: "not_found" });
    await expect(getProposal(b, r.proposalId!)).rejects.toMatchObject({ code: "not_found" });
    await expect(requestConfirmation(b, r.proposalId!)).rejects.toMatchObject({ code: "not_found" });
    expect((await withTenant(b.orgId, (q) => listDeals(q))).map((d) => d.id)).not.toContain(r.deal.id);
    // Row-level security holds even for a query with no organization filter.
    const rows = await withTenant(b.orgId, (q) => q.query<{ organization_id: string }>("SELECT organization_id FROM transcript_segments"));
    expect(rows).toHaveLength(0);
    await expect(withTenant(b.orgId, (q) => q.query("INSERT INTO accounts (organization_id, name) VALUES ($1,'x')", [a.orgId]))).rejects.toThrow(/row-level security/);
    // Composite foreign keys stop a tenant from referencing another tenant's records.
    await expect(withTenant(b.orgId, (q) => q.query("INSERT INTO deals (organization_id, account_id, name, stage_key) VALUES ($1,$2,'x','discovery')", [b.orgId, r.deal.accountId]))).rejects.toThrow(/foreign key/);
  });

  it("makes audit events and approvals append-only", async () => {
    const ctx = await newVisitor();
    await expect(withTenant(ctx.orgId, (q) => q.query("UPDATE audit_events SET actor_name = 'x'"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(ctx.orgId, (q) => q.query("DELETE FROM audit_events"))).rejects.toThrow(/permission denied/);
    await expect(asSystem((q) => q.query("DELETE FROM audit_events WHERE organization_id = $1", [ctx.orgId]))).rejects.toThrow(/append-only/);
  });

  it("deletes a demo workspace completely and ends the session", async () => {
    const { token } = await startDemo("delete-ip");
    const ctx = (await resolveSession(token, "delete-ip"))!;
    await processSample(ctx, "acme-discovery");
    await deleteDemoWorkspace(ctx);
    expect(await resolveSession(token, "delete-ip")).toBeNull();
    const [left] = await asSystem((q) => q.query<{ n: string }>("SELECT count(*) AS n FROM transcript_segments WHERE organization_id = $1", [ctx.orgId]));
    expect(Number(left!.n)).toBe(0);
  });

  it("removes every copy of transcript text when a meeting is deleted", async () => {
    const ctx = await newVisitor();
    const activities = () => withTenant(ctx.orgId, (q) => q.query<{ kind: string; summary: string }>("SELECT kind, summary FROM activities ORDER BY kind, summary"));
    const before = await activities();
    const r = await processSample(ctx, "acme-discovery");
    expect((await activities()).length).toBeGreaterThan(before.length + 1);
    await deleteMeeting(ctx, r.meetingId);
    expect(await activities()).toEqual(before);
    const left = await withTenant(ctx.orgId, (q) => q.query<{ n: string }>("SELECT (SELECT count(*) FROM transcript_segments) + (SELECT count(*) FROM evidence_quotes) + (SELECT count(*) FROM crm_proposals) AS n"));
    expect(Number(left[0]!.n)).toBe(0);
  });

  it("keeps role permissions in step with the database and enforces role switches", async () => {
    const rows = await asSystem((q) => q.query<{ role_key: string; permission_key: string }>("SELECT * FROM role_permissions"));
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      expect(rows.filter((r) => r.role_key === role).map((r) => r.permission_key).sort()).toEqual([...perms].sort());
    }
    const { token } = await startDemo("role-ip");
    const ctx = (await resolveSession(token, "role-ip"))!;
    await setDemoRole(ctx, "rep");
    expect((await resolveSession(token, "role-ip"))!.role).toBe("rep");
  });
});

describe("intelligence and tools", () => {
  it("recalculates risks after an approved write-back", async () => {
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery");
    const before = (await dealHealth(ctx, r.deal.id))[0]!;
    expect(before.risks.map((x) => x.ruleId)).toContain("R05");
    await approve(ctx, r.proposalId!);
    const after = (await dealHealth(ctx, r.deal.id))[0]!;
    expect(after.risks.map((x) => x.ruleId)).not.toContain("R05");
    expect(after.score).toBeLessThan(before.score);
    const report = await reliabilityReport(ctx);
    expect(report.metrics.find((m) => m.key === "sync")!.value).toBe(100);
    expect(report.metrics.find((m) => m.key === "coverage")!.value).toBeGreaterThan(0);
  });

  it("produces a cited, read-only prep brief", async () => {
    const ctx = await newVisitor();
    const deal = await dealByName(ctx, "Globex Analytics Rollout");
    const out = await generateBrief(ctx, deal.id, "demo");
    const ids = new Set(out.sources.map((s) => s.id));
    for (const item of out.brief.dealContext) {
      expect(item.sources.length).toBeGreaterThan(0);
      for (const id of item.sources) expect(ids.has(id)).toBe(true);
    }
    expect((await dealByName(ctx, "Globex Analytics Rollout")).version).toBe(deal.version);
  });

  it("exposes only read tools", async () => {
    const ctx = await newVisitor();
    expect(TOOLS.every((t) => /^(search|list|read)_/.test(t.name))).toBe(true);
    await expect(invokeTool(ctx, "approve_proposal", {})).rejects.toMatchObject({ code: "not_found" });
    await expect(invokeTool(ctx, "search_deals", { search: "Acme" })).resolves.toHaveLength(1);
    await expect(invokeTool(ctx, "search_deals", { sql: "drop table deals" })).rejects.toMatchObject({ code: "bad_request" });
  });
});

describe("decision-maker in the rules engine", () => {
  it("a customer who says they sign off becomes the proposed decision-maker, and is no longer an open question", async () => {
    const ctx = await newVisitor();
    const deal = await dealByName(ctx, "Umbrella Reporting Upgrade");
    const text = [
      "Lena Brooks (Customer): Thanks for making time. I'm the VP of Operations and I'll be the one signing off on this.",
      "Cli Tester (Sales Rep): Great. What budget do you have in mind?",
      "Lena Brooks (Customer): We have set aside around $40,000 for the reporting upgrade, and we want it live by June.",
      "Cli Tester (Sales Rep): Let's book a demo with your analysts next week as the next step.",
    ].join("\n");
    const r = await processTranscript(ctx, { dealId: deal.id, format: "txt", text, title: "Umbrella call", mode: "demo" });
    const m = await getMeeting(ctx, r.meetingId);
    const dm = m.proposal?.changes.find((c) => c.field === "decision_maker");
    expect(dm?.proposedValue).toBe("Lena Brooks");
    expect(dm?.evidence?.quote).toContain("signing off");
    expect(m.summary.openQuestions.join(" ")).not.toMatch(/decision maker was not identified/i);
    expect(m.email.body).not.toContain("Who else will be involved in the final decision?");
  });
});
