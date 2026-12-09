/** Self-hosted session authentication (no third-party service) and isolated public demo workspaces. */
import { randomUUID } from "node:crypto";
import { actor, recordAudit } from "../audit/service";
import { config } from "../config";
import { hashPassword, randomToken, sha256, verifyPassword } from "../crypto";
import { asSystem, withTenant, type Queryable } from "../db/client";
import { listDeals } from "../crm/repository";
import { seedWorkspace } from "../demo/seed";
import type { Role } from "../domain/types";
import { AppError } from "../errors";
import { enforce } from "../ratelimit/service";
import { requirePermission, type AuthContext } from "./context";
import type { GoogleIdentity } from "./google";
import { isOwnerEmail } from "./owner";
import { findInvite, joinByInvite, sendVerificationEmail } from "./team";

const USER_SESSION_HOURS = 12;

export async function createSession(q: Queryable, userId: string, orgId: string, hours: number) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + hours * 3_600_000);
  await q.query("INSERT INTO sessions (token_hash, user_id, organization_id, expires_at) VALUES ($1,$2,$3,$4)", [sha256(token), userId, orgId, expiresAt.toISOString()]);
  return { token, expiresAt };
}

export async function resolveSession(token: string, ipHash: string): Promise<AuthContext | null> {
  if (!token || token.length > 100) return null;
  return asSystem(async (q) => {
    const [r] = await q.query<Record<string, any>>(
      `SELECT s.id, s.organization_id, s.user_id, u.display_name, u.email, u.email_verified, u.time_zone, u.tour_seen_roles, m.role_key, m.is_owner, o.name AS org_name, o.kind
         FROM sessions s JOIN users u ON u.id = s.user_id JOIN organizations o ON o.id = s.organization_id
         JOIN organization_members m ON m.organization_id = s.organization_id AND m.user_id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND (o.expires_at IS NULL OR o.expires_at > now())`,
      [sha256(token)],
    );
    return r
      ? { sessionId: r.id, orgId: r.organization_id, orgName: r.org_name, userId: r.user_id, userName: r.display_name, role: r.role_key as Role, isDemo: r.kind === "demo", isOwner: Boolean(r.email_verified) && isOwnerEmail(r.email), ownerPending: !r.email_verified && r.kind !== "demo" && isOwnerEmail(r.email), isWorkspaceOwner: Boolean(r.is_owner) && r.kind !== "demo", timeZone: r.time_zone, tourSeen: (r.tour_seen_roles ?? []).includes(r.role_key), tourSeenRoles: (r.tour_seen_roles ?? []) as Role[], ipHash }
      : null;
  });
}

async function purgeWithin(q: Queryable, organizationId: string) {
  await q.query("SELECT set_config('app.purge', 'on', true)");
  const users = await q.query<{ user_id: string }>("SELECT user_id FROM organization_members WHERE organization_id = $1", [organizationId]);
  await q.query("DELETE FROM organizations WHERE id = $1", [organizationId]);
  for (const u of users) {
    await q.query("DELETE FROM users WHERE id = $1 AND is_demo AND NOT EXISTS (SELECT 1 FROM organization_members WHERE user_id = $1)", [u.user_id]);
  }
}

/** Retention: expired demo workspaces, expired transcripts, stale sessions and quota records. Runs opportunistically. */
export async function purgeExpired(): Promise<void> {
  await asSystem(async (q) => {
    const expired = await q.query<{ id: string }>("SELECT id FROM organizations WHERE kind = 'demo' AND expires_at < now() LIMIT 25");
    for (const org of expired) await purgeWithin(q, org.id);
    await q.query("DELETE FROM meetings WHERE id IN (SELECT meeting_id FROM transcripts WHERE retention_expires_at < now() LIMIT 100)");
    await q.query("DELETE FROM sessions WHERE expires_at < now()");
    await q.query("DELETE FROM rate_limit_buckets WHERE window_start < now() - interval '2 days'");
    await q.query("DELETE FROM ai_reservations WHERE created_at < now() - interval '7 days'");
  });
}

export async function startDemo(ipHash: string): Promise<{ token: string; expiresAt: Date }> {
  await enforce(`demo-start:${ipHash}`, 20, 3600);
  await purgeExpired();
  const hours = config().DEMO_TTL_HOURS;
  return asSystem(async (q) => {
    const [active] = await q.query<{ n: string }>("SELECT count(*) AS n FROM organizations WHERE kind = 'demo' AND (expires_at IS NULL OR expires_at > now())");
    if (Number(active!.n) >= config().DEMO_MAX_ACTIVE) throw new AppError("rate_limited", "Guest workspaces are full right now. Please try again later.");
    const expiresAt = new Date(Date.now() + hours * 3_600_000).toISOString();
    const [org] = await q.query<{ id: string }>("INSERT INTO organizations (name, kind, expires_at) VALUES ('Guest workspace','demo',$1) RETURNING id", [expiresAt]);
    const [user] = await q.query<{ id: string }>("INSERT INTO users (email, display_name, is_demo) VALUES ($1,'Guest',true) RETURNING id", [`demo-${randomUUID()}@demo.invalid`]);
    await q.query("INSERT INTO organization_members (organization_id, user_id, role_key) VALUES ($1,$2,'manager')", [org!.id, user!.id]);
    await q.query("INSERT INTO demo_sessions (organization_id, user_id, ip_hash, expires_at) VALUES ($1,$2,$3,$4)", [org!.id, user!.id, ipHash, expiresAt]);
    await seedWorkspace(q, org!.id, user!.id);
    await recordAudit(q, org!.id, { actorId: user!.id, actorName: "Guest", actorType: "user", action: "demo.workspace_created", entityType: "organization", entityId: org!.id, metadata: { synthetic: true } });
    return createSession(q, user!.id, org!.id, hours);
  });
}

async function createOrganization(q: Queryable, orgName: string, user: { email: string; name: string; passwordHash: string | null; verified: boolean; googleSub: string | null }, role: Role = "admin") {
  const [org] = await q.query<{ id: string }>("INSERT INTO organizations (name) VALUES ($1) RETURNING id", [orgName]);
  const [row] = await q.query<{ id: string }>(
    "INSERT INTO users (email, display_name, password_hash, email_verified, google_sub) VALUES ($1,$2,$3,$4,$5) RETURNING id",
    [user.email, user.name, user.passwordHash, user.verified, user.googleSub],
  );
  // The creator owns the workspace (can invite and manage people) and works in the sales role they chose.
  await q.query("INSERT INTO organization_members (organization_id, user_id, role_key, is_owner) VALUES ($1,$2,$3,true)", [org!.id, row!.id, role]);
  await q.query("INSERT INTO crm_connections (organization_id, provider, status) VALUES ($1,'simulated','connected')", [org!.id]);
  await recordAudit(q, org!.id, { actorId: row!.id, actorName: user.name, actorType: "user", action: "auth.organization_registered", entityType: "organization", entityId: org!.id });
  return { orgId: org!.id, userId: row!.id };
}

export interface RegisterInput {
  organizationName?: string;
  displayName: string;
  email: string;
  password: string;
  /** The sales role for a new workspace the person creates. Ignored when joining by invitation. */
  role?: Role;
  inviteToken?: string;
}

export async function register(input: RegisterInput, ipHash: string, origin?: string) {
  const email = input.email.toLowerCase();
  const owner = isOwnerEmail(email);
  await enforce(`register:${ipHash}`, 5, 3600);
  const passwordHash = await hashPassword(input.password);
  if (input.inviteToken) {
    return asSystem(async (q) => {
      const invite = await findInvite(q, input.inviteToken!);
      if (invite.email !== email) throw new AppError("forbidden", "This invitation was sent to a different email address.");
      if ((await q.query("SELECT 1 FROM users WHERE email = $1", [email])).length) throw new AppError("conflict", "You already have an account. Sign in, then open the invitation link again.");
      // Holding the emailed link proves the inbox, so the address counts as verified.
      const [row] = await q.query<{ id: string }>("INSERT INTO users (email, display_name, password_hash, email_verified) VALUES ($1,$2,$3,true) RETURNING id", [email, input.displayName, passwordHash]);
      await joinByInvite(q, invite, row!.id, input.displayName);
      return createSession(q, row!.id, invite.organizationId, USER_SESSION_HOURS);
    });
  }
  // The site owner's address signs up like any other. Owner rights (the owner console) only count once the address
  // is proven: the emailed confirmation link, a password reset link, or Google sign-in. Until then it is an
  // ordinary account, so typing someone else's address grants nothing.
  if (!owner && !config().ALLOW_SIGNUP) throw new AppError("forbidden", "Account registration is closed.");
  if (!input.organizationName?.trim()) throw new AppError("bad_request", "Give your workspace a name.");
  const session = await asSystem(async (q) => {
    if ((await q.query("SELECT 1 FROM users WHERE email = $1", [email])).length) throw new AppError("conflict", "That email cannot be registered.");
    const created = await createOrganization(q, input.organizationName!.trim(), { email, name: input.displayName, passwordHash, verified: false, googleSub: null }, input.role ?? "admin");
    return { ...(await createSession(q, created.userId, created.orgId, USER_SESSION_HOURS)), userId: created.userId };
  });
  await sendVerificationEmail(session.userId, origin).catch(() => undefined);
  return { token: session.token, expiresAt: session.expiresAt };
}

export interface GoogleOptions {
  /** Joins the workspace that sent this invitation instead of creating one. */
  inviteToken?: string;
  /** A first-time person's choices from the welcome page. Without it, a first sign-in creates an admin workspace. */
  newWorkspace?: { organizationName: string; role: Role };
}

/** True when this Google identity already has an account (so no onboarding is needed). */
export async function googleAccountExists(identity: GoogleIdentity): Promise<boolean> {
  return asSystem(async (q) => (await q.query("SELECT 1 FROM users WHERE (google_sub = $1 OR email = $2) AND NOT is_demo", [identity.sub, identity.email])).length > 0);
}

/** Signs in a person Google has verified, creating their workspace (or joining an invited one) on first visit. */
export async function signInWithGoogle(identity: GoogleIdentity, ipHash: string, options: GoogleOptions = {}) {
  await enforce(`google:${ipHash}`, 20, 900);
  return asSystem(async (q) => {
    const invite = options.inviteToken ? await findInvite(q, options.inviteToken) : null;
    if (invite && invite.email !== identity.email) throw new AppError("forbidden", "This invitation was sent to a different email address.");
    const [user] = await q.query<{ id: string; email_verified: boolean; display_name: string }>(
      "SELECT id, email_verified, display_name FROM users WHERE (google_sub = $1 OR email = $2) AND NOT is_demo ORDER BY (google_sub = $1) DESC NULLS LAST LIMIT 1",
      [identity.sub, identity.email],
    );
    if (!user) {
      if (invite) {
        const [row] = await q.query<{ id: string }>("INSERT INTO users (email, display_name, email_verified, google_sub) VALUES ($1,$2,true,$3) RETURNING id", [identity.email, identity.name, identity.sub]);
        await joinByInvite(q, invite, row!.id, identity.name);
        return createSession(q, row!.id, invite.organizationId, USER_SESSION_HOURS);
      }
      if (!config().ALLOW_SIGNUP && !isOwnerEmail(identity.email)) throw new AppError("forbidden", "Account registration is closed.");
      const choice = options.newWorkspace;
      const created = await createOrganization(q, choice?.organizationName.trim() || `${identity.name.split(" ")[0]}’s workspace`,
        { email: identity.email, name: identity.name, passwordHash: null, verified: true, googleSub: identity.sub }, choice?.role ?? "admin");
      return createSession(q, created.userId, created.orgId, USER_SESSION_HOURS);
    }
    if (!user.email_verified) {
      // An unverified account inside a team may have been created by anyone who typed this address.
      // Linking it would drop the real owner of the address into a workspace they never chose.
      const shared = await q.query(
        "SELECT 1 FROM organization_members mine JOIN organization_members other ON other.organization_id = mine.organization_id AND other.user_id <> mine.user_id WHERE mine.user_id = $1 LIMIT 1",
        [user.id],
      );
      if (shared.length) throw new AppError("conflict", "This email was added to a team and has not been verified.");
      // Someone may have registered this address with a password without owning it: revoke that access.
      await q.query("UPDATE users SET password_hash = NULL WHERE id = $1", [user.id]);
      await q.query("DELETE FROM sessions WHERE user_id = $1", [user.id]);
    }
    await q.query("UPDATE users SET email_verified = true, google_sub = $2 WHERE id = $1", [user.id, identity.sub]);
    if (invite) {
      await joinByInvite(q, invite, user.id, user.display_name);
      return createSession(q, user.id, invite.organizationId, USER_SESSION_HOURS);
    }
    const [member] = await q.query<{ organization_id: string }>("SELECT organization_id FROM organization_members WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1", [user.id]);
    if (!member) throw new AppError("forbidden", "This account no longer belongs to a workspace.");
    await recordAudit(q, member.organization_id, { actorId: user.id, actorName: user.display_name, actorType: "user", action: "auth.google_login", entityType: "user", entityId: user.id });
    return createSession(q, user.id, member.organization_id, USER_SESSION_HOURS);
  });
}

/** Adds the fictional sample companies to an empty workspace. */
export async function loadSamples(ctx: AuthContext) {
  requirePermission(ctx, "transcript.process");
  await withTenant(ctx.orgId, async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`samples:${ctx.orgId}`]);
    if ((await listDeals(q)).length) throw new AppError("conflict", "Sample data can only be added to an empty workspace.");
    await seedWorkspace(q, ctx.orgId, ctx.userId);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "crm.samples_added", entityType: "organization", entityId: ctx.orgId });
  });
}

let dummyHash: Promise<string> | undefined;

export async function login(input: { email: string; password: string }, ipHash: string) {
  const email = input.email.toLowerCase();
  await enforce(`login-ip:${ipHash}`, 20, 900);
  await enforce(`login-email:${sha256(email)}`, 10, 900);
  const user = await asSystem(async (q) =>
    (await q.query<{ id: string; password_hash: string | null; organization_id: string; display_name: string }>(
      `SELECT u.id, u.password_hash, u.display_name, m.organization_id FROM users u JOIN organization_members m ON m.user_id = u.id
        WHERE u.email = $1 AND NOT u.is_demo ORDER BY m.created_at DESC LIMIT 1`, [email]))[0],
  );
  // Hash even for unknown users so response time does not reveal which emails exist.
  const valid = await verifyPassword(input.password, user?.password_hash ?? (await (dummyHash ??= hashPassword(randomToken()))));
  if (!user || !valid) throw new AppError("unauthenticated", "Email or password is incorrect.");
  return asSystem(async (q) => {
    await recordAudit(q, user.organization_id, { actorId: user.id, actorName: user.display_name, actorType: "user", action: "auth.login", entityType: "user", entityId: user.id });
    return createSession(q, user.id, user.organization_id, USER_SESSION_HOURS);
  });
}

export async function logout(token: string): Promise<void> {
  await asSystem((q) => q.query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]));
}

export async function deleteDemoWorkspace(ctx: AuthContext): Promise<void> {
  if (!ctx.isDemo) throw new AppError("forbidden", "Only guest workspaces can be deleted this way.");
  await asSystem((q) => purgeWithin(q, ctx.orgId));
}

/**
 * Starts this visitor over with a fresh copy of the sample data. Every visitor has their own guest workspace, so this
 * never touches anyone else's. The new workspace is made first, so a failure leaves the current one as it was.
 */
export async function resetDemoWorkspace(ctx: AuthContext, ipHash: string): Promise<{ token: string; expiresAt: Date }> {
  if (!ctx.isDemo) throw new AppError("forbidden", "Only guest workspaces can be started over.");
  const fresh = await startDemo(ipHash);
  await asSystem((q) => purgeWithin(q, ctx.orgId));
  return fresh;
}

/** Demo visitors can switch role to see authorization being enforced. */
export async function setDemoRole(ctx: AuthContext, role: Role): Promise<void> {
  if (!ctx.isDemo) throw new AppError("forbidden", "Roles can only be switched in a guest workspace.");
  await asSystem(async (q) => {
    await q.query("UPDATE organization_members SET role_key = $3 WHERE organization_id = $1 AND user_id = $2", [ctx.orgId, ctx.userId, role]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "demo.role_changed", entityType: "user", entityId: ctx.userId, metadata: { role } });
  });
}

export async function addMember(ctx: AuthContext, input: { displayName: string; email: string; password: string; role: Role }) {
  requirePermission(ctx, "org.manage");
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces cannot add members.");
  const passwordHash = await hashPassword(input.password);
  await asSystem(async (q) => {
    const email = input.email.toLowerCase();
    if (isOwnerEmail(email)) throw new AppError("conflict", "That email cannot be added.");
    if ((await q.query("SELECT 1 FROM users WHERE email = $1", [email])).length) throw new AppError("conflict", "That email cannot be added.");
    const [user] = await q.query<{ id: string }>("INSERT INTO users (email, display_name, password_hash) VALUES ($1,$2,$3) RETURNING id", [email, input.displayName, passwordHash]);
    await q.query("INSERT INTO organization_members (organization_id, user_id, role_key) VALUES ($1,$2,$3)", [ctx.orgId, user!.id, input.role]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "org.member_added", entityType: "user", entityId: user!.id, metadata: { role: input.role } });
  });
}

export async function listMembers(ctx: AuthContext) {
  requirePermission(ctx, "crm.read");
  return asSystem((q) =>
    q.query<{ display_name: string; role_key: Role; email: string }>(
      `SELECT u.display_name, m.role_key, CASE WHEN u.is_demo THEN 'demo visitor' ELSE u.email END AS email
         FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = $1 ORDER BY u.display_name`, [ctx.orgId]),
  );
}

export async function createRecord(ctx: AuthContext, input: { accountName: string; dealName: string; contactName?: string }) {
  requirePermission(ctx, "transcript.process");
  return withTenant(ctx.orgId, async (q) => {
    const [account] = await q.query<{ id: string }>("INSERT INTO accounts (organization_id, name) VALUES ($1,$2) RETURNING id", [ctx.orgId, input.accountName]);
    if (input.contactName) await q.query("INSERT INTO contacts (organization_id, account_id, full_name) VALUES ($1,$2,$3)", [ctx.orgId, account!.id, input.contactName]);
    const [deal] = await q.query<{ id: string }>("INSERT INTO deals (organization_id, account_id, name, stage_key, owner_name) VALUES ($1,$2,$3,'discovery',$4) RETURNING id", [ctx.orgId, account!.id, input.dealName, ctx.userName]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "crm.deal_created", entityType: "deal", entityId: deal!.id });
    return { dealId: deal!.id };
  });
}
