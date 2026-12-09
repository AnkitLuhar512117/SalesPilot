/** The /api/v1 route table. Documented in docs/API_SPECIFICATION.md. */
import { z } from "zod";
import { approveProposal, checkProposal, editProposal, rejectProposal, requestConfirmation } from "../approvals/service";
import { listAudit, verifyAuditChain } from "../audit/service";
import { can, ROLE_LABELS, SELF_SERVE_ROLES } from "../auth/context";
import type { GoogleIdentity } from "../auth/google";
import { addMember, createRecord, deleteDemoWorkspace, listMembers, loadSamples, login, logout, register, resetDemoWorkspace, setDemoRole, signInWithGoogle, startDemo } from "../auth/service";
import { confirmMfaSetup, disableMfa, mfaStatus, renewBackupCodes, resetMemberMfa, setApprovalMfaRequired, startMfaSetup } from "../auth/mfa";
import { acceptInvite, cancelRoleChange, createInvite, decideRoleChange, describeInvite, listInvites, listTeam, listRoleChanges, listWorkspaces, markTourSeen, memberImpact, removeMember, requestRoleChange, requestPasswordReset, resendVerification, resetPassword, revokeInvite, switchWorkspace, updateProfile, verifyEmail } from "../auth/team";
import { createAccessToken, listAccessTokens, revokeAccessToken } from "../auth/tokens";
import { askCopilot } from "../copilot/service";
import { readSigned } from "../crypto";
import { calendarStatus, disconnectCalendar } from "../integrations/google-calendar";
import { latestRun } from "../orchestrator/run";
import { clientMap, listClients } from "../services/clients";
import { transcribeAudio } from "../transcripts/audio";
import { sendContactMessage } from "../contact/service";
import { config } from "../config";
import { EXTERNAL_INTEGRATIONS } from "../crm/external";
import { findDeal, listAccounts, listActivities, listContacts, listDeals, listHistory } from "../crm/repository";
import { withTenant } from "../db/client";
import { AppError } from "../errors";
import { addDocument, generateBrief } from "../intelligence/prep";
import { reliabilityReport } from "../intelligence/reliability";
import { dealHealth } from "../intelligence/service";
import { slipReport } from "../intelligence/slip";
import { moneyView, setDisplayCurrency, setWorkspaceCurrency } from "../money/fx";
import { refreshLiveRates } from "../money/live-rates";
import { loadShowcase } from "../demo/showcase";
import { setAccountFacts } from "../services/accounts";
import { bookingCheck, bookPlan, cancelPlan, createCompany, createPlan, reschedulePlan, getPlan, listPlans, planIcs, preparePlan, similarAccounts, updatePlan } from "../services/plans";
import { aiStatus, enforce } from "../ratelimit/service";
import { getMeeting, getProposal, listMeetings, listProposals } from "../services/meetings";
import { deleteMeeting, logFollowUp, parseForDeal, processTranscript, updateFollowUpEmail } from "../services/workflow";
import { describeTools, invokeTool } from "../tools/registry";
import { extractFile } from "../transcripts/files";
import { suggestTitle } from "../transcripts/title";
import { parse, readCookie, readJson, type Route } from "./http";

const text = (max: number) => z.string().trim().min(1).max(max);
const side = z.enum(["customer", "vendor", "unknown"]);
const format = z.enum(["txt", "vtt", "srt", "json", "csv", "html", "rtf", "docx", "pdf"]);
const mode = z.enum(["groq", "demo"]);
const role = z.enum(["rep", "manager", "leadership", "admin"]);
const selfServeRole = z.enum(SELF_SERVE_ROLES as unknown as ["rep", "manager", "leadership"]);
const NEW_GOOGLE_COOKIE = "sp_google_new";
/** Reads an optional JSON body: an empty body is the same as {}. */
const optionalJson = async <T>(request: Request, schema: z.ZodType<T>): Promise<T> =>
  request.headers.get("content-type")?.includes("application/json") ? readJson(request, schema) : parse(schema, {});
const attendee = z.strictObject({ name: text(80), role: z.string().trim().max(80).optional(), side: z.enum(["customer", "vendor"]), email: z.email().max(200).optional().or(z.literal("").transform(() => undefined)) });
const clientContext = z.strictObject({ goals: z.string().max(2000).optional(), investment: z.string().max(1000).optional(), other: z.string().max(3000).optional() });
const page = z.object({ limit: z.coerce.number().int().min(1).max(200).optional(), offset: z.coerce.number().int().min(0).max(100_000).optional() });
const query = (url: URL) => Object.fromEntries(url.searchParams);

const transcriptSchema = z.strictObject({
  dealId: z.uuid(),
  format,
  text: z.string().min(1).max(400_000),
  title: z.string().max(140).optional(),
  // A day ("2026-12-05") or, from a meeting plan, its full start time with an offset.
  heldAt: z.union([z.iso.date(), z.iso.datetime({ offset: true })]).optional(),
  mode: mode.default("demo"),
  speakerSides: z.record(z.string().max(80), side).optional(),
  planId: z.uuid().optional(),
});
const newCompany = z.strictObject({ accountName: text(120), dealName: text(120), industry: z.string().trim().max(80).optional(), website: z.string().trim().max(200).optional() });
const planSchema = z.strictObject({
  dealId: z.uuid().optional(),
  newCompany: newCompany.optional(),
  confirmNewCompany: z.boolean().optional(),
  title: text(140),
  scheduledAt: z.iso.datetime({ offset: true, local: true }),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  attendees: z.array(attendee).max(20),
  agenda: z.string().max(2000).optional(),
  purpose: z.string().max(300).optional(),
  companyNotes: z.string().max(4000).optional(),
  clientContext: clientContext.optional(),
  clientTimeZone: z.string().trim().max(60).optional(),
});
const planUpdateSchema = z.strictObject({
  // An empty string clears it.
  clientTimeZone: z.string().trim().max(60).optional(),
  title: text(140).optional(),
  scheduledAt: z.iso.datetime({ offset: true, local: true }).optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  agenda: z.string().max(2000).optional(),
  purpose: z.string().max(300).optional(),
  attendees: z.array(attendee).max(20).optional(),
  clientContext: clientContext.optional(),
  confirm: z.boolean().optional(),
  notifyAttendees: z.boolean().optional(),
});
const credentials = { email: z.email().max(200), password: z.string().min(10).max(200) };

export const routes: Route[] = [
  { method: "GET", path: "health", auth: false, handle: async () => ({ status: "ok" }) },

  { method: "POST", path: "demo/start", auth: false, handle: async ({ ipHash, setSession }) => { const s = await startDemo(ipHash); setSession(s.token, s.expiresAt); return { ok: true }; } },
  { method: "POST", path: "demo/role", auth: true, handle: async ({ ctx, request }) => setDemoRole(ctx, (await readJson(request, z.strictObject({ role }))).role) },
  { method: "DELETE", path: "demo", auth: true, handle: async ({ ctx, clearSession }) => { await deleteDemoWorkspace(ctx); clearSession(); return { deleted: true }; } },
  { method: "POST", path: "demo/reset", auth: true, handle: async ({ ctx, ipHash, setSession }) => { const s = await resetDemoWorkspace(ctx, ipHash); setSession(s.token, s.expiresAt); return { ok: true }; } },

  { method: "POST", path: "auth/login", auth: false, handle: async ({ request, ipHash, setSession }) => { const s = await login(await readJson(request, z.strictObject({ email: z.email().max(200), password: z.string().min(1).max(200) })), ipHash); setSession(s.token, s.expiresAt); return { ok: true }; } },
  { method: "POST", path: "auth/register", auth: false, handle: async ({ request, url, ipHash, setSession }) => { const s = await register(await readJson(request, z.strictObject({ organizationName: z.string().trim().max(100).optional(), displayName: text(80), role: selfServeRole.optional(), inviteToken: z.string().max(100).optional(), ...credentials })), ipHash, url.origin); setSession(s.token, s.expiresAt); return { ok: true }; } },
  {
    method: "POST", path: "auth/google/complete", auth: false,
    handle: async ({ request, ipHash, setSession, clearCookie }) => {
      const body = await readJson(request, z.strictObject({ organizationName: text(100), role: selfServeRole }));
      const identity = readSigned<GoogleIdentity>(readCookie(request.headers.get("cookie"), NEW_GOOGLE_COOKIE));
      if (!identity) throw new AppError("unauthenticated", "Your Google sign-in has timed out. Choose Continue with Google again.");
      const s = await signInWithGoogle(identity, ipHash, { newWorkspace: body });
      setSession(s.token, s.expiresAt);
      clearCookie(NEW_GOOGLE_COOKIE);
      return { ok: true };
    },
  },
  { method: "POST", path: "auth/verify", auth: false, handle: async ({ request }) => { await verifyEmail((await readJson(request, z.strictObject({ token: z.string().min(20).max(100) }))).token); return { verified: true }; } },
  { method: "POST", path: "auth/verify/resend", auth: true, handle: async ({ ctx, url }) => resendVerification(ctx, url.origin) },
  { method: "POST", path: "auth/reset/request", auth: false, handle: async ({ request, url, ipHash }) => requestPasswordReset((await readJson(request, z.strictObject({ email: z.email().max(200) }))).email, ipHash, url.origin) },
  { method: "POST", path: "auth/reset/confirm", auth: false, handle: async ({ request }) => { const b = await readJson(request, z.strictObject({ token: z.string().min(20).max(100), password: z.string().min(10).max(200) })); await resetPassword(b.token, b.password); return { ok: true }; } },
  { method: "POST", path: "auth/logout", auth: false, handle: async ({ token, clearSession }) => { if (token) await logout(token); clearSession(); return { ok: true }; } },
  {
    method: "GET", path: "auth/me", auth: true,
    handle: async ({ ctx }) => ({
      userName: ctx.userName, role: ctx.role, roleLabel: ROLE_LABELS[ctx.role], organization: ctx.orgName, isDemo: ctx.isDemo, isWorkspaceOwner: Boolean(ctx.isWorkspaceOwner),
      timeZone: ctx.timeZone ?? "UTC", canApprove: can(ctx, "proposal.approve"), canInvite: can(ctx, "team.invite"), canManage: can(ctx, "org.manage"), canOversee: can(ctx, "pipeline.oversee"),
    }),
  },
  { method: "GET", path: "mfa", auth: true, handle: async ({ ctx }) => mfaStatus(ctx) },
  // Moving to a new phone sends `code`: a current code from the old phone or a backup code.
  { method: "POST", path: "mfa/setup", auth: true, handle: async ({ ctx, request }) => startMfaSetup(ctx, request.headers.get("content-type") ? (await readJson(request, z.strictObject({ code: z.string().min(6).max(12).optional() }))).code : undefined) },
  { method: "POST", path: "mfa/confirm", auth: true, handle: async ({ ctx, request }) => confirmMfaSetup(ctx, (await readJson(request, z.strictObject({ code: z.string().min(6).max(12) }))).code) },
  { method: "POST", path: "mfa/disable", auth: true, handle: async ({ ctx, request }) => { await enforce(`mfa-verify:${ctx.userId}`, 10, 600); await disableMfa(ctx, (await readJson(request, z.strictObject({ code: z.string().min(6).max(12) }))).code); return { ok: true }; } },
  { method: "POST", path: "mfa/backup-codes", auth: true, handle: async ({ ctx, request }) => renewBackupCodes(ctx, (await readJson(request, z.strictObject({ code: z.string().min(6).max(12) }))).code) },
  { method: "PUT", path: "mfa/required", auth: true, permission: "org.manage", handle: async ({ ctx, request }) => { await setApprovalMfaRequired(ctx, (await readJson(request, z.strictObject({ required: z.boolean() }))).required); return { ok: true }; } },
  { method: "GET", path: "currency", auth: true, handle: async ({ ctx }) => moneyView(ctx) },
  { method: "PUT", path: "currency/display", auth: true, handle: async ({ ctx, request }) => { await setDisplayCurrency(ctx, (await readJson(request, z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/).nullable() }))).currency); return moneyView(ctx); } },
  { method: "POST", path: "currency/refresh", auth: true, permission: "org.manage", handle: async ({ ctx }) => { await enforce(`fx-refresh:${ctx.orgId}`, 6, 3600); if (!(await refreshLiveRates())) throw new AppError("provider_error", "Neither exchange-rate source answered. The rates you had are kept; try again later."); return moneyView(ctx); } },
  { method: "PUT", path: "currency/workspace", auth: true, permission: "org.manage", handle: async ({ ctx, request }) => { await setWorkspaceCurrency(ctx, await readJson(request, z.strictObject({ base: z.string().regex(/^[A-Z]{3}$/), mode: z.enum(["live", "manual"]).optional(), rates: z.record(z.string().regex(/^[A-Z]{3}$/), z.number().positive().max(1_000_000)) }))); return moneyView(ctx); } },
  { method: "POST", path: "profile/tour-seen", auth: true, handle: async ({ ctx }) => { await markTourSeen(ctx); return { ok: true }; } },
  { method: "PATCH", path: "profile", auth: true, handle: async ({ ctx, request }) => { await updateProfile(ctx, await readJson(request, z.strictObject({ displayName: text(80).optional(), timeZone: z.string().max(60).optional() }))); return { ok: true }; } },
  { method: "GET", path: "workspaces", auth: true, handle: async ({ ctx }) => listWorkspaces(ctx) },
  { method: "POST", path: "workspaces/switch", auth: true, handle: async ({ ctx, request }) => { await switchWorkspace(ctx, (await readJson(request, z.strictObject({ organizationId: z.uuid() }))).organizationId); return { ok: true }; } },

  { method: "GET", path: "team", auth: true, handle: async ({ ctx }) => listTeam(ctx) },
  { method: "GET", path: "team/:id/impact", auth: true, handle: async ({ ctx, params }) => memberImpact(ctx, params.id!) },
  // A role change is only asked for here; someone senior enough confirms it under role-changes.
  { method: "PATCH", path: "team/:id", auth: true, handle: async ({ ctx, params, request }) => requestRoleChange(ctx, params.id!, await readJson(request, z.strictObject({ role, handOverTo: z.uuid().optional(), reason: z.string().max(300).optional() }))) },
  { method: "GET", path: "role-changes", auth: true, handle: async ({ ctx }) => listRoleChanges(ctx) },
  { method: "POST", path: "role-changes/:id/decision", auth: true, handle: async ({ ctx, params, request }) => decideRoleChange(ctx, params.id!, await readJson(request, z.strictObject({ approve: z.boolean(), note: z.string().max(300).optional() }))) },
  { method: "POST", path: "role-changes/:id/cancel", auth: true, handle: async ({ ctx, params }) => { await cancelRoleChange(ctx, params.id!); return { cancelled: true }; } },
  { method: "POST", path: "team/:id/mfa-reset", auth: true, permission: "org.manage", handle: async ({ ctx, params }) => { await resetMemberMfa(ctx, params.id!); return { reset: true }; } },
  { method: "DELETE", path: "team/:id", auth: true, permission: "org.manage", handle: async ({ ctx, params, url }) => { const handOverTo = parse(z.uuid().optional(), url.searchParams.get("handOverTo") ?? undefined); return { removed: true, ...(await removeMember(ctx, params.id!, handOverTo)) }; } },
  { method: "GET", path: "invites", auth: true, permission: "team.invite", handle: async ({ ctx }) => listInvites(ctx) },
  { method: "POST", path: "invites", auth: true, permission: "team.invite", handle: async ({ ctx, request, url }) => createInvite(ctx, await readJson(request, z.strictObject({ email: z.email().max(200), role })), url.origin) },
  { method: "DELETE", path: "invites/:id", auth: true, permission: "team.invite", handle: async ({ ctx, params }) => { await revokeInvite(ctx, params.id!); return { revoked: true }; } },
  { method: "GET", path: "invites/describe", auth: false, handle: async ({ url, ipHash }) => { await enforce(`invite-view:${ipHash}`, 30, 600); return describeInvite(parse(z.string().min(20).max(100), url.searchParams.get("token") ?? "")); } },
  { method: "POST", path: "invites/accept", auth: true, handle: async ({ ctx, request }) => acceptInvite(ctx, (await readJson(request, z.strictObject({ token: z.string().min(20).max(100) }))).token) },

  { method: "GET", path: "tokens", auth: true, handle: async ({ ctx }) => listAccessTokens(ctx) },
  { method: "POST", path: "tokens", auth: true, handle: async ({ ctx, request }) => createAccessToken(ctx, await readJson(request, z.strictObject({ name: text(60), scope: z.enum(["read", "read_write"]), days: z.number().int().min(1).max(90) }))) },
  { method: "DELETE", path: "tokens/:id", auth: true, handle: async ({ ctx, params }) => { await revokeAccessToken(ctx, params.id!); return { revoked: true }; } },

  { method: "GET", path: "calendar", auth: true, handle: async ({ ctx }) => calendarStatus(ctx) },
  { method: "DELETE", path: "calendar", auth: true, handle: async ({ ctx }) => { await disconnectCalendar(ctx); return { disconnected: true }; } },

  { method: "POST", path: "copilot", auth: true, permission: "crm.read", handle: async ({ ctx, request }) => { await enforce(`copilot:${ctx.sessionId}`, 30, 600); const b = await readJson(request, z.strictObject({ messages: z.array(z.strictObject({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(4000) })).min(1).max(12), mode: mode.default("demo") }), 60_000); return askCopilot(ctx, b.messages, b.mode); } },
  { method: "GET", path: "clients", auth: true, permission: "crm.read", handle: async ({ ctx, url }) => listClients(ctx, parse(z.string().max(100).optional(), url.searchParams.get("search") ?? undefined)) },
  { method: "GET", path: "clients/:id", auth: true, permission: "crm.read", handle: async ({ ctx, params }) => clientMap(ctx, params.id!) },
  { method: "GET", path: "runs/:id", auth: true, permission: "crm.read", handle: async ({ ctx, params }) => latestRun(ctx, params.id!) },

  { method: "POST", path: "contact", auth: false, handle: async ({ request, ipHash }) => sendContactMessage(await readJson(request, z.strictObject({ name: text(80), email: z.email().max(200), message: text(2000), website: z.string().max(200).optional() }), 10_000), ipHash) },
  { method: "POST", path: "workspace/showcase", auth: true, permission: "transcript.process", handle: async ({ ctx }) => loadShowcase(ctx) },
  { method: "POST", path: "workspace/samples", auth: true, permission: "transcript.process", handle: async ({ ctx }) => loadSamples(ctx) },

  { method: "GET", path: "organizations/members", auth: true, handle: async ({ ctx }) => listMembers(ctx) },
  { method: "POST", path: "organizations/members", auth: true, permission: "org.manage", handle: async ({ ctx, request }) => addMember(ctx, await readJson(request, z.strictObject({ displayName: text(80), role, ...credentials }))) },

  { method: "GET", path: "accounts", auth: true, permission: "crm.read", handle: async ({ ctx, url }) => withTenant(ctx.orgId, (q) => listAccounts(q, { search: url.searchParams.get("search") ?? undefined })) },
  { method: "GET", path: "contacts", auth: true, permission: "crm.read", handle: async ({ ctx, url }) => withTenant(ctx.orgId, (q) => listContacts(q, { search: url.searchParams.get("search") ?? undefined })) },
  { method: "GET", path: "deals", auth: true, permission: "crm.read", handle: async ({ ctx, url }) => { const p = parse(page.extend({ search: z.string().max(100).optional(), stage: z.string().max(30).optional() }), query(url)); return withTenant(ctx.orgId, (q) => listDeals(q, p)); } },
  { method: "GET", path: "deals/:id", auth: true, permission: "crm.read", handle: async ({ ctx, params }) => withTenant(ctx.orgId, async (q) => { const deal = await findDeal(q, params.id!); if (!deal) throw new AppError("not_found", "Deal not found."); return { deal, activities: await listActivities(q, deal.id), history: await listHistory(q, deal.id) }; }) },
  { method: "POST", path: "deals", auth: true, permission: "transcript.process", handle: async ({ ctx, request }) => createRecord(ctx, await readJson(request, z.strictObject({ accountName: text(120), dealName: text(120), contactName: z.string().trim().max(80).optional() }))) },

  {
    method: "POST", path: "transcripts/file", auth: true, permission: "transcript.process",
    handle: async ({ request, ctx }) => {
      await enforce(`upload:${ctx.sessionId}`, 20, 600);
      const max = config().MAX_UPLOAD_BYTES;
      if (Number(request.headers.get("content-length") ?? 0) > max + 100_000) throw new AppError("payload_too_large", "The file is too large.");
      const form = await request.formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof File)) throw new AppError("bad_request", "Attach a file in the “file” field.");
      return extractFile(file.name, new Uint8Array(await file.arrayBuffer()), max);
    },
  },
  {
    method: "POST", path: "transcripts/audio", auth: true, permission: "transcript.process",
    handle: async ({ request, ctx }) => {
      await enforce(`audio:${ctx.sessionId}`, 6, 3600);
      const max = config().MAX_AUDIO_BYTES;
      if (Number(request.headers.get("content-length") ?? 0) > max + 100_000) throw new AppError("payload_too_large", `Recordings can be up to ${Math.floor(max / 1_000_000)} MB.`);
      const form = await request.formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof File)) throw new AppError("bad_request", "Attach the recording in the “file” field.");
      const language = form?.get("language");
      return transcribeAudio(ctx, file.name, new Uint8Array(await file.arrayBuffer()), typeof language === "string" && /^[a-z]{2}$/.test(language) ? language : undefined);
    },
  },
  {
    method: "POST", path: "transcripts/preview", auth: true, permission: "transcript.process",
    handle: async ({ ctx, request }) => {
      // No deal yet when the call was with a new company: its name still helps read who is the customer.
      const body = await readJson(request, transcriptSchema.pick({ format: true, text: true, speakerSides: true }).extend({ dealId: z.uuid().optional(), accountName: z.string().trim().max(120).optional() }));
      const { deal, parsed, flags } = await parseForDeal(ctx, body);
      // A title from what was talked about, offered in the form; the person can change it.
      return { segments: parsed.segments, warnings: parsed.warnings, charCount: parsed.charCount, flags, suggestedTitle: suggestTitle(parsed.segments, deal?.accountName ?? body.accountName) };
    },
  },
  { method: "POST", path: "debrief", auth: true, permission: "transcript.process", handle: async ({ ctx, request }) => { await enforce(`debrief:${ctx.sessionId}`, 10, 600); return processTranscript(ctx, await readJson(request, transcriptSchema)); } },

  { method: "GET", path: "meetings", auth: true, handle: async ({ ctx, url }) => listMeetings(ctx, parse(page, query(url))) },
  { method: "GET", path: "meetings/:id", auth: true, handle: async ({ ctx, params }) => getMeeting(ctx, params.id!) },
  { method: "DELETE", path: "meetings/:id", auth: true, permission: "data.delete", handle: async ({ ctx, params }) => deleteMeeting(ctx, params.id!) },
  { method: "PUT", path: "meetings/:id/email", auth: true, handle: async ({ ctx, params, request }) => updateFollowUpEmail(ctx, params.id!, await readJson(request, z.strictObject({ subject: text(200), body: text(6000) }))) },
  { method: "POST", path: "meetings/:id/follow-up/log", auth: true, permission: "transcript.process", handle: async ({ ctx, params, request }) => logFollowUp(ctx, params.id!, (await readJson(request, z.strictObject({ channel: z.enum(["email", "message"]) }))).channel) },
  { method: "GET", path: "evidence/:id", auth: true, handle: async ({ ctx, params }) => (await getMeeting(ctx, params.id!)).evidence },

  { method: "GET", path: "proposals", auth: true, handle: async ({ ctx, url }) => listProposals(ctx, parse(page.extend({ status: z.string().max(20).optional() }), query(url))) },
  { method: "GET", path: "proposals/:id", auth: true, handle: async ({ ctx, params }) => ({ proposal: await getProposal(ctx, params.id!), violations: await checkProposal(ctx, params.id!) }) },
  { method: "PATCH", path: "proposals/:id", auth: true, permission: "proposal.edit", handle: async ({ ctx, params, request }) => { const b = await readJson(request, z.strictObject({ revision: z.number().int().positive(), changes: z.array(z.strictObject({ id: z.uuid(), proposedValue: z.string().max(2000).optional(), included: z.boolean().optional() })).min(1).max(20) })); return editProposal(ctx, params.id!, b.revision, b.changes); } },

  { method: "POST", path: "approvals/:id/confirmation", auth: true, permission: "proposal.approve", handle: async ({ ctx, params }) => requestConfirmation(ctx, params.id!) },
  { method: "POST", path: "approvals/:id/approve", auth: true, permission: "proposal.approve", handle: async ({ ctx, params, request }) => approveProposal(ctx, params.id!, await readJson(request, z.strictObject({ code: z.string().min(1).max(12), confirm: z.literal(true), note: z.string().max(500).optional() }))) },
  { method: "POST", path: "approvals/:id/reject", auth: true, permission: "proposal.approve", handle: async ({ ctx, params, request }) => rejectProposal(ctx, params.id!, (await readJson(request, z.strictObject({ note: z.string().max(500).optional() }))).note) },

  { method: "GET", path: "crm/integrations", auth: true, permission: "crm.read", handle: async () => ({ active: { provider: "simulated", status: "connected" }, external: EXTERNAL_INTEGRATIONS }) },
  { method: "GET", path: "risks", auth: true, handle: async ({ ctx }) => (await dealHealth(ctx)).map((h) => ({ dealId: h.deal.id, deal: h.deal.name, score: h.score, band: h.band, risks: h.risks })) },
  { method: "GET", path: "actions", auth: true, handle: async ({ ctx }) => (await dealHealth(ctx)).map((h) => ({ dealId: h.deal.id, deal: h.deal.name, actions: h.actions })) },
  { method: "GET", path: "reports/slip", auth: true, permission: "pipeline.oversee", handle: async ({ ctx, url }) => { const w = url.searchParams.get("window"); return slipReport(ctx, w === "all" ? null : parse(z.coerce.number().int().min(1).max(365), w ?? "90")); } },
  { method: "GET", path: "reliability", auth: true, permission: "pipeline.oversee", handle: async ({ ctx }) => reliabilityReport(ctx) },
  { method: "GET", path: "audit", auth: true, permission: "pipeline.oversee", handle: async ({ ctx, url }) => listAudit(ctx, parse(page.extend({ action: z.string().max(60).optional() }), query(url))) },
  { method: "GET", path: "audit/verify", auth: true, permission: "pipeline.oversee", handle: async ({ ctx }) => verifyAuditChain(ctx) },
  { method: "GET", path: "usage", auth: true, handle: async () => aiStatus() },

  { method: "POST", path: "prep", auth: true, handle: async ({ ctx, request }) => { await enforce(`prep:${ctx.sessionId}`, 15, 600); const b = await readJson(request, z.strictObject({ dealId: z.uuid(), mode: mode.default("demo") })); return generateBrief(ctx, b.dealId, b.mode); } },
  { method: "GET", path: "plans", auth: true, permission: "crm.read", handle: async ({ ctx, url }) => listPlans(ctx, { dealId: parse(z.uuid().optional(), url.searchParams.get("dealId") ?? undefined), accountId: parse(z.uuid().optional(), url.searchParams.get("accountId") ?? undefined) }) },
  { method: "PATCH", path: "accounts/:id", auth: true, permission: "transcript.process", handle: async ({ ctx, params, request }) => setAccountFacts(ctx, params.id!, await readJson(request, z.strictObject({ industry: z.string().max(80).optional(), region: z.string().max(80).optional() }))) },
  { method: "POST", path: "companies", auth: true, permission: "transcript.process", handle: async ({ ctx, request }) => { const b = await readJson(request, newCompany.extend({ confirm: z.boolean().optional(), people: z.array(z.strictObject({ name: text(80), role: z.string().trim().max(120).optional() })).max(20).optional() })); const { confirm, people, ...company } = b; return createCompany(ctx, company, confirm, people); } },
  { method: "GET", path: "accounts/similar", auth: true, permission: "crm.read", handle: async ({ ctx, url }) => similarAccounts(ctx, parse(z.string().trim().min(2).max(120), url.searchParams.get("name") ?? "")) },
  { method: "POST", path: "plans", auth: true, permission: "transcript.process", handle: async ({ ctx, request }) => createPlan(ctx, await readJson(request, planSchema)) },
  { method: "GET", path: "plans/:id", auth: true, permission: "crm.read", handle: async ({ ctx, params }) => getPlan(ctx, params.id!) },
  { method: "POST", path: "plans/:id/prepare", auth: true, permission: "crm.read", handle: async ({ ctx, params, request }) => { await enforce(`prep:${ctx.sessionId}`, 15, 600); return preparePlan(ctx, params.id!, (await readJson(request, z.strictObject({ mode: mode.default("demo") }))).mode); } },
  { method: "PATCH", path: "plans/:id", auth: true, permission: "transcript.process", handle: async ({ ctx, params, request }) => updatePlan(ctx, params.id!, await readJson(request, planUpdateSchema)) },
  { method: "GET", path: "plans/:id/booking", auth: true, permission: "crm.read", handle: async ({ ctx, params }) => ({ check: bookingCheck(await getPlan(ctx, params.id!)), calendar: await calendarStatus(ctx) }) },
  { method: "POST", path: "plans/:id/book", auth: true, permission: "transcript.process", handle: async ({ ctx, params, request }) => { await enforce(`book:${ctx.userId}`, 20, 3600); return bookPlan(ctx, params.id!, await readJson(request, z.strictObject({ sendInvites: z.boolean() }))); } },
  { method: "GET", path: "plans/:id/ics", auth: true, permission: "crm.read", handle: async ({ ctx, params }) => planIcs(ctx, params.id!) },
  { method: "POST", path: "plans/:id/cancel", auth: true, permission: "transcript.process", handle: async ({ ctx, params, request }) => ({ cancelled: true, ...(await cancelPlan(ctx, params.id!, await optionalJson(request, z.strictObject({ notifyAttendees: z.boolean().optional(), reason: z.string().max(300).optional() })))) }) },
  { method: "POST", path: "plans/:id/reschedule", auth: true, permission: "transcript.process", handle: async ({ ctx, params, request }) => reschedulePlan(ctx, params.id!, await readJson(request, z.strictObject({ scheduledAt: z.iso.datetime({ offset: true }), durationMinutes: z.number().int().min(5).max(480).optional(), reason: z.string().max(300).optional(), notifyAttendees: z.boolean().optional() }))) },
  { method: "POST", path: "prep/documents", auth: true, permission: "transcript.process", handle: async ({ ctx, request }) => { const b = await readJson(request, z.strictObject({ accountId: z.uuid(), kind: z.enum(["note", "document", "research"]), title: text(120), content: text(4000), mode: mode.default("demo") })); const { mode: m, ...doc } = b; return addDocument(ctx, doc, m); } },

  { method: "GET", path: "tools", auth: true, permission: "crm.read", handle: async () => describeTools() },
  { method: "POST", path: "tools/:name", auth: true, handle: async ({ ctx, params, request }) => invokeTool(ctx, params.name!, await readJson(request, z.record(z.string(), z.unknown()), 10_000)) },
];
