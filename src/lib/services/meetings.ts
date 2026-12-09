/** Read models for meetings, evidence and proposals. */
import { requirePermission, type AuthContext } from "../auth/context";
import { withTenant, type Queryable } from "../db/client";
import { findDeal, listContacts, listHistory, type Deal, type HistoryEntry } from "../crm/repository";
import type { Engine, EvidenceStatus, FactCategory, SpeakerSide, VerifiedFact } from "../domain/types";
import { AppError } from "../errors";
import type { InjectionFlag } from "../guardrails/injection-detector";
import { CONFLICT } from "../proposals/generate";
import { findContactDetails, type ContactDetail } from "../transcripts/contacts";

type Row = Record<string, any>;
const iso = (v: unknown) => new Date(v as string).toISOString();

export interface MeetingListItem { id: string; title: string; heldAt: string; dealName: string; accountName: string; engine: Engine; proposalId: string | null; proposalStatus: string | null }

export async function listMeetings(ctx: AuthContext, filter: { dealId?: string; limit?: number; offset?: number } = {}): Promise<MeetingListItem[]> {
  requirePermission(ctx, "crm.read");
  return withTenant(ctx.orgId, async (q) => {
    const rows = await q.query<Row>(
      `SELECT m.id, m.title, m.held_at, d.name AS deal_name, a.name AS account_name, s.engine, p.id AS proposal_id, p.status AS proposal_status
         FROM meetings m JOIN deals d ON d.id = m.deal_id JOIN accounts a ON a.id = d.account_id
         JOIN transcripts t ON t.meeting_id = m.id JOIN meeting_summaries s ON s.transcript_id = t.id
         LEFT JOIN crm_proposals p ON p.transcript_id = t.id
        WHERE ($1::uuid IS NULL OR m.deal_id = $1) ORDER BY m.created_at DESC LIMIT $2 OFFSET $3`,
      [filter.dealId ?? null, Math.min(filter.limit ?? 100, 200), filter.offset ?? 0],
    );
    return rows.map((r) => ({ id: r.id, title: r.title, heldAt: iso(r.held_at), dealName: r.deal_name, accountName: r.account_name, engine: r.engine, proposalId: r.proposal_id, proposalStatus: r.proposal_status }));
  });
}

export interface Evidence extends VerifiedFact { id: string; citedSegment: string; certainty: "explicit" | "ambiguous" }

export const toEvidence = (r: Row): Evidence => ({
  id: r.id, ref: r.ref, category: r.category as FactCategory, statement: r.statement, value: r.value, quote: r.quote,
  segmentSeq: r.segment_seq === null ? null : Number(r.segment_seq), speaker: r.speaker_name, speakerSide: r.speaker_side as SpeakerSide,
  timestamp: r.timestamp_label, status: r.status as EvidenceStatus, reasons: r.reasons, citedSegment: r.cited_segment, certainty: r.certainty,
});

export interface Change {
  id: string; field: string; currentValue: string | null; proposedValue: string; originalProposedValue: string; reason: string;
  status: "verified" | "needs_review" | "rejected"; warnings: string[]; humanEdited: boolean; included: boolean; conflicting: boolean;
  evidence: Evidence | null;
}

export type ProposalStatus = "pending" | "applying" | "applied" | "rejected" | "failed" | "conflict";

export interface Proposal {
  id: string; dealId: string; transcriptId: string; meetingId: string; meetingTitle: string; dealName: string; accountName: string;
  status: ProposalStatus; revision: number; contentHash: string; baseDealVersion: number; engine: Engine; warnings: string[];
  createdAt: string; expiresAt: string; expired: boolean; updatedAt: string; changes: Change[];
  approvals: Array<{ decision: string; decidedByName: string; role: string; revision: number; note: string | null; createdAt: string }>;
  sync: Array<{ provider: string; status: string; attempts: number; reference: string | null; errorCode: string | null; finishedAt: string | null }>;
  conflicts: Array<{ field: string; expected: string | null; actual: string | null }>;
}

const PROPOSAL_SELECT = `SELECT p.*, t.meeting_id, m.title AS meeting_title, d.name AS deal_name, a.name AS account_name
  FROM crm_proposals p JOIN transcripts t ON t.id = p.transcript_id JOIN meetings m ON m.id = t.meeting_id
  JOIN deals d ON d.id = p.deal_id JOIN accounts a ON a.id = d.account_id`;

export async function loadProposal(q: Queryable, proposalId: string, lock = false): Promise<Proposal | null> {
  const [p] = await q.query<Row>(`${PROPOSAL_SELECT} WHERE p.id = $1${lock ? " FOR UPDATE OF p" : ""}`, [proposalId]);
  if (!p) return null;
  const changes = await q.query<Row>("SELECT * FROM proposal_changes WHERE proposal_id = $1 ORDER BY position", [proposalId]);
  const evidence = new Map(
    (await q.query<Row>("SELECT * FROM evidence_quotes WHERE transcript_id = $1", [p.transcript_id])).map((r) => [r.id as string, toEvidence(r)]),
  );
  const approvals = await q.query<Row>("SELECT * FROM approvals WHERE proposal_id = $1 ORDER BY created_at", [proposalId]);
  const sync = await q.query<Row>("SELECT * FROM crm_sync_jobs WHERE proposal_id = $1 ORDER BY created_at", [proposalId]);
  const conflicts = await q.query<Row>("SELECT * FROM crm_sync_conflicts WHERE proposal_id = $1 ORDER BY created_at", [proposalId]);
  return {
    id: p.id, dealId: p.deal_id, transcriptId: p.transcript_id, meetingId: p.meeting_id, meetingTitle: p.meeting_title, dealName: p.deal_name,
    accountName: p.account_name, status: p.status, revision: Number(p.revision), contentHash: p.content_hash, baseDealVersion: Number(p.base_deal_version),
    engine: p.engine, warnings: p.warnings, createdAt: iso(p.created_at), updatedAt: iso(p.updated_at), expiresAt: iso(p.expires_at),
    expired: new Date(p.expires_at) < new Date(),
    changes: changes.map((c) => ({
      id: c.id, field: c.field, currentValue: c.current_value, proposedValue: c.proposed_value, originalProposedValue: c.original_proposed_value,
      reason: c.reason, status: c.status, warnings: c.warnings, humanEdited: c.human_edited, included: c.included,
      conflicting: (c.warnings as string[]).some((w) => w.startsWith(CONFLICT)),
      evidence: c.evidence_quote_id ? (evidence.get(c.evidence_quote_id) ?? null) : null,
    })),
    approvals: approvals.map((a) => ({ decision: a.decision, decidedByName: a.decided_by_name, role: a.role_key, revision: Number(a.revision), note: a.note, createdAt: iso(a.created_at) })),
    sync: sync.map((s) => ({ provider: s.provider, status: s.status, attempts: Number(s.attempts), reference: s.provider_reference, errorCode: s.error_code, finishedAt: s.finished_at ? iso(s.finished_at) : null })),
    conflicts: conflicts.map((c) => ({ field: c.field, expected: c.expected_value, actual: c.actual_value })),
  };
}

export async function getProposal(ctx: AuthContext, proposalId: string): Promise<Proposal> {
  requirePermission(ctx, "crm.read");
  const proposal = await withTenant(ctx.orgId, (q) => loadProposal(q, proposalId));
  if (!proposal) throw new AppError("not_found", "Proposal not found.");
  return proposal;
}

export async function listProposals(ctx: AuthContext, filter: { status?: string; limit?: number; offset?: number } = {}) {
  requirePermission(ctx, "crm.read");
  return withTenant(ctx.orgId, async (q) => {
    const rows = await q.query<Row>(
      `SELECT x.*, (SELECT count(*) FROM proposal_changes c WHERE c.proposal_id = x.id) AS change_count,
              (SELECT count(*) FROM proposal_changes c WHERE c.proposal_id = x.id AND c.status = 'needs_review') AS review_count
         FROM (${PROPOSAL_SELECT} WHERE ($1::text IS NULL OR p.status = $1)) x ORDER BY x.created_at DESC LIMIT $2 OFFSET $3`,
      [filter.status ?? null, Math.min(filter.limit ?? 100, 200), filter.offset ?? 0],
    );
    return rows.map((r) => ({
      id: r.id as string, meetingId: r.meeting_id as string, meetingTitle: r.meeting_title as string, dealName: r.deal_name as string,
      accountName: r.account_name as string, status: r.status as ProposalStatus, engine: r.engine as Engine, createdAt: iso(r.created_at),
      expiresAt: iso(r.expires_at), changeCount: Number(r.change_count), reviewCount: Number(r.review_count),
    }));
  });
}

export interface MeetingBundle {
  id: string; title: string; heldAt: string; deal: Deal;
  transcript: { id: string; format: string; charCount: number; warnings: string[]; flags: InjectionFlag[]; retentionExpiresAt: string | null };
  segments: Array<{ seq: number; speaker: string | null; side: SpeakerSide; timestamp: string | null; text: string; flagged: boolean }>;
  evidence: Evidence[];
  summary: { executiveSummary: string; meetingObjectives: string[]; discussionPoints: string[]; openQuestions: string[]; narrativeWarnings: string[] };
  engine: Engine; engineNote: string | null;
  email: { subject: string; body: string; origin: "groq" | "template"; edited: boolean; shortMessage: string; loggedAt: string | null; loggedByName: string | null;
    recipients: { to: Array<{ name: string; email: string | null; role: string | null }>; cc: Array<{ name: string; email: string | null; role: string | null }> } };
  /** Email addresses and phone numbers said in the call, and how each compares with the CRM contact. */
  contactDetails: Array<ContactDetail & { crm: string | null }>;
  /** The next meeting SalesPilot drafted from this one, if any. */
  nextPlan: { id: string; title: string; scheduledAt: string; status: string; booked: boolean } | null;
  plan: { id: string; title: string; questions: string[] } | null;
  proposal: Proposal | null;
  run: { model: string; promptVersion: string; durationMs: number; inputTokens: number | null; outputTokens: number | null; validation: string; violations: string[]; correlationId: string } | null;
  history: HistoryEntry[];
}

export async function getMeeting(ctx: AuthContext, meetingId: string): Promise<MeetingBundle> {
  requirePermission(ctx, "crm.read");
  return withTenant(ctx.orgId, async (q) => {
    const [m] = await q.query<Row>(
      `SELECT m.*, t.id AS transcript_id, t.source_format, t.char_count, t.warnings, t.injection_flags, t.retention_expires_at,
              s.engine, s.engine_note, s.summary, f.subject, f.body, f.origin, f.edited, f.short_message, f.logged_at, f.logged_by_name, f.recipients, p.id AS proposal_id,
              mp.id AS plan_id, mp.title AS plan_title, mp.brief AS plan_brief
         FROM meetings m JOIN transcripts t ON t.meeting_id = m.id
         JOIN meeting_summaries s ON s.transcript_id = t.id JOIN follow_up_emails f ON f.transcript_id = t.id
         LEFT JOIN crm_proposals p ON p.transcript_id = t.id LEFT JOIN meeting_plans mp ON mp.meeting_id = m.id WHERE m.id = $1`,
      [meetingId],
    );
    if (!m) throw new AppError("not_found", "Meeting not found.");
    const segments = await q.query<Row>("SELECT * FROM transcript_segments WHERE transcript_id = $1 ORDER BY seq", [m.transcript_id]);
    const evidence = await q.query<Row>("SELECT * FROM evidence_quotes WHERE transcript_id = $1 ORDER BY length(ref), ref", [m.transcript_id]);
    const [run] = await q.query<Row>("SELECT * FROM agent_runs WHERE transcript_id = $1 ORDER BY created_at DESC LIMIT 1", [m.transcript_id]);
    const [next] = await q.query<Row>("SELECT id, title, scheduled_at, status, calendar_event_id FROM meeting_plans WHERE source_meeting_id = $1 ORDER BY created_at DESC LIMIT 1", [meetingId]);
    const deal = (await findDeal(q, m.deal_id))!;
    const contacts = await listContacts(q, { accountId: deal.accountId });
    const said = findContactDetails(
      segments.map((s) => ({ seq: Number(s.seq), speaker: s.speaker_name, side: s.speaker_side, timestamp: s.timestamp_label, text: s.content, injectionFlagged: s.injection_flagged })),
      contacts.map((c) => ({ name: c.fullName, side: "customer" as const, role: c.title })),
    );
    // How each address compares with the CRM. Phones are not compared: CRM contacts here hold no phone numbers.
    const crmNote = (d: ContactDetail): string | null => {
      if (d.kind !== "email" || !d.person || d.outdated) return null;
      const c = contacts.find((x) => x.fullName.toLowerCase() === d.person!.toLowerCase());
      if (!c) return "Not a CRM contact yet";
      if (c.email?.toLowerCase() === d.value.toLowerCase()) return "Same as the CRM";
      return c.email ? `The CRM still has ${c.email}` : "The CRM has no email for them";
    };
    return {
      id: m.id, title: m.title, heldAt: iso(m.held_at), deal,
      contactDetails: said.map((d) => ({ ...d, crm: crmNote(d) })),
      transcript: { id: m.transcript_id, format: m.source_format, charCount: Number(m.char_count), warnings: m.warnings, flags: m.injection_flags, retentionExpiresAt: m.retention_expires_at ? iso(m.retention_expires_at) : null },
      segments: segments.map((s) => ({ seq: Number(s.seq), speaker: s.speaker_name, side: s.speaker_side, timestamp: s.timestamp_label, text: s.content, flagged: s.injection_flagged })),
      evidence: evidence.map(toEvidence),
      summary: m.summary, engine: m.engine, engineNote: m.engine_note,
      email: { subject: m.subject, body: m.body, origin: m.origin, edited: m.edited, shortMessage: m.short_message, loggedAt: m.logged_at ? iso(m.logged_at) : null, loggedByName: m.logged_by_name,
        recipients: { to: m.recipients?.to ?? [], cc: m.recipients?.cc ?? [] } },
      nextPlan: next ? { id: next.id, title: next.title, scheduledAt: iso(next.scheduled_at), status: next.status, booked: Boolean(next.calendar_event_id) } : null,
      plan: m.plan_id ? { id: m.plan_id, title: m.plan_title, questions: ((m.plan_brief?.brief?.suggestedQuestions ?? []) as Array<{ text: string }>).map((x) => x.text) } : null,
      proposal: m.proposal_id ? await loadProposal(q, m.proposal_id) : null,
      run: run ? { model: run.model, promptVersion: run.prompt_version, durationMs: Number(run.duration_ms), inputTokens: run.input_tokens, outputTokens: run.output_tokens, validation: run.validation_outcome, violations: run.guardrail_violations, correlationId: run.correlation_id } : null,
      history: await listHistory(q, m.deal_id),
    };
  });
}
