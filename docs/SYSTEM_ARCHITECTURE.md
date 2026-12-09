# System architecture

A single Next.js application with a PostgreSQL database. No queues, caches or object storage: everything the product needs fits in request handlers and tables, which keeps it free to run.

## Overall architecture

```mermaid
flowchart LR
  B[Browser<br/>React pages] -->|HTTPS, session cookie| N
  subgraph N[Next.js server]
    P[Server components] --> S
    A["/api/v1 dispatcher<br/>session · CSRF · rate limit · validation"] --> S
    S[Domain services] --> G[Guardrails and policy engine]
    S --> L[LLM gateway]
    L --> D[rules-only reader]
    S --> H[Approval service] --> C[CRM adapter]
    S --> U[Audit service]
  end
  L -->|redacted text, strict JSON schema| Q[(Groq API)]
  S --> DB[(PostgreSQL<br/>row-level security)]
  C --> DB
  U --> DB
```

## Technology
| Layer | Choice |
|---|---|
| UI and server | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| Validation | Zod 4 |
| Database | PostgreSQL: embedded PGlite locally and in tests, Neon when deployed |
| AI | Groq OpenAI-compatible API, called with `fetch` |
| Auth | Self-hosted sessions, scrypt password hashes |
| Tests | Vitest, Playwright |
| Hosting target | Vercel Hobby |

## Layout
```
db/migrations/        SQL schema
src/app/              pages and the /api/v1 catch-all route
src/components/       shared UI
src/lib/
  api/                request plumbing and route table
  auth/               sessions, roles, demo workspaces
  ai/                 gateway, Groq provider, rules-only reader, output validation
  guardrails/         sanitising, injection detection, redaction, evidence checks
  policy/             stage and field rules
  proposals/          proposal generation
  approvals/          human approval and write-back
  crm/                adapter contract, simulated CRM, draft external mappings
  intelligence/       risk, next actions, reliability, sales prep
  audit/ ratelimit/ observability/ db/ transcripts/ tools/ demo/
tests/  e2e/
```

## Request paths
- **Pages** are server components. They resolve the session and call domain services directly.
- **Mutations** go through `/api/v1`. The dispatcher checks the CSRF header and origin, applies rate limits, resolves the session, checks the route permission, validates the body, and returns structured errors with a request id.
- Services check permissions again, so a page or tool cannot bypass them.

## Trust boundaries
| Source | Treated as |
|---|---|
| Browser input and uploads | Untrusted |
| Transcript and document text | Untrusted data, never instructions |
| Model output | Untrusted until schema, evidence and policy checks pass |
| Application code | The only authority that validates and executes |

## Processing model
Analysis is synchronous within one request. The AI call runs outside any database transaction; results are then persisted in a single transaction guarded by an advisory lock, so concurrent identical submissions produce one record. The write-back is split into: record approval and job, call the adapter, read back, record outcome.

## Scaling notes
The free tiers, not the code, set the ceiling (see [FREE_TIER_LIMITS.md](FREE_TIER_LIMITS.md)). Rate limits and AI reservations live in Postgres so they hold across serverless instances. If volume grew, the first changes would be a job queue for analysis and batched inserts for transcript segments.
