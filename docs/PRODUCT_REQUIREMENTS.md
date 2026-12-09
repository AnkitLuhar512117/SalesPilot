# Product requirements

## Constraints
- Budget ₹0: no paid hosting, database, AI, monitoring, domain or integration; no automatic upgrades. When a quota runs out the app degrades safely.
- Groq is the only real inference provider. The only fallback is a deterministic engine that is labelled as such.
- The Groq key stays server side.

## Business safety rules
Each rule is enforced in deterministic code and covered by tests.

| # | Rule | Enforced in | Test file |
|---|---|---|---|
| 1 | Quotes must exist verbatim in the cited segment | `guardrails/evidence.ts` | guardrails |
| 2 | Requirements, commitments, budget and buying intent need customer-originated evidence | `guardrails/evidence.ts` | guardrails |
| 3 | Sales statements cannot prove customer commitments | `guardrails/evidence.ts` | guardrails |
| 4 | A stage advances at most one step, with verified exit criteria | `policy/engine.ts` | guardrails |
| 5 | Closed Won needs a customer signed-contract statement or a verified artifact | `policy/engine.ts` | guardrails, workflow |
| 6 | Missing information stays unknown | `proposals/generate.ts` | guardrails |
| 7 | Replaying a transcript creates nothing new | `services/workflow.ts` | workflow |
| 8 | Analysis never updates a deal | `services/workflow.ts` | workflow |
| 9 | Human approval is mandatory | `approvals/service.ts` | workflow, api |
| 10 | Uploads are untrusted; injection is flagged and excluded | `guardrails/injection-detector.ts` | ai-gateway, workflow |
| 11 | Tenants are isolated | row-level security | workflow, api, migration-nonsuperuser |
| 12 | Actions are audited | `audit/service.ts` | workflow |
| 13 | Critical operations are idempotent | `approvals/service.ts`, `crm/simulated.ts` | workflow |

## Functional requirements and status
| Requirement | Status |
|---|---|
| Public demo without sign-up, isolated per visitor, synthetic data, delete option | Done |
| Transcript upload and paste in nine formats | Done |
| AI debrief with Groq | Built; tested against a fake HTTP layer only, **never against the live API** |
| Labelled rules-only analysis | Done |
| Evidence explorer | Done |
| CRM proposals, editing, approval, rejection, conflict handling | Done |
| Simulated CRM write-back | Done |
| Real CRM write-back | Not implemented |
| Pipeline risk, next-best actions, reliability dashboard | Done |
| Sales prep brief with citations | Done |
| Read-only tool interface | Done (plain HTTP, not MCP) |
| MCP server for IDE and terminal agents | Done: `/api/mcp`, tested with the official MCP SDK client ([MCP guide](MCP_GUIDE.md)) |
| Authentication and roles | Done; registration disabled by default |
| Signed-contract artifact upload | Policy supports it; no upload screen |
| Public deployment | Prepared, **not performed** |

## Non-functional requirements
| Area | Target | Evidence |
|---|---|---|
| Cost | ₹0 | [FREE_TIER_LIMITS.md](FREE_TIER_LIMITS.md) |
| Security | Server-side authorization, CSRF protection, strict validation | [SECURITY_MODEL.md](SECURITY_MODEL.md) |
| Privacy | Minimise data sent to the model, expire demo data | [PRIVACY.md](PRIVACY.md) |
| Portability | Standard Next.js server and standard PostgreSQL | [ARCHITECTURE_DECISIONS.md](ARCHITECTURE_DECISIONS.md) |
| Accessibility and mobile | Labelled controls; no horizontal scroll at 375 px on the tested flow | No formal accessibility audit |
| Performance | Not measured | No claim made |
