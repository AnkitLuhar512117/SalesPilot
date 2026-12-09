/**
 * Owner console data: who has signed up, how the service is used and what people wrote in.
 * It deliberately contains no transcript, evidence or CRM content from other workspaces.
 */
import type { AuthContext } from "../auth/context";
import { asSystem } from "../db/client";
import { AppError } from "../errors";

export async function ownerOverview(ctx: AuthContext) {
  if (!ctx.isOwner) throw new AppError("forbidden", "Only the site owner can open this page.");
  return asSystem(async (q) => {
    const [totals] = await q.query<Record<string, string>>(
      `SELECT (SELECT count(*) FROM users WHERE NOT is_demo) AS people,
              (SELECT count(*) FROM organizations WHERE kind = 'standard') AS workspaces,
              (SELECT count(*) FROM organizations WHERE kind = 'demo' AND expires_at > now()) AS guests,
              (SELECT count(*) FROM transcripts) AS transcripts,
              (SELECT count(*) FROM crm_proposals WHERE status = 'applied') AS applied,
              (SELECT count(*) FROM ai_reservations WHERE created_at > now() - interval '24 hours') AS analyses`,
    );
    const people = await q.query<{ display_name: string; email: string; google: boolean; workspace: string; role_key: string; created_at: string; meetings: string }>(
      `SELECT u.display_name, u.email, u.google_sub IS NOT NULL AS google, o.name AS workspace, m.role_key, u.created_at,
              (SELECT count(*) FROM meetings x WHERE x.organization_id = o.id) AS meetings
         FROM users u JOIN organization_members m ON m.user_id = u.id JOIN organizations o ON o.id = m.organization_id
        WHERE NOT u.is_demo ORDER BY u.created_at DESC LIMIT 200`,
    );
    const messages = await q.query<{ id: string; name: string; email: string; message: string; created_at: string }>(
      "SELECT id, name, email, message, created_at FROM contact_messages ORDER BY created_at DESC LIMIT 100",
    );
    return {
      totals: Object.fromEntries(Object.entries(totals!).map(([k, v]) => [k, Number(v)])),
      people: people.map((p) => ({ name: p.display_name, email: p.email, google: p.google, workspace: p.workspace, role: p.role_key, joined: new Date(p.created_at).toISOString(), meetings: Number(p.meetings) })),
      messages: messages.map((m) => ({ id: m.id, name: m.name, email: m.email, message: m.message, at: new Date(m.created_at).toISOString() })),
    };
  });
}
