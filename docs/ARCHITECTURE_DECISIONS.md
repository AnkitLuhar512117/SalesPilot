# Architecture decisions

## Starting point
Repository assessment: the project directory was empty, so there was no existing code or data to preserve. The development machine had Node.js 20.17 on Windows, which is why the toolchain is pinned to versions that run on Node 20.

## ADR-1 One Next.js application
**Decision:** UI and API in one deployable. **Why:** free to host, one language, no cross-service auth. **Trade-off:** analysis is bound by the function time limit; no background workers.

## ADR-2 PostgreSQL with PGlite locally
**Decision:** plain SQL over `pg`, with PGlite embedded for development and tests. **Why:** no install, real Postgres semantics, portable to any host. **Trade-off:** PGlite is not identical to a managed server (it runs as superuser by default; one test re-runs migrations as an ordinary role). On Neon, the migrations and a sign-up, plan and isolation check were run by hand once; the automated tests don't run there.

## ADR-3 Neon Free over Supabase and Cloudflare D1
Neon scales to zero without pausing the project. Supabase Free pauses idle projects, which breaks a portfolio link. D1 is not Postgres and lacks row-level security.

## ADR-4 Vercel Hobby
First-class Next.js support at no cost. **Trade-off:** non-commercial use only under Vercel's fair-use guidelines. Commercial use needs another host.

## ADR-5 Tenant isolation in the database
**Decision:** every tenant table has `organization_id`, forced row-level security and composite foreign keys; tenant queries run under a restricted role. **Why:** a forgotten `WHERE` clause must not leak data. **Trade-off:** each tenant operation is a transaction.

## ADR-6 Self-hosted sessions
**Why:** no third-party auth service, no cost, no extra data processor. **Trade-off:** email verification and password reset need an SMTP account; the authenticator-app code protects approvals, not sign-in.

## ADR-7 The model extracts; code decides
Money, dates, stage changes, risk scores and CRM values are parsed or computed deterministically from verified quotes. A model never supplies the value that gets written without a matching quote.

## ADR-8 Strict structured output, no repair
Groq `json_schema` strict mode plus Zod. Invalid output is retried within a bound and otherwise discarded. Nothing is patched up.

## ADR-9 `openai/gpt-oss-120b` on Groq
Available on the free tier with strict structured outputs. Configurable through `GROQ_MODEL`. Groq retires models, so check their deprecation page.

## ADR-10 A visibly labelled deterministic engine
The site must work with no key and after quota exhaustion. Output is labelled "Basic analysis · rules only, no language model" and passes the same verification as model output.

## ADR-11 Simulated CRM first
No real CRM account is needed to demonstrate governance, and no integration is claimed without testing. The adapter interface isolates a future real connector.

## ADR-12 Read-only tools, not MCP
A small allow-listed HTTP interface. Calling it MCP would require implementing and testing the protocol.

Later: a real MCP server was added beside it at `/api/mcp`, built on the official SDK and tested with the SDK's client ([MCP guide](MCP_GUIDE.md)). The HTTP interface above is still not MCP.

## ADR-13 Limits in Postgres
Rate limits, AI reservations and cooldowns are tables, avoiding a paid or card-gated Redis.

## Risks accepted
| Risk | Consequence |
|---|---|
| Shared Groq key | One visitor's use reduces everyone's allowance; caps limit the damage |
| Heuristic injection detection | Novel phrasing can slip past; later layers must hold |
| Free-tier changes | A provider can change limits or terms; re-verify before deploying |
| Cold starts | The first request after idle time is slower |
