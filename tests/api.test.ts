import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dispatch } from "../src/lib/api/http";
import { routes } from "../src/lib/api/routes";
import type { Database } from "../src/lib/db/client";
import { closeTestDb, openTestDb, sample } from "./helpers";

let db: Database;
beforeAll(async () => { db = await openTestDb(); });
afterAll(async () => closeTestDb(db));

async function call(method: string, path: string, options: { cookie?: string; body?: unknown; headers?: Record<string, string>; form?: FormData } = {}) {
  const headers: Record<string, string> = { host: "localhost", ...(method === "GET" ? {} : { "x-sp-request": "1" }), ...options.headers };
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const request = new Request(`http://localhost/api/v1/${path}`, { method, headers, body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)) });
  const response = await dispatch(routes, request, path.split("?")[0]!.split("/"));
  return { status: response.status, headers: response.headers, json: (await response.json()) as any };
}

const demo = async () => (await call("POST", "demo/start")).headers.get("set-cookie")!.split(";")[0]!;

describe("API security", () => {
  it("sets a hardened session cookie", async () => {
    const r = await call("POST", "demo/start");
    expect(r.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Lax/);
  });
  it("requires authentication, a CSRF header and a same-origin request", async () => {
    expect((await call("GET", "deals")).status).toBe(401);
    expect((await call("GET", "deals", { cookie: "sp_session=forged" })).status).toBe(401);
    const cookie = await demo();
    expect((await call("POST", "demo/role", { cookie, body: { role: "rep" }, headers: { "x-sp-request": "0" } })).status).toBe(403);
    expect((await call("POST", "demo/role", { cookie, body: { role: "rep" }, headers: { origin: "https://evil.example" } })).status).toBe(403);
  });
  it("blocks unauthorized approval server-side", async () => {
    const cookie = await demo();
    const deals = (await call("GET", "deals?search=Acme", { cookie })).json.data;
    const r = await call("POST", "debrief", { cookie, body: { dealId: deals[0].id, format: "txt", text: sample("acme-discovery").transcript } });
    expect(r.status).toBe(200);
    await call("POST", "demo/role", { cookie, body: { role: "rep" } });
    const denied = await call("POST", `approvals/${r.json.data.proposalId}/confirmation`, { cookie, body: {} });
    expect(denied.status).toBe(403);
    expect(denied.json.error.code).toBe("forbidden");
  });
  it("accepts a meeting time as a day or as a planned start time", async () => {
    const cookie = await demo();
    const deals = (await call("GET", "deals?search=Acme", { cookie })).json.data;
    const text = sample("acme-discovery").transcript;
    for (const [i, heldAt] of ["2026-11-20", "2026-11-20T04:30:00.000Z", "2026-11-20T10:00:00+05:30"].entries()) {
      // A different transcript each time, so none is treated as a resubmission.
      const r = await call("POST", "debrief", { cookie, body: { dealId: deals[0].id, format: "txt", text: `${text}\n`.repeat(i + 1), heldAt } });
      expect(r.status, heldAt).toBe(200);
    }
    expect((await call("POST", "debrief", { cookie, body: { dealId: deals[0].id, format: "txt", text, heldAt: "next Tuesday" } })).status).toBe(400);
  });
  it("blocks cross-tenant access by identifier", async () => {
    const owner = await demo();
    const intruder = await demo();
    const deals = (await call("GET", "deals?search=Acme", { cookie: owner })).json.data;
    const r = await call("POST", "debrief", { cookie: owner, body: { dealId: deals[0].id, format: "txt", text: sample("acme-discovery").transcript } });
    for (const path of [`meetings/${r.json.data.meetingId}`, `proposals/${r.json.data.proposalId}`, `deals/${deals[0].id}`]) {
      expect((await call("GET", path, { cookie: intruder })).status).toBe(404);
    }
    expect((await call("POST", "debrief", { cookie: intruder, body: { dealId: deals[0].id, format: "txt", text: sample("acme-discovery").transcript } })).status).toBe(404);
  });
  it("validates requests and returns structured errors without internals", async () => {
    const cookie = await demo();
    const bad = await call("POST", "debrief", { cookie, body: { dealId: "nope", format: "exe", text: "" } });
    expect(bad.status).toBe(400);
    expect(bad.json.error.requestId).toBeTruthy();
    expect((await call("GET", "meetings/not-a-uuid", { cookie })).status).toBe(400);
    expect((await call("GET", "nothing", { cookie })).status).toBe(404);
  });
  it("accepts uploads and rejects wrong types", async () => {
    const cookie = await demo();
    const upload = async (name: string) => {
      const form = new FormData();
      form.set("file", new File(["Dana (Customer): we need this to work reliably."], name));
      return call("POST", "transcripts/file", { cookie, form });
    };
    expect((await upload("ok.txt")).json.data.format).toBe("txt");
    expect((await upload("bad.exe")).status).toBe(415);
  });
  it("rate limits repeated demo creation", async () => {
    let last = 200;
    for (let i = 0; i < 25 && last === 200; i++) last = (await call("POST", "demo/start")).status;
    expect(last).toBe(429);
  });
});
