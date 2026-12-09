/**
 * HumanApprovalService. Only an authenticated person with the approval permission can execute a proposal.
 * No AI component or tool interface imports this module.
 */
import { actor, recordAudit } from "../audit/service";
import { requirePermission, type AuthContext } from "../auth/context";
import { approvalMethod, consumeCode } from "../auth/mfa";
import { confirmationCode, hmac, safeEqual } from "../crypto";
import { asSystem, withTenant, type Queryable } from "../db/client";
import { CrmConflictError, CrmProviderError, type CrmAdapter, type CrmChange } from "../crm/adapter";
import { findDeal } from "../crm/repository";
import { SimulatedCrmAdapter } from "../crm/simulated";
import type { Segment } from "../domain/types";
import { AppError } from "../errors";
import { verifyFact } from "../guardrails/evidence";
import { sanitizeText } from "../guardrails/input-sanitizer";
import { scanSegments } from "../guardrails/injection-detector";
import { refreshDealIntelligence } from "../intelligence/service";
import { refreshDraftAfterApproval } from "../services/next-meeting";
import { logger } from "../observability/logger";
import { evaluateProposal, isWritableField, validateFieldValue, WRITABLE_FIELDS, type WritableField } from "../policy/engine";
import { currentValue, proposalContentHash } from "../proposals/generate";
import { loadProposal, toEvidence, type Proposal } from "../services/meetings";

export const CONFIRMATION_TTL_MS = 30 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const STUCK_MS = 2 * 60 * 1000;

let adapterOverride: ((orgId: string) => CrmAdapter) | undefined;
export function setCrmAdapterForTests(factory: ((orgId: string) => CrmAdapter) | undefined) {
  adapterOverride = factory;
}
const adapterFor = (orgId: string): CrmAdapter => adapterOverride?.(orgId) ?? new SimulatedCrmAdapter(orgId);

const hashOf = (p: Proposal) =>
  proposalContentHash(p.changes.map((c) => ({ field: c.field, currentValue: c.currentValue, proposedValue: c.proposedValue, included: c.included, evidenceRef: c.evidence?.ref ?? null })));

async function requireProposal(q: Queryable, id: string, lock = false): Promise<Proposal> {
  const proposal = await loadProposal(q, id, lock);
  if (!proposal) throw new AppError("not_found", "Proposal not found.");
  return proposal;
}

function assertActionable(p: Proposal): void {
  const stuck = p.status === "applying" && Date.now() - new Date(p.updatedAt).getTime() > STUCK_MS;
  if (p.status !== "pending" && p.status !== "failed" && !stuck) throw new AppError("conflict", `This proposal is ${p.status} and cannot be changed.`);
  if (p.expired) throw new AppError("expired", "This proposal has expired. Process the meeting again to create a new one.");
}

/** Re-runs evidence verification against the stored transcript and then the policy engine. */
async function validateNow(q: Queryable, p: Proposal): Promise<string[]> {
  const rows = await q.query<Record<string, any>>("SELECT * FROM transcript_segments WHERE transcript_id = $1 ORDER BY seq", [p.transcriptId]);
  const stored: Segment[] = rows.map((r) => ({ seq: Number(r.seq), speaker: r.speaker_name, side: r.speaker_side, timestamp: r.timestamp_label, text: r.content }));
  // A segment the classifier flagged at upload stays excluded, even though the rules alone would not flag it.
  const classifierFlagged = new Set(rows.filter((r) => r.injection_flagged).map((r) => Number(r.seq)));
  const segments = scanSegments(stored).segments.map((s) => ({ ...s, injectionFlagged: s.injectionFlagged || classifierFlagged.has(s.seq) }));
  const facts = (await q.query<Record<string, any>>("SELECT * FROM evidence_quotes WHERE transcript_id = $1", [p.transcriptId])).map((r) => {
    const e = toEvidence(r);
    if (e.status === "rejected") return e;
    const fresh = verifyFact(
      { category: e.category, statement: e.statement, value: e.value, quote: e.quote, segment_id: e.citedSegment, certainty: e.certainty },
      segments, 0,
    );
    return { ...fresh, ref: e.ref, id: e.id };
  });
  const artifact = await q.query(
    "SELECT 1 FROM evidence_sources WHERE transcript_id = $1 AND kind = 'signed_contract_artifact' AND verified_by IS NOT NULL",
    [p.transcriptId],
  );
  const deal = await findDeal(q, p.dealId);
  if (!deal) return ["The deal no longer exists."];
  const violations = evaluateProposal(
    p.changes.map((c) => ({
      field: c.field, proposedValue: c.proposedValue, status: c.status, humanEdited: c.humanEdited, included: c.included, conflicting: c.conflicting,
      evidence: c.evidence ? (facts.find((f) => f.ref === c.evidence!.ref) ?? null) : null,
    })),
    { deal, facts, verifiedContractArtifact: artifact.length > 0 },
  );
  if (hashOf(p) !== p.contentHash) violations.push("The proposal content does not match its recorded hash.");
  return violations;
}

export async function checkProposal(ctx: AuthContext, proposalId: string): Promise<string[]> {
  requirePermission(ctx, "crm.read");
  return withTenant(ctx.orgId, async (q) => validateNow(q, await requireProposal(q, proposalId)));
}

export interface ChangeEdit { id: string; proposedValue?: string; included?: boolean }

export async function editProposal(ctx: AuthContext, proposalId: string, revision: number, edits: ChangeEdit[]): Promise<{ revision: number; violations: string[] }> {
  requirePermission(ctx, "proposal.edit");
  return withTenant(ctx.orgId, async (q) => {
    const proposal = await requireProposal(q, proposalId, true);
    assertActionable(proposal);
    if (proposal.revision !== revision) throw new AppError("conflict", "Someone else changed this proposal. Reload and try again.");
    const touched: string[] = [];
    for (const edit of edits) {
      const change = proposal.changes.find((c) => c.id === edit.id);
      if (!change || !isWritableField(change.field)) throw new AppError("not_found", "Proposed change not found.");
      const included = edit.included ?? change.included;
      let value = change.proposedValue;
      let { humanEdited, status } = change;
      let warnings = change.warnings;
      if (edit.proposedValue !== undefined) {
        const next = sanitizeText(edit.proposedValue).text.trim();
        // With conflicting evidence, saving the suggested value unchanged is still a person's choice between the candidates.
        const resolvesConflict = change.conflicting && !change.humanEdited;
        if (next !== change.proposedValue || resolvesConflict) {
          const problems = validateFieldValue(change.field, next);
          if (problems.length) throw new AppError("policy_violation", problems.join(" "));
          value = next;
          humanEdited = true;
          status = "needs_review";
          warnings = [...change.warnings.filter((w) => !w.startsWith("Edited by")), `Edited by ${ctx.userName}. The new value is a human decision and is not verified against the transcript.`];
        }
      }
      if (value === change.proposedValue && included === change.included && humanEdited === change.humanEdited) continue;
      await q.query(
        "UPDATE proposal_changes SET proposed_value = $2, included = $3, human_edited = $4, status = $5, warnings = $6::jsonb WHERE id = $1",
        [change.id, value, included, humanEdited, status, JSON.stringify(warnings)],
      );
      touched.push(change.field);
    }
    if (!touched.length) return { revision, violations: await validateNow(q, proposal) };

    const updated = await requireProposal(q, proposalId);
    await q.query("UPDATE crm_proposals SET revision = revision + 1, content_hash = $2, status = 'pending', updated_at = now() WHERE id = $1", [proposalId, hashOf(updated)]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "proposal.edited", entityType: "proposal", entityId: proposalId, metadata: { fields: touched, revision: revision + 1 } });
    return { revision: revision + 1, violations: await validateNow(q, await requireProposal(q, proposalId)) };
  });
}

/**
 * Two-person rule: whoever submitted the transcript cannot approve its proposal while someone else in the workspace can.
 * A person working alone (no other approver) may approve their own, and the audit trail records that it was self-approved.
 */
export async function assertNotOwnProposal(ctx: AuthContext, proposalId: string): Promise<{ selfApproved: boolean }> {
  const [row] = await withTenant(ctx.orgId, (q) => q.query<{ created_by: string }>("SELECT created_by FROM crm_proposals WHERE id = $1", [proposalId]));
  if (!row) throw new AppError("not_found", "Proposal not found.");
  if (row.created_by !== ctx.userId) return { selfApproved: false };
  const [others] = await asSystem((q) => q.query<{ n: string }>(
    "SELECT count(*) AS n FROM organization_members WHERE organization_id = $1 AND user_id <> $2 AND role_key IN ('manager','leadership','admin')", [ctx.orgId, ctx.userId]));
  if (Number(others!.n) > 0) throw new AppError("forbidden", "You submitted this meeting, so another manager or leader must approve its CRM update.");
  return { selfApproved: true };
}

export interface Confirmation {
  /** Shown on screen only when the approver has no authenticator; null when the code comes from their phone. */
  code: string | null;
  method: "screen" | "authenticator";
  expiresAt: string;
  revision: number;
}

export async function requestConfirmation(ctx: AuthContext, proposalId: string): Promise<Confirmation> {
  requirePermission(ctx, "proposal.approve");
  await assertNotOwnProposal(ctx, proposalId);
  const method = await approvalMethod(ctx);
  return withTenant(ctx.orgId, async (q) => {
    const proposal = await requireProposal(q, proposalId, true);
    assertActionable(proposal);
    const violations = await validateNow(q, proposal);
    if (violations.length) throw new AppError("policy_violation", "The proposal cannot be approved yet.", violations);
    const code = confirmationCode();
    const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS).toISOString();
    await q.query("UPDATE approval_tokens SET used_at = now() WHERE proposal_id = $1 AND user_id = $2 AND used_at IS NULL", [proposalId, ctx.userId]);
    await q.query(
      "INSERT INTO approval_tokens (organization_id, proposal_id, user_id, code_hash, revision, content_hash, expires_at, method) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [ctx.orgId, proposalId, ctx.userId, hmac(`${proposalId}:${code}`), proposal.revision, proposal.contentHash, expiresAt, method],
    );
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "approval.confirmation_requested", entityType: "proposal", entityId: proposalId, metadata: { revision: proposal.revision, method } });
    return { code: method === "screen" ? code : null, method, expiresAt, revision: proposal.revision };
  });
}

export interface ApprovalOutcome { status: "applied" | "failed" | "conflict"; reference: string | null; message: string; nextPlanId?: string | null }

export async function approveProposal(
  ctx: AuthContext,
  proposalId: string,
  input: { code: string; confirm: boolean; note?: string },
): Promise<ApprovalOutcome> {
  requirePermission(ctx, "proposal.approve");
  if (input.confirm !== true) throw new AppError("bad_request", "Explicit confirmation is required.");
  const { selfApproved } = await assertNotOwnProposal(ctx, proposalId);

  // Attempts are counted in their own transaction so that failures cannot roll the counter back.
  const token = await withTenant(ctx.orgId, async (q) => {
    const [row] = await q.query<Record<string, any>>(
      `UPDATE approval_tokens SET attempts = attempts + 1
        WHERE id = (SELECT id FROM approval_tokens WHERE proposal_id = $1 AND user_id = $2 AND used_at IS NULL ORDER BY created_at DESC LIMIT 1)
        RETURNING *`,
      [proposalId, ctx.userId],
    );
    return row;
  });
  if (!token) throw new AppError("forbidden", "Request a confirmation code before approving.");
  if (new Date(token.expires_at) < new Date()) throw new AppError("expired", "The confirmation code expired after 30 minutes. Request a new one.");
  if (Number(token.attempts) > MAX_CODE_ATTEMPTS) throw new AppError("forbidden", "Too many incorrect attempts. Request a new code.");
  let proof: "phone" | "backup" | "screen" = "screen";
  if (token.method === "authenticator") {
    // The code comes from the approver's phone (or a backup code); the token still binds the approval to this revision.
    proof = await asSystem((q) => consumeCode(q, ctx.userId, input.code));
  } else if (!safeEqual(token.code_hash, hmac(`${proposalId}:${input.code.trim().toUpperCase()}`))) {
    throw new AppError("forbidden", "The confirmation code is incorrect.");
  }

  const operation = await withTenant(ctx.orgId, async (q) => {
    const proposal = await requireProposal(q, proposalId, true);
    assertActionable(proposal);
    if (Number(token.revision) !== proposal.revision || token.content_hash !== proposal.contentHash) {
      throw new AppError("conflict", "The proposal changed after the code was issued. Review it and request a new code.");
    }
    const consumed = await q.query("UPDATE approval_tokens SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id", [token.id]);
    if (!consumed.length) throw new AppError("conflict", "This confirmation code was already used.");

    const deal = (await findDeal(q, proposal.dealId, true))!;
    const included = proposal.changes.filter((c) => c.included);
    const conflicts = included.filter((c) => currentValue(deal, c.field as WritableField) !== c.currentValue);
    if (conflicts.length) {
      for (const c of conflicts) {
        await q.query("INSERT INTO crm_sync_conflicts (organization_id, proposal_id, field, expected_value, actual_value) VALUES ($1,$2,$3,$4,$5)",
          [ctx.orgId, proposalId, c.field, c.currentValue, currentValue(deal, c.field as WritableField)]);
      }
      await q.query("UPDATE crm_proposals SET status = 'conflict', updated_at = now() WHERE id = $1", [proposalId]);
      await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "crm.conflict_detected", entityType: "proposal", entityId: proposalId, metadata: { fields: conflicts.map((c) => c.field) } });
      return null;
    }
    const violations = await validateNow(q, proposal);
    if (violations.length) throw new AppError("policy_violation", "Revalidation failed; nothing was written.", violations);

    const key = `${proposalId}:r${proposal.revision}`;
    await q.query(
      "INSERT INTO approvals (organization_id, proposal_id, decision, decided_by, decided_by_name, role_key, revision, content_hash, note) VALUES ($1,$2,'approved',$3,$4,$5,$6,$7,$8)",
      [ctx.orgId, proposalId, ctx.userId, ctx.userName, ctx.role, proposal.revision, proposal.contentHash, input.note?.slice(0, 500) ?? null],
    );
    await q.query(
      `INSERT INTO crm_sync_jobs (organization_id, proposal_id, provider, idempotency_key, status, attempts) VALUES ($1,$2,'simulated',$3,'queued',1)
       ON CONFLICT (organization_id, idempotency_key) DO UPDATE SET status = 'queued', attempts = crm_sync_jobs.attempts + 1, error_code = NULL`,
      [ctx.orgId, proposalId, key],
    );
    await q.query("UPDATE crm_proposals SET status = 'applying', updated_at = now() WHERE id = $1", [proposalId]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "proposal.approved", entityType: "proposal", entityId: proposalId,
      metadata: { revision: proposal.revision, role: ctx.role, fields: included.map((c) => c.field), selfApproved, method: token.method, ...(proof === "backup" ? { backupCode: true } : {}) } });
    return {
      key, dealId: proposal.dealId, transcriptId: proposal.transcriptId,
      changes: included.map((c): CrmChange => ({ field: c.field as WritableField, expectedValue: c.currentValue, newValue: c.proposedValue })),
    };
  });
  if (!operation) return { status: "conflict", reference: null, message: "The CRM record changed since this proposal was created. Nothing was written." };

  const adapter = adapterFor(ctx.orgId);
  let outcome: ApprovalOutcome;
  let errorCode: string | null = null;
  let conflicts: CrmConflictError["conflicts"] = [];
  try {
    const { reference } = await adapter.applyChanges({ dealId: operation.dealId, proposalId, idempotencyKey: operation.key, changedBy: ctx.userName, changes: operation.changes });
    // Success is only reported after reading the record back from the CRM.
    const written = await adapter.readDeal(operation.dealId);
    const mismatch = !written || operation.changes.some((c) => currentValue(written, c.field) !== normalise(c));
    if (mismatch) throw new CrmProviderError("verification_failed", "The CRM did not confirm the new values.");
    outcome = { status: "applied", reference, message: `Applied to the ${adapter.provider} CRM and verified by reading the record back.` };
  } catch (error) {
    if (error instanceof CrmConflictError) {
      conflicts = error.conflicts;
      errorCode = "conflict";
      outcome = { status: "conflict", reference: null, message: error.message };
    } else {
      errorCode = error instanceof CrmProviderError ? error.code : "unexpected_error";
      logger.error("crm.write_failed", { code: errorCode });
      outcome = { status: "failed", reference: null, message: "The CRM write was not confirmed. The proposal is marked failed and can be retried." };
    }
  }

  await withTenant(ctx.orgId, async (q) => {
    await q.query("UPDATE crm_sync_jobs SET status = $2, provider_reference = $3, error_code = $4, finished_at = now() WHERE idempotency_key = $1",
      [operation.key, outcome.status === "applied" ? "succeeded" : outcome.status, outcome.reference, errorCode]);
    await q.query("UPDATE crm_proposals SET status = $2, updated_at = now() WHERE id = $1", [proposalId, outcome.status]);
    for (const c of conflicts) {
      await q.query("INSERT INTO crm_sync_conflicts (organization_id, proposal_id, field, expected_value, actual_value) VALUES ($1,$2,$3,$4,$5)",
        [ctx.orgId, proposalId, c.field, c.expected, c.actual]);
    }
    await q.query("UPDATE agent_runs SET human_review_outcome = 'approved' WHERE transcript_id = $1", [operation.transcriptId]);
    await recordAudit(q, ctx.orgId, {
      actorId: null, actorName: `${adapter.provider} CRM adapter`, actorType: "system",
      action: outcome.status === "applied" ? "crm.write_succeeded" : "crm.write_failed", entityType: "proposal", entityId: proposalId,
      metadata: { reference: outcome.reference, errorCode, fields: operation.changes.map((c) => WRITABLE_FIELDS[c.field].label) },
    });
    await refreshDealIntelligence(q, ctx.orgId, operation.dealId);
    if (outcome.status === "applied") {
      // The draft of the next meeting is brought up to date with what the CRM now knows.
      await refreshDraftAfterApproval(q, operation.dealId);
      const [next] = await q.query<{ id: string }>(
        "SELECT p.id FROM meeting_plans p JOIN transcripts t ON t.meeting_id = p.source_meeting_id WHERE t.id = $1 AND p.status = 'draft' LIMIT 1", [operation.transcriptId]);
      outcome.nextPlanId = next?.id ?? null;
    }
  });
  return outcome;
}

/** Canonical form of a written value as the CRM reads it back (for example "USD 50000.50" → "USD 50000.5"). */
function normalise(change: CrmChange): string {
  if (change.field !== "budget_amount") return change.newValue;
  const [currency, amount] = change.newValue.split(" ");
  return `${currency} ${Number(amount)}`;
}

export async function rejectProposal(ctx: AuthContext, proposalId: string, note?: string): Promise<void> {
  requirePermission(ctx, "proposal.approve");
  await withTenant(ctx.orgId, async (q) => {
    const proposal = await requireProposal(q, proposalId, true);
    assertActionable(proposal);
    await q.query(
      "INSERT INTO approvals (organization_id, proposal_id, decision, decided_by, decided_by_name, role_key, revision, content_hash, note) VALUES ($1,$2,'rejected',$3,$4,$5,$6,$7,$8)",
      [ctx.orgId, proposalId, ctx.userId, ctx.userName, ctx.role, proposal.revision, proposal.contentHash, note ? sanitizeText(note).text.slice(0, 500) : null],
    );
    await q.query("UPDATE crm_proposals SET status = 'rejected', updated_at = now() WHERE id = $1", [proposalId]);
    await q.query("UPDATE approval_tokens SET used_at = now() WHERE proposal_id = $1 AND used_at IS NULL", [proposalId]);
    await q.query("UPDATE agent_runs SET human_review_outcome = 'rejected' WHERE transcript_id = $1", [proposal.transcriptId]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "proposal.rejected", entityType: "proposal", entityId: proposalId, metadata: { revision: proposal.revision } });
  });
}
