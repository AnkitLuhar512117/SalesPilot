/** Moving and cancelling a planned meeting: who is told, what the calendar update says, and what is refused. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthContext } from "../src/lib/auth/context";
import { register, resolveSession } from "../src/lib/auth/service";
import { captureMailForTests } from "../src/lib/email/mailer";
import { withTenant, type Database } from "../src/lib/db/client";
import { cancelPlan, createPlan, getPlan, listPlans, reschedulePlan, updatePlan } from "../src/lib/services/plans";
import { closeTestDb, openTestDb } from "./helpers";

let db: Database;
let ctx: AuthContext;
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

async function newPlan(title: string) {
  const { planId } = await createPlan(ctx, {
    newCompany: { accountName: `${title} Holdings`, dealName: `${title} rollout` }, title, scheduledAt: inDays(3), durationMinutes: 30,
    agenda: "- Confirm the pilot scope\n- Agree the timeline",
    attendees: [
      { name: "Priya Menon", role: "Head of Operations", side: "customer", email: "priya@example.com" },
      { name: "Leo Grant", side: "customer" },
      { name: "Asha Rao", side: "vendor", email: "asha@example.com" },
    ],
  });
  return planId;
}

beforeAll(async () => {
  db = await openTestDb();
  const s = await register({ displayName: "Asha Rao", email: "asha@example.com", password: "correct-horse-battery", organizationName: "Northwind Advisory", role: "manager" }, "rs-ip", "http://localhost:3000");
  ctx = (await resolveSession(s.token, "rs-ip"))!;
});
afterAll(async () => { await closeTestDb(db); });

describe("rescheduling a meeting", () => {
  it("moves it, keeps where it was, and emails each attendee with an email address a calendar update", async () => {
    const id = await newPlan("Halden");
    const outbox = captureMailForTests();
    const to = inDays(5);
    const r = await reschedulePlan(ctx, id, { scheduledAt: to, durationMinutes: 45, reason: "Priya is travelling that week", notifyAttendees: true });
    expect(r).toEqual({ calendarUpdated: false, mail: { emailed: 2, withoutEmail: ["Leo Grant"], mailConfigured: true } });
    const plan = await getPlan(ctx, id);
    expect(plan).toMatchObject({ scheduledAt: to, durationMinutes: 45, rescheduleCount: 1, changeReason: "Priya is travelling that week" });
    expect(plan.previousScheduledAt).not.toBeNull();
    expect(outbox.map((m) => m.to).sort()).toEqual(["asha@example.com", "priya@example.com"]);
    const mail = outbox.find((m) => m.to === "priya@example.com")!;
    expect(mail.subject).toMatch(/^Moved: Halden — now /);
    expect(mail.text).toMatch(/Reason: Priya is travelling that week/);
    expect(mail.text).toMatch(/Confirm the pilot scope/);
    expect(mail.replyTo).toBe("asha@example.com");
    expect(mail.calendar?.method).toBe("REQUEST");
    expect(mail.calendar?.content).toMatch(/METHOD:REQUEST/);
    expect(mail.calendar?.content).toMatch(/SEQUENCE:1/);
    expect(mail.calendar?.content).toMatch(/STATUS:CONFIRMED/);
  });

  it("emails nobody unless asked, and counts every move", async () => {
    const id = await newPlan("Quarry");
    const outbox = captureMailForTests();
    expect(await reschedulePlan(ctx, id, { scheduledAt: inDays(6) })).toEqual({ calendarUpdated: false, mail: null });
    await reschedulePlan(ctx, id, { scheduledAt: inDays(7) });
    expect(outbox).toHaveLength(0);
    expect((await getPlan(ctx, id)).rescheduleCount).toBe(2);
  });

  it("refuses a time in the past, the same time again, and a meeting that is no longer upcoming", async () => {
    const id = await newPlan("Marlow");
    await expect(reschedulePlan(ctx, id, { scheduledAt: inDays(-1) })).rejects.toThrow(/future/);
    const plan = await getPlan(ctx, id);
    await expect(reschedulePlan(ctx, id, { scheduledAt: plan.scheduledAt })).rejects.toThrow(/already has/);
    await cancelPlan(ctx, id);
    await expect(reschedulePlan(ctx, id, { scheduledAt: inDays(9) })).rejects.toThrow(/cancelled/);
  });

  it("does not let a guest workspace email people", async () => {
    const id = await newPlan("Brook");
    await expect(reschedulePlan({ ...ctx, isDemo: true }, id, { scheduledAt: inDays(8), notifyAttendees: true })).rejects.toThrow(/Guest/);
    expect((await getPlan(ctx, id)).rescheduleCount).toBe(0);
  });
});

describe("time zones and the invitation text", () => {
  // 20 Jan 2027, 14:30 UTC: 8:00 PM in India, 4:30 PM in Israel.
  const AT = "2027-01-20T14:30:00.000Z";

  it("gives each side the time in its own zone, why we're meeting and the SalesPilot footer", async () => {
    const { planId } = await createPlan(ctx, {
      newCompany: { accountName: "Tamar Logistics", dealName: "Fleet rollout" }, title: "Pricing review", scheduledAt: inDays(3), durationMinutes: 30,
      agenda: ["Walk through the pricing", "Agree the pilot scope", `Security questions ${"from the IT team ".repeat(8)}`, "Timeline for the rollout", "Who signs"].join("\n"),
      attendees: [{ name: "Noa Levi", side: "customer", email: "noa@tamar.example" }, { name: "Asha Rao", side: "vendor", email: "asha@example.com" }],
      clientTimeZone: "Asia/Jerusalem",
    });
    expect((await getPlan(ctx, planId)).clientTimeZone).toBe("Asia/Jerusalem");
    const outbox = captureMailForTests();
    await reschedulePlan(ctx, planId, { scheduledAt: AT, notifyAttendees: true });
    const theirs = outbox.find((m) => m.to === "noa@tamar.example")!;
    const ours = outbox.find((m) => m.to === "asha@example.com")!;
    expect(theirs.subject).toBe("Moved: Pricing review — now Wed, 20 Jan 2027, 4:30 PM Israel Standard Time");
    expect(ours.subject).toBe("Moved: Pricing review — now Wed, 20 Jan 2027, 8:00 PM India Standard Time");
    expect(theirs.text).toContain("8:00 PM India Standard Time");
    expect(theirs.text).toContain("4:30 PM Israel Standard Time");
    // No purpose was written, so the first two agenda points say why; the rest stays in SalesPilot.
    expect(theirs.text).toContain("Why we’re meeting: Walk through the pricing. Agree the pilot scope.");
    expect(theirs.text).not.toContain("Security questions");
    expect(theirs.text).toContain("Sent with SalesPilot · ");
    expect(theirs.text).toContain("Turn every client call into a CRM you can trust.");
    expect(theirs.html).toContain("Woof! Beam says hi");
    expect((theirs.html ?? "").replace(/<[^>]+>/g, "")).toContain("Turn every client call into a CRM you can trust.");
    const ics = theirs.calendar!.content.replace(/\r\n /g, "");
    expect(ics).toContain("4:30 PM Israel Standard Time");
    expect(ics).toContain("Scheduled with SalesPilot AI");
    expect(ics).not.toContain("Who signs");
  });

  it("refuses a time zone it doesn't know, and an empty one clears it", async () => {
    await expect(createPlan(ctx, { newCompany: { accountName: "Orbit Mining", dealName: "x" }, title: "x", scheduledAt: inDays(2), attendees: [], clientTimeZone: "Mars/Olympus" }))
      .rejects.toThrow(/not recognised/);
    const { planId } = await createPlan(ctx, { newCompany: { accountName: "Corrin Tea", dealName: "x" }, title: "x", scheduledAt: inDays(2), attendees: [], clientTimeZone: "Europe/London" });
    await updatePlan(ctx, planId, { clientTimeZone: "" });
    expect((await getPlan(ctx, planId)).clientTimeZone).toBeNull();
  });
});

describe("cancelling a meeting", () => {
  it("marks it cancelled with the reason, and sends a calendar cancellation", async () => {
    const id = await newPlan("Fenwick");
    await reschedulePlan(ctx, id, { scheduledAt: inDays(4) });
    const outbox = captureMailForTests();
    const r = await cancelPlan(ctx, id, { notifyAttendees: true, reason: "Budget review moved to next quarter" });
    expect(r.mail).toMatchObject({ emailed: 2, withoutEmail: ["Leo Grant"] });
    const plan = await getPlan(ctx, id);
    expect(plan).toMatchObject({ status: "cancelled", changeReason: "Budget review moved to next quarter" });
    expect(plan.cancelledAt).not.toBeNull();
    const mail = outbox[0]!;
    expect(mail.subject).toBe("Cancelled: Fenwick");
    expect(mail.calendar?.method).toBe("CANCEL");
    expect(mail.calendar?.content).toMatch(/METHOD:CANCEL/);
    expect(mail.calendar?.content).toMatch(/STATUS:CANCELLED/);
    // One move and one cancellation: the calendar app sees the second change as newer than the first.
    expect(mail.calendar?.content).toMatch(/SEQUENCE:2/);
    await expect(cancelPlan(ctx, id)).rejects.toThrow(/upcoming/);
  });

  it("records both changes in the audit log, without the reason text", async () => {
    const rows = await withTenant(ctx.orgId, (q) => q.query<{ action: string; metadata: Record<string, unknown> }>(
      "SELECT action, metadata FROM audit_events WHERE action IN ('plan.rescheduled','plan.cancelled') ORDER BY created_at"));
    expect(rows.some((r) => r.action === "plan.rescheduled")).toBe(true);
    expect(rows.some((r) => r.action === "plan.cancelled" && r.metadata.reason === true)).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/Budget review/);
    expect((await listPlans(ctx)).length).toBeGreaterThan(0);
  });
});
