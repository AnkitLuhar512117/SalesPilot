/**
 * Phone authenticator codes (TOTP, RFC 6238: 30-second steps, 6 digits, HMAC-SHA1) for approving CRM updates.
 * Works with Google Authenticator, Microsoft Authenticator, Authy and similar apps. No SMS, so it costs nothing.
 * Secrets are sealed with the app key at rest and a code is accepted at most once.
 *
 * Recovery: ten one-time backup codes are issued each time a phone is set up (stored only as keyed hashes);
 * a person can move to a new phone with a current code or a backup code; and a workspace admin can reset someone
 * else's phone code, which makes them set it up again before they can approve (a reset never lowers protection).
 */
import { createHmac, randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { actor, recordAudit } from "../audit/service";
import { hmac, seal, unseal } from "../crypto";
import { asSystem, type Queryable } from "../db/client";
import { AppError } from "../errors";
import { enforce } from "../ratelimit/service";
import { requirePermission, type AuthContext } from "./context";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const ISSUER = "SalesPilot";
export const BACKUP_CODE_COUNT = 10;

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error("Invalid base32.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

/** The 6-digit code for a base32 secret at a given step. */
export function totpAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  const binary = ((digest[offset]! & 0x7f) << 24) | (digest[offset + 1]! << 16) | (digest[offset + 2]! << 8) | digest[offset + 3]!;
  return String(binary % 1_000_000).padStart(6, "0");
}

/** The step a code matches, allowing one step of clock drift either way, or null. */
export function matchStep(secret: string, code: string, now = Date.now()): number | null {
  const typed = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(typed)) return null;
  const step = currentStep(now);
  for (const candidate of [step, step - 1, step + 1]) if (totpAt(secret, candidate) === typed) return candidate;
  return null;
}

/** Backup codes look like "K7QFM-2XRAD": ten base32 characters (50 random bits), easy to tell from a 6-digit code. */
const backupKey = (code: string) => code.toUpperCase().replace(/[^A-Z2-7]/g, "");
export const looksLikeBackupCode = (code: string) => backupKey(code).length === 10 && !/^\d{6}$/.test(code.replace(/\s/g, ""));
const backupHash = (code: string) => hmac(`mfa-backup:${backupKey(code)}`);

function newBackupCodes(): { codes: string[]; hashes: string[] } {
  const codes = Array.from({ length: BACKUP_CODE_COUNT }, () => {
    const raw = base32Encode(randomBytes(7)).slice(0, 10);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
  return { codes, hashes: codes.map(backupHash) };
}

export interface MfaStatus {
  enabled: boolean;
  enabledAt: string | null;
  required: boolean;
  canRequire: boolean;
  backupCodesLeft: number;
  /** An admin reset this person's phone code; they must set it up again before approving. */
  mustEnroll: boolean;
}

export async function mfaStatus(ctx: AuthContext): Promise<MfaStatus> {
  const [row] = await asSystem((q) => q.query<{ totp_enabled_at: string | null; require_approval_mfa: boolean; backup_left: number; totp_must_enroll: boolean }>(
    `SELECT u.totp_enabled_at, o.require_approval_mfa, cardinality(u.totp_recovery) AS backup_left, u.totp_must_enroll
       FROM users u, organizations o WHERE u.id = $1 AND o.id = $2`, [ctx.userId, ctx.orgId]));
  return {
    enabled: Boolean(row?.totp_enabled_at),
    enabledAt: row?.totp_enabled_at ? new Date(row.totp_enabled_at).toISOString() : null,
    required: Boolean(row?.require_approval_mfa),
    canRequire: !ctx.isDemo && (ctx.role === "admin" || Boolean(ctx.isWorkspaceOwner)),
    backupCodesLeft: row?.totp_enabled_at ? Number(row.backup_left ?? 0) : 0,
    mustEnroll: Boolean(row?.totp_must_enroll),
  };
}

/**
 * Starts setup: a new secret, kept pending until the person proves their app shows the right code.
 * Moving to a new phone (a phone code is already on) first needs a current code or a backup code; until the new
 * phone is confirmed, the old one keeps working.
 */
export async function startMfaSetup(ctx: AuthContext, proof?: string): Promise<{ secret: string; uri: string; qr: string; moving: boolean }> {
  await enforce(`mfa-setup:${ctx.userId}`, 10, 3600);
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces can’t set up a phone code. Sign up to use it.");
  // Rate limits run before the transaction: they use their own, and the embedded database has one connection.
  if (proof) await enforce(`mfa-verify:${ctx.userId}`, 10, 600);
  const secret = base32Encode(randomBytes(20));
  const moving = await asSystem(async (q) => {
    const [row] = await q.query<{ totp_enabled_at: string | null }>("SELECT totp_enabled_at FROM users WHERE id = $1 FOR UPDATE", [ctx.userId]);
    const on = Boolean(row?.totp_enabled_at);
    if (on) {
      if (!proof) throw new AppError("forbidden", "To move to a new phone, first type a code from your current phone or one of your backup codes.");
      const used = await consumeCode(q, ctx.userId, proof);
      if (used === "backup") await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "mfa.backup_code_used", entityType: "user", entityId: ctx.userId, metadata: { for: "new phone" } });
    }
    await q.query("UPDATE users SET totp_pending = $2 WHERE id = $1", [ctx.userId, seal(secret)]);
    return on;
  });
  const label = `${ISSUER}:${encodeURIComponent(ctx.userName)}`;
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${ISSUER}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });
  return { secret: secret.replace(/(.{4})/g, "$1 ").trim(), uri, qr, moving };
}

/** Confirms the new phone with a code it shows. Returns new backup codes, shown once: the old ones stop working. */
export async function confirmMfaSetup(ctx: AuthContext, code: string): Promise<{ enabledAt: string; backupCodes: string[]; moved: boolean }> {
  await enforce(`mfa-verify:${ctx.userId}`, 10, 600);
  return asSystem(async (q) => {
    const [row] = await q.query<{ totp_pending: string | null; totp_enabled_at: string | null }>("SELECT totp_pending, totp_enabled_at FROM users WHERE id = $1 FOR UPDATE", [ctx.userId]);
    if (!row?.totp_pending) throw new AppError("conflict", "Start the setup again: scan a new QR code.");
    const secret = unseal(row.totp_pending);
    const step = matchStep(secret, code);
    if (step === null) throw new AppError("forbidden", "That code doesn’t match. Check the phone’s time is set automatically and type the newest code.");
    const moved = Boolean(row.totp_enabled_at);
    const backup = newBackupCodes();
    const [done] = await q.query<{ totp_enabled_at: string }>(
      `UPDATE users SET totp_secret = $2, totp_pending = NULL, totp_enabled_at = now(), totp_last_step = $3, totp_recovery = $4, totp_must_enroll = false
        WHERE id = $1 RETURNING totp_enabled_at`,
      [ctx.userId, seal(secret), step, backup.hashes]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: moved ? "mfa.moved_to_new_phone" : "mfa.enabled", entityType: "user", entityId: ctx.userId });
    return { enabledAt: new Date(done!.totp_enabled_at).toISOString(), backupCodes: backup.codes, moved };
  });
}

/** New backup codes for someone who used or lost theirs. Needs a current code; the old backup codes stop working. */
export async function renewBackupCodes(ctx: AuthContext, code: string): Promise<{ backupCodes: string[] }> {
  await enforce(`mfa-verify:${ctx.userId}`, 10, 600);
  return asSystem(async (q) => {
    const used = await consumeCode(q, ctx.userId, code);
    const backup = newBackupCodes();
    await q.query("UPDATE users SET totp_recovery = $2 WHERE id = $1", [ctx.userId, backup.hashes]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "mfa.backup_codes_renewed", entityType: "user", entityId: ctx.userId, metadata: { proof: used } });
    return { backupCodes: backup.codes };
  });
}

/** Turning it off needs a current code or a backup code, so someone at an unlocked laptop cannot remove it. */
export async function disableMfa(ctx: AuthContext, code: string): Promise<void> {
  await asSystem(async (q) => {
    const used = await consumeCode(q, ctx.userId, code);
    await q.query("UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_enabled_at = NULL, totp_last_step = NULL, totp_recovery = '{}', totp_must_enroll = false WHERE id = $1", [ctx.userId]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "mfa.disabled", entityType: "user", entityId: ctx.userId, metadata: { proof: used } });
  });
}

/**
 * A workspace admin resets a teammate's phone code (lost phone, no backup codes). The teammate cannot approve
 * anywhere until they set up a phone again, so a reset never lets anyone approve with less protection.
 * You can't reset your own: use a backup code, or ask another admin. An approval already waiting for their phone
 * code can no longer be confirmed, because the code check finds no phone set up.
 */
export async function resetMemberMfa(ctx: AuthContext, userId: string): Promise<void> {
  requirePermission(ctx, "org.manage");
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces can’t change this.");
  if (userId === ctx.userId) throw new AppError("bad_request", "You can’t reset your own phone code. Use one of your backup codes to move to a new phone, or ask another admin.");
  await asSystem(async (q) => {
    const [target] = await q.query<{ display_name: string; totp_enabled_at: string | null }>(
      "SELECT u.display_name, u.totp_enabled_at FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = $1 AND m.user_id = $2 FOR UPDATE OF u", [ctx.orgId, userId]);
    if (!target) throw new AppError("not_found", "That person is not in this workspace.");
    if (!target.totp_enabled_at) throw new AppError("conflict", `${target.display_name} has no phone code to reset.`);
    await q.query("UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_enabled_at = NULL, totp_last_step = NULL, totp_recovery = '{}', totp_must_enroll = true WHERE id = $1", [userId]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "mfa.reset_by_admin", entityType: "user", entityId: userId });
  });
}

export async function setApprovalMfaRequired(ctx: AuthContext, required: boolean): Promise<void> {
  requirePermission(ctx, "org.manage");
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces can’t change this.");
  await asSystem(async (q) => {
    await q.query("UPDATE organizations SET require_approval_mfa = $2 WHERE id = $1", [ctx.orgId, required]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: required ? "org.approval_mfa_required" : "org.approval_mfa_optional", entityType: "organization", entityId: ctx.orgId });
  });
}

/** How this person confirms approvals: their authenticator if they have one; otherwise a code on screen, unless the workspace requires one or an admin reset theirs. */
export async function approvalMethod(ctx: AuthContext): Promise<"authenticator" | "screen"> {
  const status = await mfaStatus(ctx);
  if (status.enabled) return "authenticator";
  if (ctx.isDemo) return "screen";
  if (status.mustEnroll) throw new AppError("forbidden", "Your phone code was reset by a workspace admin. Set it up again in Settings → Approval security, then approve.");
  if (status.required) throw new AppError("forbidden", "This workspace requires an authenticator app for approvals. Set it up in Settings → Approval security, then approve.");
  return "screen";
}

/**
 * Checks a 6-digit code from the phone, or a backup code, and makes sure it can't be used again: the code's
 * time step is recorded, a backup code is crossed off. Call inside asSystem.
 */
export async function consumeCode(q: Queryable, userId: string, code: string): Promise<"phone" | "backup"> {
  const [row] = await q.query<{ totp_secret: string | null; totp_last_step: string | null; totp_recovery: string[] }>(
    "SELECT totp_secret, totp_last_step, totp_recovery FROM users WHERE id = $1 FOR UPDATE", [userId]);
  if (!row?.totp_secret) throw new AppError("conflict", "No authenticator is set up for this account.");
  if (looksLikeBackupCode(code)) {
    const hash = backupHash(code);
    if (!(row.totp_recovery ?? []).includes(hash)) throw new AppError("forbidden", "That backup code is not valid, or was already used.");
    await q.query("UPDATE users SET totp_recovery = array_remove(totp_recovery, $2) WHERE id = $1", [userId, hash]);
    return "backup";
  }
  const step = matchStep(unseal(row.totp_secret), code);
  if (step === null) throw new AppError("forbidden", "The authenticator code is incorrect or has expired. Type the newest code from the app.");
  if (row.totp_last_step !== null && step <= Number(row.totp_last_step)) throw new AppError("forbidden", "That code was already used. Wait for the next one.");
  await q.query("UPDATE users SET totp_last_step = $2 WHERE id = $1", [userId, step]);
  return "phone";
}

/** For the site operator only (command line): clears a person's phone code by email and makes them set it up again. */
export async function operatorResetMfa(email: string): Promise<{ name: string; workspaces: number } | null> {
  return asSystem(async (q) => {
    const [user] = await q.query<{ id: string; display_name: string }>("SELECT id, display_name FROM users WHERE lower(email) = lower($1) AND NOT is_demo", [email]);
    if (!user) return null;
    await q.query("UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_enabled_at = NULL, totp_last_step = NULL, totp_recovery = '{}', totp_must_enroll = true WHERE id = $1", [user.id]);
    const orgs = await q.query<{ organization_id: string }>("SELECT organization_id FROM organization_members WHERE user_id = $1", [user.id]);
    for (const o of orgs) {
      await recordAudit(q, o.organization_id, { actorId: null, actorName: "Site operator (command line)", actorType: "system", action: "mfa.reset_by_operator", entityType: "user", entityId: user.id });
    }
    return { name: user.display_name, workspaces: orgs.length };
  });
}
