/**
 * ToolPermissionRegistry: an allow-listed, read-only tool interface (inspired by MCP, not an MCP implementation).
 * There are deliberately no write or approval tools, and this module imports none.
 */
import { z } from "zod";
import { listAudit } from "../audit/service";
import { requirePermission, type AuthContext, type Permission } from "../auth/context";
import { withTenant } from "../db/client";
import { listAccounts, listContacts, listDeals } from "../crm/repository";
import { AppError } from "../errors";
import { dealHealth } from "../intelligence/service";
import { reliabilityReport } from "../intelligence/reliability";
import { getMeeting, getProposal, listMeetings, listProposals } from "../services/meetings";

interface Tool<A> {
  name: string;
  description: string;
  permission: Permission;
  input: z.ZodType<A>;
  run: (ctx: AuthContext, args: A) => Promise<unknown>;
}

const tool = <A>(t: Tool<A>) => t as Tool<unknown>;
const search = z.strictObject({ search: z.string().max(100).optional() });
const byMeeting = z.strictObject({ meetingId: z.uuid() });
const none = z.strictObject({});
const read = "crm.read" as const;

export const TOOLS = [
  tool({ name: "search_accounts", description: "Search accounts by name.", permission: read, input: search, run: (c, a) => withTenant(c.orgId, (q) => listAccounts(q, a)) }),
  tool({ name: "search_contacts", description: "Search contacts by name or account.", permission: read, input: search, run: (c, a) => withTenant(c.orgId, (q) => listContacts(q, a)) }),
  tool({ name: "search_deals", description: "Search deals by name or account.", permission: read, input: search, run: (c, a) => withTenant(c.orgId, (q) => listDeals(q, a)) }),
  tool({ name: "list_meetings", description: "List processed meetings.", permission: read, input: none, run: (c) => listMeetings(c) }),
  tool({ name: "read_transcript", description: "Read the transcript segments of a meeting.", permission: read, input: byMeeting, run: async (c, a) => (await getMeeting(c, a.meetingId)).segments }),
  tool({ name: "read_summary", description: "Read the summary and evidence of a meeting.", permission: read, input: byMeeting, run: async (c, a) => { const m = await getMeeting(c, a.meetingId); return { engine: m.engine, summary: m.summary, evidence: m.evidence }; } }),
  tool({ name: "list_proposals", description: "List CRM proposals and their approval status.", permission: read, input: none, run: (c) => listProposals(c) }),
  tool({ name: "read_proposal", description: "Read one proposal, including approval status.", permission: read, input: z.strictObject({ proposalId: z.uuid() }), run: (c, a) => getProposal(c, a.proposalId) }),
  tool({ name: "read_audit_history", description: "Read recent audit events.", permission: read, input: none, run: (c) => listAudit(c, { limit: 50 }) }),
  tool({ name: "read_risk_report", description: "Deterministic deal risks and next-best actions.", permission: read, input: z.strictObject({ dealId: z.uuid().optional() }), run: (c, a) => dealHealth(c, a.dealId) }),
  tool({ name: "read_reliability_metrics", description: "CRM reliability metrics.", permission: read, input: none, run: (c) => reliabilityReport(c) }),
];

export const describeTools = () => TOOLS.map((t) => ({ name: t.name, description: t.description, readOnly: true, inputSchema: z.toJSONSchema(t.input) }));

export async function invokeTool(ctx: AuthContext, name: string, args: unknown): Promise<unknown> {
  const found = TOOLS.find((t) => t.name === name);
  if (!found) throw new AppError("not_found", "Unknown tool. Only the listed read-only tools can be invoked.");
  requirePermission(ctx, found.permission);
  const parsed = found.input.safeParse(args ?? {});
  if (!parsed.success) throw new AppError("bad_request", "Invalid tool arguments.", parsed.error.issues.map((i) => i.message));
  return found.run(ctx, parsed.data);
}
