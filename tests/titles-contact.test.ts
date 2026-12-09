/** Meeting titles suggested from a transcript, the drafted meeting's title and "why", and contact-form email. */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sendContactMessage } from "../src/lib/contact/service";
import type { Database } from "../src/lib/db/client";
import type { VerifiedFact } from "../src/lib/domain/types";
import nodemailer from "nodemailer";
import { captureMailForTests, layout, sendMail, transportMessage } from "../src/lib/email/mailer";
import { inviteDescription, meetingWhy } from "../src/lib/integrations/google-calendar";
import { nextPurpose } from "../src/lib/services/next-meeting";
import { parseTranscript } from "../src/lib/transcripts/parse";
import { shortCompany, suggestTitle } from "../src/lib/transcripts/title";
import { closeTestDb, openTestDb, setEnv } from "./helpers";

const titleOf = (file: string, company = "Saranvi Pharma Distribution Pvt Ltd") =>
  suggestTitle(parseTranscript(readFileSync(`docs/samples/${file}`, "utf8"), "txt", { maxChars: 100_000 }).segments, company);

describe("suggested meeting title", () => {
  it("reads what kind of meeting it was from what was said", () => {
    expect(titleOf("06-first-meeting-saranvi-pharma.txt")).toBe("Discovery call with Saranvi Pharma Distribution");
    expect(titleOf("08-third-meeting-saranvi-pharma.txt")).toBe("Proposal and pricing review with Saranvi Pharma Distribution");
    expect(titleOf("09-final-call-saranvi-pharma.txt")).toBe("Contract signed and next steps with Saranvi Pharma Distribution");
    expect(titleOf("01-first-meeting-kestrel-foods.txt", "Kestrel Foods Pvt Ltd")).toBe("Discovery call with Kestrel Foods");
    expect(titleOf("02-second-meeting-kestrel-foods.txt", "Kestrel Foods Pvt Ltd")).toBe("Proposal and pricing review with Kestrel Foods");
  });
  it("drops legal suffixes from the company name, and suggests nothing for a few words", () => {
    expect(shortCompany("Tamar Logistics Ltd.")).toBe("Tamar Logistics");
    expect(shortCompany("Acme Private Limited")).toBe("Acme");
    expect(suggestTitle([{ text: "Hi there." }], "Acme")).toBeNull();
  });
});

describe("the drafted meeting's title and why", () => {
  const f = (category: VerifiedFact["category"], status: VerifiedFact["status"] = "verified") => ({ category, status, quote: "x" }) as VerifiedFact;
  const base = { accountName: "Saranvi Pharma Distribution Pvt Ltd", dealName: "Batch tracking and cold-chain monitoring", gaps: [] as string[] };
  it("follows where the deal stands", () => {
    expect(nextPurpose({ ...base, facts: [f("proposal_request")] })).toEqual({
      title: "Proposal review with Saranvi Pharma Distribution",
      purpose: "To walk you through our proposal for batch tracking and cold-chain monitoring and agree scope, price and timing.",
    });
    expect(nextPurpose({ ...base, facts: [f("signed_contract")] }).title).toBe("Project kickoff with Saranvi Pharma Distribution");
    expect(nextPurpose({ ...base, facts: [f("negotiation")] }).title).toBe("Final terms with Saranvi Pharma Distribution");
    expect(nextPurpose({ ...base, facts: [f("pain_point")], gaps: ["Confirm the budget"] }).title).toBe("Business case with Saranvi Pharma Distribution");
    expect(nextPurpose({ ...base, facts: [f("signed_contract", "rejected")] }).title).toBe("Follow-up with Saranvi Pharma Distribution");
    expect(nextPurpose({ ...base, facts: [], gaps: ["Confirm the budget"], openQuestions: ["Could you send us a proposal with pricing for 300 trucks?"] }).title).toBe("Proposal review with Saranvi Pharma Distribution");
  });
  it("puts the why in the invitation, in one or two lines, instead of the agenda", () => {
    const text = inviteDescription({ startsAt: "2027-01-20T14:30:00.000Z", timeZone: "Asia/Kolkata", agenda: ["Recap", "Pricing", "Who signs"], purpose: "To agree the price." });
    expect(text).toMatch(/^Why we’re meeting\nTo agree the price\.\n\nWhen\n• Wed, 20 Jan 2027, 8:00 PM India Standard Time\n/);
    expect(text).not.toContain("Who signs");
    // Without a purpose, the first two agenda points stand in for it.
    expect(meetingWhy(null, ["walk through the pricing", "agree the pilot scope.", "who signs"])).toBe("Walk through the pricing. Agree the pilot scope.");
    expect(meetingWhy("", [])).toBeNull();
  });
});

describe("email footer", () => {
  afterAll(() => setEnv({ APP_URL: "" }));
  it("shows the banner picture, linked to the site, only when the site has a public https address", () => {
    setEnv({ APP_URL: "https://salespilot.example.app/" });
    const online = layout("Hello", ["Body"]).html;
    expect(online).toContain('<a href="https://salespilot.example.app" style="text-decoration:none"><img src="https://salespilot.example.app/email/banner.png"');
    expect(online).toContain('alt="SalesPilot: Turn every client call into a CRM you can trust. salespilot.example.app"');
    expect(online.match(/<img/g)).toHaveLength(1);
    setEnv({ APP_URL: "http://localhost:3000" });
    const local = layout("Hello", ["Body"]).html;
    expect(local).not.toContain("<img");
    expect(local.replace(/<[^>]+>/g, "")).toContain("Turn every client call into a CRM you can trust.");
  });

  it("says SalesPilot, not SalesPilot AI, and makes no claim about checking", () => {
    setEnv({ APP_URL: "https://salespilot.example.app" });
    const mail = layout("Hello", ["Body"]);
    expect(mail.text).toContain("Sent with SalesPilot · Turn every client call into a CRM you can trust. · https://salespilot.example.app");
    expect(mail.html).toContain("alt=\"SalesPilot: ");
    for (const part of [mail.text, mail.html]) {
      expect(part).not.toContain("SalesPilot AI");
      expect(part).not.toContain("Checked against what was said");
    }
    setEnv({ APP_URL: "http://localhost:3000" });
    expect(layout("Hello", ["Body"]).html).toContain("Woof! Beam says hi");
  });

  it("sends no attachment with any email, a calendar invitation included", async () => {
    setEnv({ APP_URL: "https://salespilot.example.app" });
    // Build the exact message the mail server would receive, without sending it.
    const compose = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const ics = ["BEGIN:VCALENDAR", "METHOD:REQUEST", "BEGIN:VEVENT", "UID:test@salespilot", "SUMMARY:Migration scoping call", "END:VEVENT", "END:VCALENDAR"].join(String.fromCharCode(13, 10));
    for (const calendar of [undefined, { method: "REQUEST" as const, content: ics }, { method: "CANCEL" as const, content: ics.replace("REQUEST", "CANCEL") }]) {
      const mail = { to: "a@example.com", subject: "Hi", ...layout("Hi", ["Body"]), ...(calendar ? { calendar } : {}) };
      const raw = (await compose.sendMail(transportMessage(mail, "SalesPilot <team@salespilot.example>"))).message.toString();
      expect(raw).not.toMatch(/Content-Disposition:\s*attachment/i);
      expect(raw).not.toMatch(/filename=/i);
      expect(raw).not.toContain("multipart/mixed");
      expect(raw).not.toContain("image/png");
      if (calendar) expect(raw).toContain(`Content-Type: text/calendar; charset=utf-8; method=${calendar.method}`);
    }
  });
});

describe("contact form", () => {
  let db: Database;
  beforeAll(async () => { db = await openTestDb(); });
  afterAll(async () => { setEnv({ CONTACT_EMAIL: "", ADMIN_EMAILS: "" }); await closeTestDb(db); });

  it("emails the message to the contact address, with replies going to the sender", async () => {
    setEnv({ CONTACT_EMAIL: "team@salespilot.example", ADMIN_EMAILS: "owner@salespilot.example" });
    const outbox = captureMailForTests();
    expect(await sendContactMessage({ name: "Dana\nLee", email: "Dana@Example.com", message: "Do you support HubSpot?" }, "ip-contact-1")).toEqual({ received: true });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: "team@salespilot.example", subject: "Website message from Dana Lee", replyTo: "dana@example.com" });
    expect(outbox[0]!.text).toContain("Do you support HubSpot?");
  });

  it("falls back to the site owners, and sends nothing for the hidden spam field", async () => {
    setEnv({ CONTACT_EMAIL: "", ADMIN_EMAILS: "owner@salespilot.example" });
    const outbox = captureMailForTests();
    await sendContactMessage({ name: "Sam", email: "sam@example.com", message: "Hello" }, "ip-contact-2");
    expect(outbox.map((m) => m.to)).toEqual(["owner@salespilot.example"]);
    await sendContactMessage({ name: "Bot", email: "bot@example.com", message: "Buy now", website: "spam.example" }, "ip-contact-3");
    expect(outbox).toHaveLength(1);
  });
});
