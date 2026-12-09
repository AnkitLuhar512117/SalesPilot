# Operations

## Local commands
| Command | Purpose |
|---|---|
| `npm run dev` | Development server on port 3000 |
| `npm run build`, `npm start` | Production build and server |
| `npm test` | Unit and integration tests |
| `npm run test:e2e` | Browser tests (build first; uses installed Microsoft Edge, or set `E2E_BROWSER_CHANNEL`) |
| `npm run verify` | Type check, tests, build |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |

Local data lives in `.data/pglite`. Stop the server and delete that folder to reset. `PGLITE_DIR` changes the location; `PGLITE_DIR=memory` uses a throwaway database. Embedded PGlite should be opened by one process at a time.

## Monitoring (free only)
- Logs: JSON lines on stdout, visible in the host's log viewer (short retention on free plans). Useful events: `http.error`, `ai.fallback`, `ai.completed`, `rate_limit.exceeded`, `crm.write_failed`.
- Every API error carries a `requestId`.
- Settings page: shared AI requests and tokens today.
- Provider dashboards: Vercel usage, Neon compute and storage, Groq usage.
- There is no alerting. Check the dashboards periodically.

## Runbook
| Symptom | Likely cause | Action |
|---|---|---|
| Results always say Basic analysis | No key, cap reached, cooldown, input too long | Read the reason shown with the result and on Settings |
| "Groq rejected the server credentials" | Bad or revoked key | Replace the key, redeploy |
| "Groq rejected the request" | Retired model or bad request | Check Groq deprecations; set `GROQ_MODEL` |
| First page load slow | Neon waking from idle | Expected |
| Demo "at capacity" | `DEMO_MAX_ACTIVE` (400) reached | Wait for expiry, or lower `DEMO_TTL_HOURS` |
| Errors on every page after deploy | Missing variables or migrations | Check logs, set variables, migrate |
| Database writes fail | Storage or compute quota | Check Neon; do not upgrade automatically; wait or delete data |
| Proposal stuck "applying" | Interrupted request | After 2 minutes request a new code and retry; the write is idempotent |
| Someone lost their phone and backup codes | They can't approve | A workspace admin resets it: **Settings → Team → Reset** next to "Phone code on". If they are the only admin: stop `npm run dev` (it holds the embedded database), or set `DATABASE_URL`, then run `npm run mfa:reset -- their@email`. Confirm who is asking first, outside the app. Either way they set it up again before approving |
| Audit chain reported broken | Data modified outside the application | Preserve a copy and investigate |

## Maintenance
- Monthly: `npm audit`, dependency updates, re-verify free-tier terms and Groq model availability.
- Retention runs when a demo is started; there is no cron job.
- Backups: rely on the database provider's free history window, which is limited. For anything you care about, export with `pg_dump`.
