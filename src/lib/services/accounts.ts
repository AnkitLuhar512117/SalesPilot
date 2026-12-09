/** A client's industry and region, set by a person. Guesses are only shown; this is how one becomes part of the CRM. */
import { actor, recordAudit } from "../audit/service";
import { requirePermission, type AuthContext } from "../auth/context";
import { withTenant } from "../db/client";
import { AppError } from "../errors";
import { clip, sanitizeText } from "../guardrails/input-sanitizer";

const clean = (v: string | undefined) => (v === undefined ? undefined : v.trim() ? clip(sanitizeText(v.trim()).text, 80) : null);

/** An empty value clears the field, so the guess shows again. */
export async function setAccountFacts(ctx: AuthContext, accountId: string, input: { industry?: string; region?: string }): Promise<{ ok: true }> {
  requirePermission(ctx, "transcript.process");
  const industry = clean(input.industry);
  const region = clean(input.region);
  return withTenant(ctx.orgId, async (q) => {
    const rows = await q.query(
      `UPDATE accounts SET industry = CASE WHEN $2::boolean THEN $3 ELSE industry END, region = CASE WHEN $4::boolean THEN $5 ELSE region END
        WHERE id = $1 RETURNING id`,
      [accountId, industry !== undefined, industry ?? null, region !== undefined, region ?? null]);
    if (!rows.length) throw new AppError("not_found", "Account not found.");
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "crm.account_updated", entityType: "account", entityId: accountId, metadata: { fields: [industry !== undefined && "industry", region !== undefined && "region"].filter(Boolean) } });
    return { ok: true as const };
  });
}
