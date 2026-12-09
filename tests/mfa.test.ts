import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approveProposal, requestConfirmation } from "../src/lib/approvals/service";
import type { AuthContext } from "../src/lib/auth/context";
import { base32Decode, base32Encode, confirmMfaSetup, currentStep, disableMfa, matchStep, mfaStatus, operatorResetMfa, renewBackupCodes, resetMemberMfa, setApprovalMfaRequired, startMfaSetup, totpAt } from "../src/lib/auth/mfa";
import { createInvite, listTeam } from "../src/lib/auth/team";
import { loadSamples, register, resolveSession } from "../src/lib/auth/service";
import { asSystem, type Database } from "../src/lib/db/client";
import { SAMPLE_DEAL_NAMES } from "../src/lib/demo/seed";
import { processTranscript } from "../src/lib/services/workflow";
import { closeTestDb, dealByName, openTestDb, sample } from "./helpers";

let db: Database;
beforeAll(async () => { db = await openTestDb(); });
afterAll(async () => { await closeTestDb(db); });

let n = 0;
async function signUp(email: string, inviteToken?: string): Promise<AuthContext> {
  const address = `mfa-ip-${++n}`;
  const s = await register({ displayName: "Mira Manager", email, password: "correct-horse-battery", role: "manager", ...(inviteToken ? { inviteToken } : { organizationName: "MFA Co" }) }, address, "http://localhost:3000");
  const ctx = await resolveSession(s.token, address);
  if (!ctx) throw new Error("no session");
  return ctx;
}

async function pendingProposal(ctx: AuthContext): Promise<string> {
  const s = sample("acme-discovery");
  const deal = await dealByName(ctx, SAMPLE_DEAL_NAMES[s.dealKey]);
  const r = await processTranscript(ctx, { dealId: deal.id, format: "txt", text: s.transcript, title: s.title, mode: "demo" });
  return r.proposalId!;
}

describe("authenticator codes (TOTP)", () => {
  it("matches the RFC 6238 test vector and round-trips base32", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
    // RFC 6238 gives 94287082 for T = 59 s; the last six digits are the 6-digit code.
    expect(totpAt(secret, 1)).toBe("287082");
    expect(matchStep(secret, "287082", 59_000)).toBe(1);
    expect(matchStep(secret, "287082", 59_000 + 90_000)).toBeNull();
    expect(matchStep(secret, "abc123", 59_000)).toBeNull();
  });

  it("is set up with a proven code, then approvals need a fresh code from the phone", async () => {
    const ctx = await signUp("mira@example.com");
    await loadSamples(ctx);
    const setup = await startMfaSetup(ctx);
    const secret = setup.secret.replace(/ /g, "");
    expect(setup.uri).toMatch(/^otpauth:\/\/totp\/SalesPilot:/);
    expect(setup.qr).toMatch(/^data:image\/png;base64,/);
    // The secret is stored sealed, never in plain text.
    const [row] = await asSystem((q) => q.query<{ totp_pending: string }>("SELECT totp_pending FROM users WHERE id = $1", [ctx.userId]));
    expect(row!.totp_pending).not.toContain(secret);

    await expect(confirmMfaSetup(ctx, "000000")).rejects.toMatchObject({ code: "forbidden" });
    const step = currentStep();
    await confirmMfaSetup(ctx, totpAt(secret, step));
    expect((await mfaStatus(ctx)).enabled).toBe(true);

    const proposalId = await pendingProposal(ctx);
    const confirmation = await requestConfirmation(ctx, proposalId);
    expect(confirmation).toMatchObject({ method: "authenticator", code: null });
    // The code used for setup cannot be replayed, and a wrong code is refused.
    await expect(approveProposal(ctx, proposalId, { code: totpAt(secret, step), confirm: true })).rejects.toThrow(/already used/);
    await expect(approveProposal(ctx, proposalId, { code: "123456", confirm: true })).rejects.toThrow(/incorrect/);
    const out = await approveProposal(ctx, proposalId, { code: totpAt(secret, step + 1), confirm: true });
    expect(out.status).toBe("applied");

    // Turning it off needs a current code.
    await expect(disableMfa(ctx, "000000")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("can be required for every approver in a workspace", async () => {
    const ctx = await signUp("owner@example.com");
    await loadSamples(ctx);
    await setApprovalMfaRequired(ctx, true);
    const proposalId = await pendingProposal(ctx);
    await expect(requestConfirmation(ctx, proposalId)).rejects.toThrow(/requires an authenticator/);
    await setApprovalMfaRequired(ctx, false);
    expect((await requestConfirmation(ctx, proposalId)).method).toBe("screen");
  });
});

/** Sets up a phone code with a computed code, as the phone would show it. */
async function enrol(ctx: AuthContext) {
  const setup = await startMfaSetup(ctx);
  const secret = setup.secret.replace(/ /g, "");
  const step = currentStep();
  const done = await confirmMfaSetup(ctx, totpAt(secret, step));
  return { secret, step, backupCodes: done.backupCodes };
}

describe("phone code recovery", () => {
  it("issues ten one-time backup codes, stored only as hashes, that work in place of the phone", async () => {
    const ctx = await signUp("bea@example.com");
    await loadSamples(ctx);
    const { backupCodes } = await enrol(ctx);
    expect(backupCodes).toHaveLength(10);
    expect(new Set(backupCodes).size).toBe(10);
    for (const c of backupCodes) expect(c).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    const [row] = await asSystem((q) => q.query<{ totp_recovery: string[] }>("SELECT totp_recovery FROM users WHERE id = $1", [ctx.userId]));
    expect(row!.totp_recovery).toHaveLength(10);
    expect(row!.totp_recovery.join(" ")).not.toContain(backupCodes[0]!.replace("-", ""));
    expect((await mfaStatus(ctx)).backupCodesLeft).toBe(10);

    const proposalId = await pendingProposal(ctx);
    expect((await requestConfirmation(ctx, proposalId)).method).toBe("authenticator");
    // Typed in lower case and without the dash still counts.
    const out = await approveProposal(ctx, proposalId, { code: backupCodes[0]!.toLowerCase().replace("-", ""), confirm: true });
    expect(out.status).toBe("applied");
    expect((await mfaStatus(ctx)).backupCodesLeft).toBe(9);
    // Each backup code works once.
    await expect(disableMfa(ctx, backupCodes[0]!)).rejects.toThrow(/not valid, or was already used/);
  });

  it("moves to a new phone with a backup code; the old phone and old backup codes stop working", async () => {
    const ctx = await signUp("cal@example.com");
    const old = await enrol(ctx);
    await expect(startMfaSetup(ctx)).rejects.toThrow(/new phone/);
    await expect(startMfaSetup(ctx, "ZZZZZ-ZZZZZ")).rejects.toThrow(/not valid/);
    const move = await startMfaSetup(ctx, old.backupCodes[1]!);
    expect(move.moving).toBe(true);
    // Until the new phone is confirmed, the old one stays in charge.
    expect((await mfaStatus(ctx)).enabled).toBe(true);
    await expect(confirmMfaSetup(ctx, "000000")).rejects.toMatchObject({ code: "forbidden" });
    const done = await confirmMfaSetup(ctx, totpAt(move.secret.replace(/ /g, ""), currentStep()));
    expect(done.moved).toBe(true);
    expect(done.backupCodes).toHaveLength(10);
    await expect(disableMfa(ctx, totpAt(old.secret, currentStep() + 1))).rejects.toThrow(/incorrect/);
    await expect(disableMfa(ctx, old.backupCodes[2]!)).rejects.toThrow(/not valid/);
    // A backup code can also turn it off, for someone who no longer wants it.
    await disableMfa(ctx, done.backupCodes[0]!);
    expect(await mfaStatus(ctx)).toMatchObject({ enabled: false, backupCodesLeft: 0, mustEnroll: false });
  });

  it("makes new backup codes with a current code, and the old ones stop working", async () => {
    const ctx = await signUp("dee@example.com");
    const first = await enrol(ctx);
    await expect(renewBackupCodes(ctx, "ABCDE-FGHIJ")).rejects.toThrow(/not valid/);
    const { backupCodes } = await renewBackupCodes(ctx, totpAt(first.secret, first.step + 1));
    expect(backupCodes).toHaveLength(10);
    expect(backupCodes).not.toContain(first.backupCodes[0]);
    await expect(disableMfa(ctx, first.backupCodes[0]!)).rejects.toThrow(/not valid/);
    expect((await mfaStatus(ctx)).backupCodesLeft).toBe(10);
  });

  it("lets an admin reset a teammate's phone code; the teammate must set it up again before approving", async () => {
    const owner = await signUp("olu@example.com");
    await loadSamples(owner);
    const invite = await createInvite(owner, { email: "pat@example.com", role: "manager" });
    const mate = await signUp("pat@example.com", invite.link.split("/invite/")[1]!);
    expect(mate.orgId).toBe(owner.orgId);
    await enrol(mate);

    await expect(resetMemberMfa(mate, owner.userId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(resetMemberMfa(owner, owner.userId)).rejects.toThrow(/your own/);
    // Only people who can reset it see who has a phone code.
    expect((await listTeam(owner)).find((m) => m.userId === mate.userId)?.phoneCode).toBe("on");
    expect((await listTeam(mate)).find((m) => m.userId === mate.userId)?.phoneCode).toBeUndefined();

    await resetMemberMfa(owner, mate.userId);
    expect(await mfaStatus(mate)).toMatchObject({ enabled: false, mustEnroll: true });
    expect((await listTeam(owner)).find((m) => m.userId === mate.userId)?.phoneCode).toBe("reset");
    await expect(resetMemberMfa(owner, mate.userId)).rejects.toMatchObject({ code: "conflict" });

    // The owner's meeting goes to the teammate (two-person rule), who can't fall back to a screen code.
    const proposalId = await pendingProposal(owner);
    await expect(requestConfirmation(mate, proposalId)).rejects.toThrow(/reset by a workspace admin/);
    await enrol(mate);
    expect(await mfaStatus(mate)).toMatchObject({ enabled: true, mustEnroll: false });
    expect((await requestConfirmation(mate, proposalId)).method).toBe("authenticator");
  });

  it("lets the site operator reset by email from the command line", async () => {
    const ctx = await signUp("sol@example.com");
    await enrol(ctx);
    expect(await operatorResetMfa("nobody@example.com")).toBeNull();
    expect(await operatorResetMfa("SOL@example.com")).toMatchObject({ name: "Mira Manager", workspaces: 1 });
    expect(await mfaStatus(ctx)).toMatchObject({ enabled: false, mustEnroll: true });
  });
});
