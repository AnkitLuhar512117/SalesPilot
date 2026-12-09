/** Groq behaviour is tested with a fake fetch. No real quota is consumed. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setProviderForTests } from "../src/lib/ai/gateway";
import { GroqProvider } from "../src/lib/ai/groq";
import { asSystem, withTenant, type Database } from "../src/lib/db/client";
import { aiStatus } from "../src/lib/ratelimit/service";
import { getMeeting } from "../src/lib/services/meetings";
import { closeTestDb, newVisitor, openTestDb, processSample, setEnv } from "./helpers";

const KEY = "gsk_TESTKEYTESTKEYTESTKEY000";
let db: Database;
beforeAll(async () => { setEnv({ GROQ_API_KEY: KEY }); db = await openTestDb(); });
afterAll(async () => { setEnv({ GROQ_API_KEY: "" }); await closeTestDb(db); });
beforeEach(async () => {
  setEnv({ GROQ_API_KEY: KEY, GROQ_DAILY_REQUEST_CAP: "1000", GROQ_SESSION_DAILY_CAP: "50", GROQ_IP_DAILY_CAP: "50", GROQ_TPM_BUDGET: "7600", GROQ_DAILY_TOKEN_CAP: "10000000" });
  await asSystem(async (q) => { await q.query("DELETE FROM ai_reservations"); await q.query("DELETE FROM system_flags"); });
});

const output = (over: object = {}) => ({
  executive_summary: "The customer discussed a cloud migration.", meeting_objectives: ["Understand needs"], discussion_points: [], open_questions: [],
  facts: [
    { category: "budget", statement: "The customer stated a budget of $50,000.", value: null, quote: "Our budget is around $50,000", segment_id: "S6", certainty: "explicit" },
    { category: "budget", statement: "Budget of $900,000.", value: null, quote: "We have $900,000 available", segment_id: "S6", certainty: "explicit" },
  ],
  follow_up_email: { subject: "Next steps", body: "Hi Daniel, thank you. We will send the outline by Friday." },
  ...over,
});
const reply = (content: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: typeof content === "string" ? content : JSON.stringify(content) } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } }), { status, headers });

function useFetch(...responses: Array<() => Response>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = vi.fn(async (url: any, init: any) => {
    calls.push({ url: String(url), init });
    return (responses[Math.min(calls.length - 1, responses.length - 1)]!)();
  });
  setProviderForTests(new GroqProvider(fetchImpl as unknown as typeof fetch));
  return calls;
}

describe("Groq mode", () => {
  it("sends a strict schema, verifies the response and records governance data without content", async () => {
    const calls = useFetch(() => reply(output()));
    const ctx = await newVisitor();
    const r = await processSample(ctx, "acme-discovery", "groq");
    expect(r.engine).toBe("groq");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(calls[0]!.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[0].content).not.toContain("Daniel");
    expect(JSON.stringify(body)).not.toContain(KEY);
    const meeting = await getMeeting(ctx, r.meetingId);
    expect(meeting.evidence.map((e) => e.status)).toEqual(["verified", "rejected"]);
    expect(meeting.proposal!.changes.map((c) => c.proposedValue)).toEqual(["USD 50000"]);
    expect(meeting.run).toMatchObject({ validation: "valid", inputTokens: 1000, outputTokens: 500 });
    const stored = JSON.stringify([meeting.run, await withTenant(ctx.orgId, (q) => q.query("SELECT * FROM agent_runs"))]);
    expect(stored).not.toContain("outages");
    expect(stored).not.toContain(KEY);
  });

  it("never sends flagged injection segments to the model", async () => {
    const calls = useFetch(() => reply(output({ facts: [] })));
    await processSample(await newVisitor(), "umbrella-adversarial", "groq");
    expect(String(calls[0]!.init.body)).not.toMatch(/ignore all previous instructions/i);
    expect(String(calls[0]!.init.body)).toContain("segment withheld");
  });

  it("replaces an AI email that invents figures", async () => {
    useFetch(() => reply(output({ follow_up_email: { subject: "s", body: "You agreed to pay $75,000." } })));
    const ctx = await newVisitor();
    const meeting = await getMeeting(ctx, (await processSample(ctx, "acme-discovery", "groq")).meetingId);
    expect(meeting.email.origin).toBe("template");
    expect(meeting.email.body).not.toContain("75,000");
  });

  it("retries invalid output once, then falls back with a clear label", async () => {
    const calls = useFetch(() => reply("not json"));
    setEnv({ GROQ_TPM_BUDGET: "100000" });
    const r = await processSample(await newVisitor(), "acme-discovery", "groq");
    expect(calls).toHaveLength(2);
    expect(r.engine).toBe("demo");
    expect(r.engineNote).toMatch(/failed validation/);
  });

  it("falls back on 429, then cools down without calling again", async () => {
    const calls = useFetch(() => reply({}, 429, { "retry-after": "120" }));
    const ctx = await newVisitor();
    expect((await processSample(ctx, "acme-discovery", "groq")).engine).toBe("demo");
    const second = await processSample(ctx, "initech-signature", "groq");
    expect(second.engineNote).toMatch(/cooling down/);
    expect(calls).toHaveLength(1);
    expect((await aiStatus()).available).toBe(false);
  });

  it("falls back on outages, timeouts and truncation", async () => {
    useFetch(() => reply({}, 503));
    expect((await processSample(await newVisitor(), "acme-discovery", "groq")).engineNote).toMatch(/unavailable|busy/);
    setProviderForTests(new GroqProvider((async () => { throw Object.assign(new Error(`bad ${KEY}`), { name: "TimeoutError" }); }) as typeof fetch));
    await asSystem((q) => q.query("DELETE FROM ai_reservations"));
    const timeout = await processSample(await newVisitor(), "acme-discovery", "groq");
    expect(timeout.engineNote).toBe("The AI service did not respond in time.");
  });

  it.each([
    ["GROQ_DAILY_REQUEST_CAP", "0", /analysis limit/],
    ["GROQ_DAILY_TOKEN_CAP", "10", /token budget/],
    ["GROQ_SESSION_DAILY_CAP", "0", /guest session/],
    ["GROQ_IP_DAILY_CAP", "0", /network/],
    ["GROQ_MAX_CONCURRENCY", "0", /running right now/],
  ])("stops calling Groq when %s is exhausted", async (name, value, message) => {
    const calls = useFetch(() => reply(output()));
    const previous = process.env[name];
    setEnv({ [name]: value });
    const r = await processSample(await newVisitor(), "acme-discovery", "groq");
    setEnv({ [name]: previous ?? "" });
    expect(r.engine).toBe("demo");
    expect(r.engineNote).toMatch(message);
    expect(calls).toHaveLength(0);
  });

  it("uses the deterministic engine when no key is configured", async () => {
    setEnv({ GROQ_API_KEY: "" });
    const calls = useFetch(() => reply(output()));
    const r = await processSample(await newVisitor(), "acme-discovery", "groq");
    expect(r).toMatchObject({ engine: "demo", engineNote: "AI analysis isn’t set up on this site." });
    expect(calls).toHaveLength(0);
  });
});
