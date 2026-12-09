/** A new client's region and industry, guessed when nobody typed them, and set by a person. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guessIndustry, guessRegion, regionFromAddress } from "../src/lib/crm/places";
import { listAccounts } from "../src/lib/crm/repository";
import type { Database } from "../src/lib/db/client";
import { withTenant } from "../src/lib/db/client";
import { setAccountFacts } from "../src/lib/services/accounts";
import { createPlan } from "../src/lib/services/plans";
import { closeTestDb, newVisitor, openTestDb } from "./helpers";

describe("region and industry guesses", () => {
  it("reads the region from the time zone first, then the website, then email addresses that agree", () => {
    expect(guessRegion({ timeZone: "Asia/Jerusalem", website: "acme.de" })).toEqual({ value: "Israel", from: "their time zone" });
    expect(guessRegion({ timeZone: "America/Chicago" })).toEqual({ value: "United States", from: "their time zone" });
    expect(guessRegion({ timeZone: "Europe/Tallinn" })).toEqual({ value: "Europe", from: "their time zone" });
    expect(guessRegion({ website: "https://www.tamar.co.il/about" })).toEqual({ value: "Israel", from: "their website" });
    expect(guessRegion({ emails: ["a@acme.in", "b@acme.in", null] })).toEqual({ value: "India", from: "their email address" });
    expect(guessRegion({ emails: ["a@acme.in", "b@acme.de"] })).toBeNull();
    expect(guessRegion({ emails: ["a@acme.com"], website: "acme.io" })).toBeNull();
    expect(regionFromAddress("localhost")).toBeNull();
  });
  it("reads the industry from words in the company's name, or says nothing", () => {
    expect(guessIndustry("Saranvi Pharma Distribution Pvt Ltd")?.value).toBe("Pharmaceuticals");
    expect(guessIndustry("Corvane Freight")?.value).toBe("Logistics");
    expect(guessIndustry("Teskar Steelworks")?.value).toBe("Manufacturing");
    expect(guessIndustry("Brightwater Clinics")?.value).toBe("Healthcare");
    expect(guessIndustry("Zorblax")).toBeNull();
  });
});

describe("a new client on the accounts page", () => {
  let db: Database;
  beforeAll(async () => { db = await openTestDb(); });
  afterAll(async () => { await closeTestDb(db); });

  it("shows a guess until a person sets the value, and an empty value brings the guess back", async () => {
    const ctx = await newVisitor();
    const { dealId } = await createPlan(ctx, {
      newCompany: { accountName: "Tamar Freight Ltd", dealName: "Fleet tracking" }, title: "Intro", scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
      attendees: [{ name: "Noa Levi", side: "customer", email: "noa@tamar.co.il" }], clientTimeZone: "Asia/Jerusalem",
    });
    const read = async () => (await withTenant(ctx.orgId, (q) => listAccounts(q))).find((a) => a.name === "Tamar Freight Ltd")!;
    let account = await read();
    expect(dealId).toBeTruthy();
    expect(account).toMatchObject({ region: null, industry: null, regionGuess: { value: "Israel", from: "their time zone" }, industryGuess: { value: "Logistics" } });

    await setAccountFacts(ctx, account.id, { industry: "Freight forwarding", region: "Israel and Cyprus" });
    account = await read();
    expect(account).toMatchObject({ industry: "Freight forwarding", region: "Israel and Cyprus", industryGuess: null, regionGuess: null });

    await setAccountFacts(ctx, account.id, { industry: "" });
    expect(await read()).toMatchObject({ industry: null, industryGuess: { value: "Logistics" }, region: "Israel and Cyprus" });
  });
});
