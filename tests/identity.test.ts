import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { finishGoogle, startGoogle } from "../src/lib/auth/google";
import { addMember, loadSamples, register, resolveSession, signInWithGoogle, login } from "../src/lib/auth/service";
import { sendContactMessage } from "../src/lib/contact/service";
import { listDeals } from "../src/lib/crm/repository";
import { asSystem, withTenant, type Database } from "../src/lib/db/client";
import { verifyEmail } from "../src/lib/auth/team";
import { captureMailForTests } from "../src/lib/email/mailer";
import { ownerOverview } from "../src/lib/owner/service";
import { closeTestDb, newVisitor, openTestDb, setEnv } from "./helpers";

const OWNER = "owner@example.com";
const SECOND_OWNER = "second.owner@example.com";
let db: Database;
let ip = 0;
const nextIp = () => `identity-${++ip}`;

beforeAll(async () => {
  setEnv({ ADMIN_EMAILS: `${OWNER},${SECOND_OWNER}`, GOOGLE_CLIENT_ID: "client-1", GOOGLE_CLIENT_SECRET: "secret-1", ALLOW_SIGNUP: "true" });
  db = await openTestDb();
});
afterAll(async () => {
  setEnv({ ADMIN_EMAILS: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "" });
  await closeTestDb(db);
});

const account = (email: string) => ({ organizationName: "Org", displayName: "Person", email, password: "a-long-test-password" });
const contextFor = async (session: { token: string }) => (await resolveSession(session.token, "x"))!;

describe("accounts and the site owner", () => {
  it("makes a new account the administrator of its own workspace, but not the site owner", async () => {
    const ctx = await contextFor(await register(account("someone@example.com"), nextIp()));
    expect(ctx.role).toBe("admin");
    expect(ctx.isOwner).toBe(false);
    await expect(ownerOverview(ctx)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("lets the owner address sign up without a code, but grants owner rights only once the address is confirmed", async () => {
    const outbox = captureMailForTests();
    const session = await register(account(SECOND_OWNER), nextIp());
    const before = await contextFor(session);
    expect(before).toMatchObject({ isOwner: false, ownerPending: true });
    await expect(ownerOverview(before)).rejects.toMatchObject({ code: "forbidden" });
    // The confirmation email holds the only way in.
    const mail = outbox.find((m) => m.to === SECOND_OWNER)!;
    expect(mail.subject).toMatch(/Confirm your email/);
    const token = /verify\?token=([A-Za-z0-9_-]+)/.exec(mail.text)![1]!;
    await verifyEmail(token);
    const after = await contextFor(session);
    expect(after).toMatchObject({ isOwner: true, ownerPending: false });
    expect(Object.keys(await ownerOverview(after)).sort()).toEqual(["messages", "people", "totals"]);
    // An ordinary address is never pending owner rights.
    expect(await contextFor(await register(account("plain@example.com"), nextIp()))).toMatchObject({ isOwner: false, ownerPending: false });
  });

  it("recognises the owner after a Google sign-in and shows no other workspace's content", async () => {
    const ctx = await contextFor(await signInWithGoogle({ sub: "g-owner", email: OWNER, name: "Site Owner" }, nextIp()));
    expect(ctx).toMatchObject({ role: "admin", isOwner: true });
    const overview = await ownerOverview(ctx);
    expect(overview.people.map((p) => p.email)).toContain("someone@example.com");
    expect(Object.keys(overview).sort()).toEqual(["messages", "people", "totals"]);
    expect(await withTenant(ctx.orgId, (q) => listDeals(q))).toEqual([]);
  });

  it("revokes an unverified password when Google proves who owns the address", async () => {
    const squatter = await register(account("victim@example.com"), nextIp());
    const real = await contextFor(await signInWithGoogle({ sub: "g-victim", email: "victim@example.com", name: "Real Person" }, nextIp()));
    expect(real.orgId).toBeTruthy();
    expect(await resolveSession(squatter.token, "x")).toBeNull();
    await expect(login({ email: "victim@example.com", password: "a-long-test-password" }, nextIp())).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("never lets a team administrator claim the owner address or someone's Google sign-in", async () => {
    const admin = await contextFor(await register(account("admin@example.com"), nextIp()));
    const member = { displayName: "Colleague", password: "a-long-test-password", role: "rep" as const };
    await expect(addMember(admin, { ...member, email: "OWNER@example.com" })).rejects.toMatchObject({ code: "conflict" });
    await addMember(admin, { ...member, email: "invitee@example.com" });
    await expect(signInWithGoogle({ sub: "g-invitee", email: "invitee@example.com", name: "Invitee" }, nextIp())).rejects.toMatchObject({ code: "conflict" });
  });

  it("adds sample companies only to an empty workspace", async () => {
    const ctx = await contextFor(await register(account("fresh@example.com"), nextIp()));
    await loadSamples(ctx);
    expect(await withTenant(ctx.orgId, (q) => listDeals(q))).toHaveLength(4);
    await expect(loadSamples(ctx)).rejects.toMatchObject({ code: "conflict" });
  });

  it("stores contact messages for the owner and ignores the bot trap", async () => {
    await newVisitor();
    await sendContactMessage({ name: "A", email: "a@example.com", message: "hello" }, nextIp());
    await sendContactMessage({ name: "Bot", email: "b@example.com", message: "spam", website: "x" }, nextIp());
    const rows = await asSystem((q) => q.query<{ name: string }>("SELECT name FROM contact_messages"));
    expect(rows).toEqual([{ name: "A" }]);
  });
});

describe("Google sign-in handshake", () => {
  const redirect = "https://site.example/api/auth/google/callback";
  const answer = (claims: Record<string, unknown>) =>
    (async () => new Response(JSON.stringify({ id_token: `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s` }))) as unknown as typeof fetch;

  it("uses state, nonce and PKCE, and accepts only valid claims", async () => {
    const { url, handshake } = startGoogle(redirect);
    const params = new URL(url).searchParams;
    expect(params.get("state")).toBe(handshake.state);
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(url).not.toContain(handshake.verifier);
    expect(url).not.toContain("secret-1");
    const good = { iss: "https://accounts.google.com", aud: "client-1", nonce: handshake.nonce, exp: Date.now() / 1000 + 60, email_verified: true, sub: "1", email: "A@Example.com", name: "A" };
    await expect(finishGoogle("code", redirect, handshake, answer(good))).resolves.toMatchObject({ email: "a@example.com" });
    for (const bad of [{ aud: "other" }, { nonce: "other" }, { iss: "https://evil.example" }, { exp: 1 }, { email_verified: false }]) {
      await expect(finishGoogle("code", redirect, handshake, answer({ ...good, ...bad }))).rejects.toMatchObject({ code: "unauthenticated" });
    }
  });
});
