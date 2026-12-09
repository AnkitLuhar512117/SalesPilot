/**
 * Personal access tokens for the MCP server (Claude Code, Cursor, VS Code and other MCP clients).
 * A token acts as the person who made it, in one workspace, with their role, but it can never approve or edit a
 * CRM proposal: that stays a human action in the app. Only a hash is stored; the token is shown once.
 */
import type { Role } from "../domain/types";
import { actor, recordAudit } from "../audit/service";
import type { AuthContext } from "./context";
import { config } from "../config";
import { randomToken, sha256 } from "../crypto";
import { asSystem, withTenant } from "../db/client";
import { AppError } from "../errors";
import { enforce } from "../ratelimit/service";
import { isOwnerEmail } from "./owner";

export const TOKEN_PREFIX = "spk_";

export interface AccessToken { id: string; name: string; prefix: string; scope: "read" | "read_write"; expiresAt: string; lastUsedAt: string | null; createdAt: string; revoked: boolean }

const toToken = (r: Record<string, any>): AccessToken => ({
  id: r.id, name: r.name, prefix: r.prefix, scope: r.scope, expiresAt: new Date(r.expires_at).toISOString(),
  lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null, createdAt: new Date(r.created_at).toISOString(), revoked: Boolean(r.revoked_at),
});

export async function createAccessToken(ctx: AuthContext, input: { name: string; scope: "read" | "read_write"; days: number }): Promise<{ token: string; info: AccessToken }> {
  if (ctx.tokenScope) throw new AppError("forbidden", "An access token can't create other tokens.");
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces can't create access tokens. Create an account first.");
  if (!config().MCP_ENABLED) throw new AppError("conflict", "The MCP server is turned off on this site.");
  await enforce(`pat:${ctx.userId}`, 10, 3600);
  const token = `${TOKEN_PREFIX}${randomToken()}`;
  const days = Math.min(Math.max(Math.round(input.days), 1), 90);
  const row = await asSystem(async (q) => {
    const [{ n }] = await q.query<{ n: number }>("SELECT count(*)::int AS n FROM access_tokens WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()", [ctx.userId]) as [{ n: number }];
    if (n >= 10) throw new AppError("conflict", "You already have 10 active tokens. Revoke one first.");
    const [r] = await q.query<Record<string, any>>(
      `INSERT INTO access_tokens (user_id, organization_id, name, prefix, token_hash, scope, expires_at) VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7)) RETURNING *`,
      [ctx.userId, ctx.orgId, input.name.trim().slice(0, 60), token.slice(0, 10), sha256(token), input.scope, days]);
    return r!;
  });
  await withTenant(ctx.orgId, (q) => recordAudit(q, ctx.orgId, { ...actor(ctx), action: "token.created", entityType: "access_token", entityId: row.id, metadata: { scope: input.scope, days } }));
  return { token, info: toToken(row) };
}

export async function listAccessTokens(ctx: AuthContext): Promise<AccessToken[]> {
  const rows = await asSystem((q) => q.query<Record<string, any>>("SELECT * FROM access_tokens WHERE user_id = $1 AND organization_id = $2 ORDER BY created_at DESC LIMIT 50", [ctx.userId, ctx.orgId]));
  return rows.map(toToken);
}

export async function revokeAccessToken(ctx: AuthContext, id: string): Promise<void> {
  const rows = await asSystem((q) => q.query("UPDATE access_tokens SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id", [id, ctx.userId]));
  if (!rows.length) throw new AppError("not_found", "Token not found.");
  await withTenant(ctx.orgId, (q) => recordAudit(q, ctx.orgId, { ...actor(ctx), action: "token.revoked", entityType: "access_token", entityId: id }));
}

/** Turns a bearer token into the person's context, or null. The person must still belong to the workspace. */
export async function resolveAccessToken(token: string, ipHash: string): Promise<AuthContext | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 120) return null;
  return asSystem(async (q) => {
    const [r] = await q.query<Record<string, any>>(
      `SELECT t.id, t.scope, t.organization_id, t.user_id, u.display_name, u.email, u.email_verified, u.time_zone, m.role_key, o.name AS org_name, o.kind
         FROM access_tokens t JOIN users u ON u.id = t.user_id JOIN organizations o ON o.id = t.organization_id
         JOIN organization_members m ON m.organization_id = t.organization_id AND m.user_id = t.user_id
        WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND t.expires_at > now()`, [sha256(token)]);
    if (!r || r.kind === "demo") return null;
    await q.query("UPDATE access_tokens SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes')", [r.id]);
    return {
      sessionId: `token:${r.id}`, orgId: r.organization_id, orgName: r.org_name, userId: r.user_id, userName: r.display_name, role: r.role_key as Role,
      isDemo: false, isOwner: Boolean(r.email_verified) && isOwnerEmail(r.email), isWorkspaceOwner: false, timeZone: r.time_zone, ipHash, tokenScope: r.scope,
    };
  });
}
