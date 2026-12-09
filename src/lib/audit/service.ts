/** AuditService: append-only, hash-chained per organization so tampering is detectable. */
import type { AuthContext } from "../auth/context";
import { canonicalJson, sha256 } from "../crypto";
import { withTenant, type Queryable } from "../db/client";

export interface AuditInput {
  actorId: string | null;
  actorName: string;
  actorType: "user" | "system" | "ai" | "demo_engine";
  action: string;
  entityType: string;
  entityId: string | null;
  /** Identifiers and outcomes only; never transcript text or secrets. */
  metadata?: Record<string, unknown>;
}

export const actor = (ctx: AuthContext) => ({ actorId: ctx.userId, actorName: ctx.userName, actorType: "user" as const });

const GENESIS = "0".repeat(64);

function digest(prev: string, seq: number, e: AuditInput, at: string): string {
  return sha256(canonicalJson([prev, seq, e.actorId, e.actorName, e.actorType, e.action, e.entityType, e.entityId, e.metadata ?? {}, at]));
}

export async function recordAudit(q: Queryable, organizationId: string, event: AuditInput): Promise<void> {
  await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`audit:${organizationId}`]);
  const [last] = await q.query<{ seq: string; hash: string }>(
    "SELECT seq, hash FROM audit_events WHERE organization_id = $1 ORDER BY seq DESC LIMIT 1",
    [organizationId],
  );
  const seq = Number(last?.seq ?? 0) + 1;
  const prev = last?.hash ?? GENESIS;
  const at = new Date().toISOString();
  await q.query(
    `INSERT INTO audit_events (organization_id, seq, actor_id, actor_name, actor_type, action, entity_type, entity_id, metadata, prev_hash, hash, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12)`,
    [organizationId, seq, event.actorId, event.actorName, event.actorType, event.action, event.entityType, event.entityId,
     JSON.stringify(event.metadata ?? {}), prev, digest(prev, seq, event, at), at],
  );
}

export interface AuditEvent {
  seq: number;
  actorName: string;
  actorType: AuditInput["actorType"];
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  hash: string;
}

type Row = Record<string, unknown>;
const toEvent = (r: Row): AuditEvent => ({
  seq: Number(r.seq),
  actorName: r.actor_name as string,
  actorType: r.actor_type as AuditInput["actorType"],
  action: r.action as string,
  entityType: r.entity_type as string,
  entityId: r.entity_id as string | null,
  metadata: r.metadata as Record<string, unknown>,
  createdAt: new Date(r.created_at as string).toISOString(),
  hash: r.hash as string,
});

export async function listAudit(
  ctx: AuthContext,
  options: { limit?: number; offset?: number; action?: string; entityIds?: string[] } = {},
): Promise<AuditEvent[]> {
  return withTenant(ctx.orgId, async (q) => {
    const rows = await q.query(
      `SELECT * FROM audit_events
        WHERE ($1::text IS NULL OR action LIKE $1 || '%')
          AND ($2::text[] IS NULL OR entity_id = ANY($2::text[]))
        ORDER BY seq DESC LIMIT $3 OFFSET $4`,
      [options.action ?? null, options.entityIds ?? null, Math.min(options.limit ?? 100, 200), options.offset ?? 0],
    );
    return rows.map(toEvent);
  });
}

export async function verifyAuditChain(ctx: AuthContext): Promise<{ valid: boolean; events: number }> {
  return withTenant(ctx.orgId, async (q) => {
    const rows = await q.query<Row>("SELECT * FROM audit_events ORDER BY seq");
    let prev = GENESIS;
    for (const r of rows) {
      const e = toEvent(r);
      const expected = digest(prev, e.seq, {
        actorId: r.actor_id as string | null, actorName: e.actorName, actorType: e.actorType, action: e.action,
        entityType: e.entityType, entityId: e.entityId, metadata: e.metadata,
      }, e.createdAt);
      if (r.prev_hash !== prev || expected !== e.hash) return { valid: false, events: rows.length };
      prev = e.hash;
    }
    return { valid: true, events: rows.length };
  });
}
