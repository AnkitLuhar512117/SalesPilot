/** Central transcript-to-CRM pipeline: parse → analyze → verify evidence → propose. It never writes deal records. */
import { actor, recordAudit } from "../audit/service";
import { requirePermission, type AuthContext } from "../auth/context";
import { runDebrief, type Debrief } from "../ai/debrief";
import { shortMessageFromEvidence, validateEmail } from "../ai/email";
import { config } from "../config";
import { deterministicUuid, sha256 } from "../crypto";
import { withTenant, type Queryable } from "../db/client";
import { findDeal, listContacts, type Contact, type Deal } from "../crm/repository";
import type { Engine, Segment, SpeakerSide } from "../domain/types";
import { AppError } from "../errors";
import { clip, sanitizeText } from "../guardrails/input-sanitizer";
import { scanSegments, type InjectionFlag } from "../guardrails/injection-detector";
import { logger } from "../observability/logger";
import { buildChanges, proposalContentHash } from "../proposals/generate";
import { refreshDealIntelligence } from "../intelligence/service";
import { assertPlanUsable } from "./plans";
import { draftNextMeeting } from "./next-meeting";
import { notifyApprovers } from "./notify";
import { screenSegments } from "../guardrails/screen";
import { Run } from "../orchestrator/run";
import { applySideOverrides, parseTranscript, type ParsedTranscript, type SourceFormat } from "../transcripts/parse";
import { emailFor, findContactDetails, type ContactDetail } from "../transcripts/contacts";

export const PROPOSAL_TTL_DAYS = 14;

export interface TranscriptInput {
  dealId: string;
  format: SourceFormat;
  text: string;
  title?: string;
  heldAt?: string;
  mode: Engine;
  speakerSides?: Record<string, SpeakerSide>;
  /** The upcoming-meeting plan this conversation fulfils, if any. */
  planId?: string;
  /** Internal only (never read from a request): don't email approvers. Used when loading showcase data. */
  quiet?: boolean;
}

export interface ProcessResult {
  meetingId: string;
  proposalId: string | null;
  replay: boolean;
  engine: Engine;
  engineNote: string | null;
  /** The draft of the next meeting, ready to review and book. */
  nextPlanId?: string | null;
}

async function loadParseContext(ctx: AuthContext, dealId: string | undefined, planId?: string, accountName?: string) {
  if (!dealId) {
    // A new company, not in the CRM yet: only its name and our own person are known.
    return { deal: null, plannedAt: null, hints: { accountName: accountName ?? "", customerNames: [], vendorNames: [ctx.userName] } };
  }
  return withTenant(ctx.orgId, async (q) => {
    const deal = await findDeal(q, dealId);
    if (!deal) throw new AppError("not_found", "Deal not found.");
    const contacts = await listContacts(q, { accountId: deal.accountId });
    // The meeting plan's attendees say who is on which side, as they do in the browser, for every caller.
    const [plan] = planId
      ? await q.query<{ attendees: Array<{ name: string; side: "customer" | "vendor" }> | null; scheduled_at: string }>("SELECT attendees, scheduled_at FROM meeting_plans WHERE id = $1 AND deal_id = $2", [planId, dealId])
      : [];
    const listed = plan?.attendees ?? [];
    return {
      deal,
      plannedAt: plan ? new Date(plan.scheduled_at) : null,
      hints: {
        accountName: deal.accountName,
        customerNames: [...contacts.map((c) => c.fullName), ...listed.filter((a) => a.side === "customer").map((a) => a.name)],
        vendorNames: [deal.ownerName, ctx.userName, ...listed.filter((a) => a.side === "vendor").map((a) => a.name)].filter((v): v is string => Boolean(v)),
      },
    };
  });
}

export async function parseForDeal(
  ctx: AuthContext,
  input: Pick<TranscriptInput, "format" | "text" | "speakerSides" | "planId"> & { dealId?: string; accountName?: string },
): Promise<{ deal: Deal | null; parsed: ParsedTranscript; flags: InjectionFlag[]; plannedAt: Date | null }> {
  requirePermission(ctx, "transcript.process");
  const { deal, hints, plannedAt } = await loadParseContext(ctx, input.dealId, input.planId, input.accountName);
  const parsed = parseTranscript(input.text, input.format, { maxChars: config().MAX_TRANSCRIPT_CHARS, hints });
  const segments = applySideOverrides(parsed.segments, input.speakerSides ?? {});
  const scanned = scanSegments(segments);
  // The "speakers not marked" warning is decided after the person's choices, not before.
  const UNMARKED = "Some speakers are not marked as customer or sales team; their statements cannot verify customer claims.";
  const warnings = parsed.warnings.filter((w) => w !== UNMARKED);
  if (segments.some((s) => s.speaker && s.side === "unknown")) warnings.push(UNMARKED);
  return { deal, parsed: { ...parsed, warnings, segments: scanned.segments }, flags: scanned.flags, plannedAt };
}

export const transcriptHash = (segments: Segment[]) =>
  sha256(segments.map((s) => `${(s.speaker ?? "").toLowerCase()}\u001f${s.text.toLowerCase()}`).join("\u001e"));

async function findExisting(q: Queryable, dealId: string, hash: string): Promise<ProcessResult | null> {
  const [row] = await q.query<{ meeting_id: string; proposal_id: string | null; engine: Engine; engine_note: string | null }>(
    `SELECT t.meeting_id, p.id AS proposal_id, s.engine, s.engine_note FROM transcripts t
       JOIN meeting_summaries s ON s.transcript_id = t.id
       LEFT JOIN crm_proposals p ON p.transcript_id = t.id
      WHERE t.deal_id = $1 AND t.content_hash = $2`,
    [dealId, hash],
  );
  return row ? { meetingId: row.meeting_id, proposalId: row.proposal_id, replay: true, engine: row.engine, engineNote: row.engine_note } : null;
}

/**
 * The after-the-call pipeline, run by the orchestrator as recorded steps:
 * read the transcript → screen it → extract facts (Groq or rules) → verify every quote in code → propose CRM changes
 * → draft follow-ups and the next meeting → tell the approvers. Nothing here writes to a deal.
 */
export async function processTranscript(ctx: AuthContext, input: TranscriptInput): Promise<ProcessResult> {
  const started = Date.now();
  const run = new Run("debrief");
  const subject = { sessionKey: ctx.sessionId, ipHash: ctx.ipHash, userKey: ctx.isDemo ? null : ctx.userId };
  const { deal: found, parsed, flags, plannedAt } = await parseForDeal(ctx, input);
  const deal = found!; // dealId is required here, so the deal was loaded or parseForDeal threw.
  const hash = transcriptHash(parsed.segments);

  // Replays are answered before any AI call, so they consume no quota and create nothing.
  const existing = await withTenant(ctx.orgId, (q) => findExisting(q, deal.id, hash));
  if (existing) return existing;
  if (input.planId) await withTenant(ctx.orgId, (q) => assertPlanUsable(q, input.planId!, deal.id));
  run.steps.push({ name: "read", label: "Read the transcript and identify speakers", status: "done", engine: "Code", note: `${parsed.segments.length} lines`, ms: 0 });

  // The meeting time: as sent, else the plan's start time, else now.
  const planned = input.heldAt ? new Date(input.heldAt) : plannedAt ?? new Date();
  if (Number.isNaN(planned.getTime())) throw new AppError("bad_request", "The meeting date is invalid.");
  // A transcript added before the planned time means the call happened earlier: it can't be held in the future.
  const heldAt = planned > new Date() ? new Date() : planned;
  const title = clip(sanitizeText(input.title?.trim() || `${deal.accountName} meeting`).text, 140);

  try {
    const screened = await run.step("screen", "Screen for hidden instructions", async () => {
      const r = await screenSegments(subject, parsed.segments.filter((x) => !x.injectionFlagged), input.mode);
      return { value: r, engine: r.layers.includes("classifier") ? "AI safety check + rules" : "Rules", status: r.note && input.mode === "groq" ? "degraded" : "done",
        note: r.flaggedSeqs.length || flags.length ? `${new Set([...r.flaggedSeqs, ...flags.map((f) => f.seq)]).size} line(s) excluded` : r.note };
    });
    const extraFlags = screened.flaggedSeqs.map((seq) => ({ ruleId: "PG", description: "Flagged by the prompt-injection classifier", seq }));
    const segments = parsed.segments.map((x) => (screened.flaggedSeqs.includes(x.seq) ? { ...x, injectionFlagged: true } : x));
    const allFlags = [...flags, ...extraFlags];

    const debrief = await run.step("analyze", "Extract facts with exact quotes", async () => {
      const d = await runDebrief({ segments, meetingDate: heldAt, mode: input.mode, accountName: deal.accountName, subject });
      return { value: d, engine: d.engine === "groq" ? `AI · ${d.run.model}` : "Rules engine", status: d.engineNote ? "degraded" : "done", note: d.engineNote };
    });
    run.steps.push({ name: "verify", label: "Verify every quote, speaker and number", status: "done", engine: "Code",
      note: `${debrief.facts.filter((f) => f.status === "verified").length} verified · ${debrief.facts.filter((f) => f.status === "needs_review").length} to review · ${debrief.facts.filter((f) => f.status === "rejected").length} rejected`, ms: 0 });

    const result = await run.step("propose", "Propose CRM changes and draft follow-ups", async () => {
      const r = await persist(ctx, { deal, parsed: { ...parsed, segments }, flags: allFlags, hash, heldAt, startedAt: planned, title, debrief, speakerSides: input.speakerSides, planId: input.planId });
      return { value: r, engine: "Code", note: r.proposalId ? "Proposal waiting for approval" : "No CRM changes were supported by verified evidence" };
    });
    if (result.proposalId && !result.replay && !input.quiet) {
      await run.optional("notify", "Tell the approvers", false, async () => {
        const sent = await notifyApprovers(ctx, { meetingId: result.meetingId, accountName: deal.accountName, dealName: deal.name });
        return { value: true, engine: "Email", status: sent.emailed ? "done" : "skipped", note: sent.note };
      });
    }
    await run.save(ctx, result.meetingId);
    logger.info("transcript.processed", { ms: Date.now() - started, engine: result.engine, replay: result.replay });
    return result;
  } catch (error) {
    await run.save(ctx, input.planId ?? deal.id, "failed");
    throw error;
  }
}

interface PersistInput {
  deal: Deal;
  parsed: ParsedTranscript;
  flags: InjectionFlag[];
  hash: string;
  heldAt: Date;
  /** The start time as sent or planned, before it is capped at now; the next meeting keeps its time of day. */
  startedAt: Date;
  title: string;
  debrief: Debrief;
  speakerSides?: Record<string, SpeakerSide>;
  planId?: string;
}

async function persist(ctx: AuthContext, input: PersistInput): Promise<ProcessResult> {
  const { parsed, flags, hash, heldAt, title, debrief } = input;
  const org = ctx.orgId;
  return withTenant(org, async (q) => {
    // Serialise identical submissions that arrived concurrently.
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`transcript:${org}:${input.deal.id}:${hash}`]);
    const raced = await findExisting(q, input.deal.id, hash);
    if (raced) return raced;
    const deal = (await findDeal(q, input.deal.id))!;
    const insert = async (sql: string, params: unknown[]) => (await q.query<{ id: string }>(sql, params))[0]!.id;

    const meetingId = await insert(
      "INSERT INTO meetings (organization_id, deal_id, title, held_at, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [org, deal.id, title, heldAt.toISOString(), ctx.userId],
    );
    const speakers = new Map<string, SpeakerSide>();
    for (const s of parsed.segments) if (s.speaker) speakers.set(s.speaker, s.side);
    for (const [name, side] of speakers) {
      await q.query("INSERT INTO meeting_participants (organization_id, meeting_id, speaker_name, side) VALUES ($1,$2,$3,$4)", [org, meetingId, name, side]);
    }

    const retention = ctx.isDemo ? null : new Date(Date.now() + config().TRANSCRIPT_RETENTION_DAYS * 86_400_000).toISOString();
    const transcriptId = await insert(
      `INSERT INTO transcripts (organization_id, meeting_id, deal_id, source_format, content_hash, char_count, injection_flags, warnings, retention_expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9) RETURNING id`,
      [org, meetingId, deal.id, parsed.format, hash, parsed.charCount, JSON.stringify(flags), JSON.stringify(parsed.warnings), retention],
    );
    for (const s of parsed.segments) {
      await q.query(
        `INSERT INTO transcript_segments (organization_id, transcript_id, seq, speaker_name, speaker_side, timestamp_label, content, injection_flagged)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [org, transcriptId, s.seq, s.speaker, s.side, s.timestamp, s.text, Boolean(s.injectionFlagged)],
      );
    }

    const sourceId = await insert(
      "INSERT INTO evidence_sources (organization_id, kind, transcript_id, label) VALUES ($1,'transcript',$2,$3) RETURNING id",
      [org, transcriptId, title],
    );
    const evidenceIds = new Map<string, string>();
    const cited = new Map(debrief.facts.map((f) => [f.ref, f.segmentSeq === null ? "" : `S${f.segmentSeq}`]));
    for (const f of debrief.facts) {
      const id = await insert(
        `INSERT INTO evidence_quotes (organization_id, source_id, transcript_id, segment_seq, ref, category, statement, value, certainty, cited_segment,
           quote, speaker_name, speaker_side, timestamp_label, status, reasons)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb) RETURNING id`,
        [org, sourceId, transcriptId, f.segmentSeq, f.ref, f.category, f.statement, f.value,
         f.reasons.includes("Marked ambiguous during extraction.") ? "ambiguous" : "explicit", cited.get(f.ref),
         f.quote, f.speaker, f.speakerSide, f.timestamp, f.status, JSON.stringify(f.reasons)],
      );
      evidenceIds.set(f.ref, id);
    }

    const summary = {
      executiveSummary: debrief.executiveSummary, meetingObjectives: debrief.meetingObjectives,
      discussionPoints: debrief.discussionPoints, openQuestions: debrief.openQuestions, narrativeWarnings: debrief.narrativeWarnings,
    };
    await q.query(
      "INSERT INTO meeting_summaries (organization_id, meeting_id, transcript_id, engine, engine_note, summary) VALUES ($1,$2,$3,$4,$5,$6::jsonb)",
      [org, meetingId, transcriptId, debrief.engine, debrief.engineNote, JSON.stringify(summary)],
    );
    let short = shortMessageFromEvidence(debrief.facts, parsed.segments, deal.accountName);
    if (validateEmail({ subject: "", body: short }, parsed.segments.map((x) => x.text)).length) short = "Hi, thanks for the time today. I’ll send a short recap by email.";
    const planned = input.planId
      ? ((await q.query<{ attendees: Array<{ name: string; role: string | null; side: "customer" | "vendor"; email: string | null }> }>("SELECT attendees FROM meeting_plans WHERE id = $1", [input.planId]))[0]?.attendees ?? null)
      : null;
    const customerSpeakers = [...new Set(parsed.segments.filter((x) => x.side === "customer" && x.speaker).map((x) => x.speaker!))];
    // Customers who joined without being on the plan and spoke are part of the follow-up and the next meeting too.
    const listed = new Set((planned ?? []).map((a) => a.name.toLowerCase()));
    const joined = customerSpeakers.filter((n) => !listed.has(n.toLowerCase())).map((n) => ({
      name: n, role: parsed.segments.find((x) => x.speaker === n && x.role)?.role ?? null, side: "customer" as const, email: null,
    }));
    const planAttendees = planned?.length ? [...planned, ...joined] : planned;
    const contacts = await listContacts(q, { accountId: deal.accountId });
    // Addresses and numbers said in the call, read by code: a changed address replaces the old one in the follow-up
    // and the next meeting, and people the client asked to invite join the next meeting's draft.
    const contactDetails = findContactDetails(parsed.segments, [
      ...contacts.map((c) => ({ name: c.fullName, side: "customer" as const, role: c.title })),
      ...(planAttendees ?? []).map((a) => ({ name: a.name, side: a.side, role: a.role })),
    ]);
    const recipients = followUpRecipients(contacts, planAttendees, customerSpeakers, ctx.userName, contactDetails);
    await q.query("INSERT INTO follow_up_emails (organization_id, transcript_id, subject, body, origin, short_message, recipients) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)", [
      org, transcriptId, debrief.email.subject, debrief.email.body, debrief.email.origin, short, JSON.stringify(recipients),
    ]);
    if (input.planId) {
      const linked = await q.query("UPDATE meeting_plans SET meeting_id = $1, status = 'held', updated_at = now() WHERE id = $2 AND deal_id = $3 AND meeting_id IS NULL AND status IN ('planned','draft') RETURNING id",
        [meetingId, input.planId, deal.id]);
      if (!linked.length) throw new AppError("conflict", "This meeting plan already has a transcript.");
      await recordAudit(q, org, { ...actor(ctx), action: "plan.held", entityType: "meeting_plan", entityId: input.planId, metadata: { meetingId } });
    }
    await q.query(
      "INSERT INTO activities (organization_id, deal_id, meeting_id, kind, summary, owner_side, occurred_at) VALUES ($1,$2,$3,'meeting',$4,'customer',$5)",
      [org, deal.id, meetingId, title, heldAt.toISOString()],
    );
    for (const f of debrief.facts.filter((x) => x.status === "verified" && ["customer_commitment", "vendor_commitment"].includes(x.category))) {
      await q.query(
        "INSERT INTO activities (organization_id, deal_id, meeting_id, kind, summary, owner_side, occurred_at) VALUES ($1,$2,$3,'commitment',$4,$5,$6)",
        [org, deal.id, meetingId, clip(f.quote, 300), f.category === "customer_commitment" ? "customer" : "vendor", heldAt.toISOString()],
      );
    }

    const changes = buildChanges(deal, debrief.facts, heldAt);
    let proposalId: string | null = null;
    if (changes.length) {
      proposalId = deterministicUuid("proposal", org, deal.id, hash);
      const contentHash = proposalContentHash(changes.map((c) => ({ ...c, included: true })));
      await q.query(
        `INSERT INTO crm_proposals (id, organization_id, deal_id, transcript_id, status, content_hash, base_deal_version, engine, warnings, created_by, expires_at)
         VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8::jsonb,$9,$10)`,
        [proposalId, org, deal.id, transcriptId, contentHash, deal.version, debrief.engine,
         JSON.stringify(flags.length ? ["This transcript contains suspected prompt-injection content. Flagged segments were excluded from evidence."] : []),
         ctx.userId, new Date(Date.now() + PROPOSAL_TTL_DAYS * 86_400_000).toISOString()],
      );
      for (const [i, c] of changes.entries()) {
        await q.query(
          `INSERT INTO proposal_changes (organization_id, proposal_id, field, current_value, proposed_value, original_proposed_value, evidence_quote_id, reason, status, warnings, position)
           VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9::jsonb,$10)`,
          [org, proposalId, c.field, c.currentValue, c.proposedValue, c.evidenceRef ? evidenceIds.get(c.evidenceRef) : null, c.reason, c.status, JSON.stringify(c.warnings), i],
        );
      }
    }

    const run = debrief.run;
    await q.query(
      `INSERT INTO agent_runs (organization_id, correlation_id, task, provider, model, prompt_version, input_tokens, output_tokens, duration_ms,
         validation_outcome, guardrail_violations, retries, fallback_reason, transcript_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14)`,
      [org, run.correlationId, run.task, run.provider, run.model, run.promptVersion, run.inputTokens, run.outputTokens, run.durationMs,
       run.validationOutcome, JSON.stringify([...run.violations, ...flags.map((f) => `injection:${f.ruleId}`)]), run.retries, run.fallbackReason, transcriptId],
    );
    await q.query("INSERT INTO usage_events (organization_id, kind, duration_ms) VALUES ($1,'transcript.processed',$2)", [org, run.durationMs]);

    const engineActor = debrief.engine === "groq"
      ? { actorId: null, actorName: `SalesPilot AI (${run.model})`, actorType: "ai" as const }
      : { actorId: null, actorName: "Rules-only reader", actorType: "demo_engine" as const };
    await recordAudit(q, org, { ...actor(ctx), action: "transcript.uploaded", entityType: "meeting", entityId: meetingId,
      metadata: { format: parsed.format, segments: parsed.segments.length, speakerSidesSetByUser: Object.keys(input.speakerSides ?? {}).length } });
    if (flags.length) {
      await recordAudit(q, org, { actorId: null, actorName: "Guardrails", actorType: "system", action: "guardrail.injection_flagged",
        entityType: "meeting", entityId: meetingId, metadata: { rules: [...new Set(flags.map((f) => f.ruleId))], segments: [...new Set(flags.map((f) => f.seq))] } });
    }
    await recordAudit(q, org, { ...engineActor, action: "transcript.analyzed", entityType: "meeting", entityId: meetingId,
      metadata: { engine: debrief.engine, fallbackReason: run.fallbackReason, correlationId: run.correlationId } });
    await recordAudit(q, org, { actorId: null, actorName: "Evidence verification", actorType: "system", action: "evidence.verified", entityType: "meeting", entityId: meetingId,
      metadata: Object.fromEntries(["verified", "needs_review", "rejected"].map((s) => [s, debrief.facts.filter((f) => f.status === s).length])) });
    if (proposalId) {
      await recordAudit(q, org, { ...engineActor, action: "proposal.created", entityType: "proposal", entityId: proposalId,
        metadata: { meetingId, dealId: deal.id, fields: changes.map((c) => c.field) } });
    }

    await refreshDealIntelligence(q, org, deal.id);
    const vendorNames = [ctx.userName, ...new Set(parsed.segments.filter((x) => x.side === "vendor" && x.speaker).map((x) => x.speaker!))];
    const nextPlanId = await draftNextMeeting(q, ctx, { dealId: deal.id, meetingId, heldAt, timeOfDay: input.startedAt, openQuestions: debrief.openQuestions, facts: debrief.facts, planAttendees, customerSpeakers, contactDetails, vendorNames });
    return { meetingId, proposalId, replay: false, engine: debrief.engine, engineNote: debrief.engineNote, nextPlanId };
  });
}

export interface Recipient { name: string; email: string | null; role: string | null; /** The address was said in this call. */ fromCall?: boolean }
export interface Recipients { to: Recipient[]; cc: Recipient[] }

/**
 * Who the follow-up is for: the client's people who were in the meeting go in To, our colleagues in CC.
 * Taken from the meeting plan when there is one, otherwise from CRM contacts matched to the transcript's speakers.
 * An address someone gave in the call fills a missing one, and one they asked to switch to replaces the old one.
 */
export function followUpRecipients(contacts: Contact[], planAttendees: Array<{ name: string; role: string | null; side: "customer" | "vendor"; email: string | null }> | null, customerSpeakers: string[], me: string, details: ContactDetail[] = []): Recipients {
  const byName = new Map(contacts.map((c) => [c.fullName.toLowerCase(), c]));
  const fromCall = (r: Recipient): Recipient => {
    const said = emailFor(details, r.name);
    return said && (said.changed || !r.email) && said.email !== r.email ? { ...r, email: said.email, fromCall: true } : r;
  };
  if (planAttendees?.length) {
    return {
      to: planAttendees.filter((a) => a.side === "customer").map((a) => fromCall({ name: a.name, email: a.email ?? byName.get(a.name.toLowerCase())?.email ?? null, role: a.role })),
      cc: planAttendees.filter((a) => a.side === "vendor" && a.name.toLowerCase() !== me.toLowerCase()).map((a) => fromCall({ name: a.name, email: a.email, role: a.role })),
    };
  }
  return { to: customerSpeakers.map((n) => { const c = byName.get(n.toLowerCase()); return fromCall({ name: c?.fullName ?? n, email: c?.email ?? null, role: c?.title ?? null }); }), cc: [] };
}

export async function updateFollowUpEmail(ctx: AuthContext, meetingId: string, email: { subject: string; body: string }): Promise<void> {
  requirePermission(ctx, "transcript.process");
  await withTenant(ctx.orgId, async (q) => {
    const rows = await q.query(
      `UPDATE follow_up_emails f SET subject = $2, body = $3, edited = true, updated_at = now()
         FROM transcripts t WHERE t.id = f.transcript_id AND t.meeting_id = $1 RETURNING f.id`,
      [meetingId, sanitizeText(email.subject).text, sanitizeText(email.body).text],
    );
    if (!rows.length) throw new AppError("not_found", "Meeting not found.");
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "email.edited", entityType: "meeting", entityId: meetingId });
  });
}

/**
 * Records, at a person's request, that they sent the follow-up themselves. SalesPilot never sends email or messages;
 * this only adds a note to the deal's activity so the CRM shows the follow-up happened.
 */
export async function logFollowUp(ctx: AuthContext, meetingId: string, channel: "email" | "message"): Promise<{ loggedAt: string }> {
  requirePermission(ctx, "transcript.process");
  return withTenant(ctx.orgId, async (q) => {
    const [row] = await q.query<{ id: string; subject: string; deal_id: string; logged_at: string | null }>(
      `SELECT f.id, f.subject, t.deal_id, f.logged_at FROM follow_up_emails f JOIN transcripts t ON t.id = f.transcript_id WHERE t.meeting_id = $1 FOR UPDATE OF f`, [meetingId]);
    if (!row) throw new AppError("not_found", "Meeting not found.");
    if (row.logged_at) throw new AppError("conflict", "This follow-up is already logged.");
    const [updated] = await q.query<{ logged_at: string }>("UPDATE follow_up_emails SET logged_at = now(), logged_by_name = $2 WHERE id = $1 RETURNING logged_at", [row.id, ctx.userName]);
    await q.query(
      "INSERT INTO activities (organization_id, deal_id, meeting_id, kind, summary, owner_side, occurred_at) VALUES ($1,$2,$3,'note',$4,'vendor',now())",
      [ctx.orgId, row.deal_id, meetingId, channel === "email" ? `Follow-up email sent by ${ctx.userName}: ${clip(row.subject, 160)}` : `Follow-up message sent by ${ctx.userName}`],
    );
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "followup.logged", entityType: "meeting", entityId: meetingId, metadata: { channel } });
    return { loggedAt: new Date(updated!.logged_at).toISOString() };
  });
}

export async function deleteMeeting(ctx: AuthContext, meetingId: string): Promise<void> {
  requirePermission(ctx, "data.delete");
  await withTenant(ctx.orgId, async (q) => {
    const rows = await q.query<{ deal_id: string; title: string }>("DELETE FROM meetings WHERE id = $1 RETURNING deal_id, title", [meetingId]);
    if (!rows.length) throw new AppError("not_found", "Meeting not found.");
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "data.meeting_deleted", entityType: "meeting", entityId: meetingId });
    await refreshDealIntelligence(q, ctx.orgId, rows[0]!.deal_id);
  });
}
