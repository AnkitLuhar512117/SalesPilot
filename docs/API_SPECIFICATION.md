# API specification

Base path `/api/v1`. Route table: [`src/lib/api/routes.ts`](../src/lib/api/routes.ts). No OpenAPI document is generated.

## Conventions
- Success: `{ "data": … }`. Failure: `{ "error": { "code", "message", "details?", "requestId" } }`.
- Authentication: `sp_session` cookie (HttpOnly, SameSite=Lax, Secure over HTTPS). Personal access tokens work only on the MCP endpoint `/api/mcp` ([MCP guide](MCP_GUIDE.md)), not on `/api/v1`.
- Every non-GET request needs header `x-sp-request: 1`; if an `Origin` header is present it must match the host.
- JSON bodies are validated strictly where an object schema is shown; unknown fields are rejected.
- Rate limits: 240 requests per minute per IP, 60 writes per minute per session, plus per-route limits.

## Endpoints
Permission "session" means any signed-in member; services may apply further checks.

| Method | Path | Permission | Body or query | Result |
|---|---|---|---|---|
| GET | `health` | public | | status |
| POST | `demo/start` | public | | new demo workspace and cookie |
| POST | `demo/role` | session (demo only) | `role` | switches role |
| DELETE | `demo` | session (demo only) | | deletes the workspace |
| POST | `demo/reset` | session (demo only) | | a fresh guest workspace with new sample data; the old one is deleted |
| POST | `auth/login` | public | `email`, `password` | cookie |
| POST | `auth/register` | public unless `ALLOW_SIGNUP=false` | `organizationName`, `displayName`, `email`, `password`, `role` (`rep`, `manager` or `leadership`), `inviteToken?` (joins that workspace instead) | cookie |
| POST | `contact` | public, rate limited | `name`, `email`, `message`, `website?` (bot trap, leave empty) | `received` |
| POST | `workspace/samples` | `transcript.process` | | adds sample companies to an empty workspace |
| POST | `auth/logout` | public | | clears cookie |
| GET | `auth/me` | session | | user and organization |
| GET | `organizations/members` | `crm.read` | | members |
| POST | `organizations/members` | `org.manage` | `displayName`, `email`, `password`, `role` | adds a member |
| GET | `accounts`, `contacts` | `crm.read` | `search` | records |
| GET | `deals` | `crm.read` | `search`, `stage`, `limit`, `offset` | records |
| GET | `deals/:id` | `crm.read` | | deal, activities, history |
| POST | `deals` | `transcript.process` | `accountName`, `dealName`, `contactName?` | `dealId` |
| POST | `transcripts/file` | `transcript.process` | multipart `file` | `format`, `text` |
| POST | `transcripts/preview` | `transcript.process` | `dealId`, `format`, `text`, `speakerSides?` | segments, warnings, flags |
| POST | `debrief` | `transcript.process` | preview fields plus `title?`, `heldAt?`, `planId?`, `mode` (`demo` or `groq`) | `meetingId`, `proposalId`, `replay`, `engine`, `engineNote`, `nextPlanId`. `heldAt` is a day (`2026-12-05`) or a start time with an offset (`2026-12-05T04:30:00Z`); a future time is treated as now. A `planId` must belong to the same deal and not be used yet; the plan is marked held |
| GET | `meetings`, `meetings/:id` | session | `limit`, `offset` | meetings |
| GET | `evidence/:id` | session | meeting id | evidence list |
| PUT | `meetings/:id/email` | session (service requires `transcript.process`) | `subject`, `body` | saves the draft; nothing is sent |
| POST | `meetings/:id/follow-up/log` | `transcript.process` | `channel` (`email` or `message`) | records once that a person sent the follow-up; adds a vendor-side note to the deal. A second call returns `conflict` |
| DELETE | `meetings/:id` | `data.delete` | | deletes meeting data |
| GET | `proposals` | session | `status`, `limit`, `offset` | list |
| GET | `proposals/:id` | session | | proposal and current violations |
| PATCH | `proposals/:id` | `proposal.edit` | `revision`, `changes[]` (`id`, `proposedValue?`, `included?`) | new revision, violations |
| POST | `approvals/:id/confirmation` | `proposal.approve` | | `code`, `method`, `expiresAt`, `revision`. With `method: "authenticator"`, `code` is `null`: the person types the code from their phone |
| POST | `approvals/:id/approve` | `proposal.approve` | `code`, `confirm: true`, `note?` | `status`, `reference`, `message` |
| POST | `approvals/:id/reject` | `proposal.approve` | `note?` | rejected |
| GET | `crm/integrations` | `crm.read` | | integration status |
| GET | `risks`, `actions`, `reliability` | session | | deterministic reports |
| GET | `audit`, `audit/verify` | `crm.read` | `action`, `limit`, `offset` | events; chain check |
| GET | `usage` | session | | shared AI allowance |
| POST | `prep` | session | `dealId`, `mode` | cited brief |
| GET | `plans` | `crm.read` | `dealId?` | meeting plans |
| POST | `plans` | `transcript.process` | `dealId` or `newCompany` (`accountName`, `dealName`, `industry?`), `title`, `scheduledAt`, `durationMinutes?`, `attendees[]` (`name`, `role?`, `side`), `agenda?`, `companyNotes?` | `planId`, `dealId`. A new company creates an account, a discovery-stage deal and customer contacts |
| GET | `plans/:id` | `crm.read` | | plan with its brief and linked meeting |
| POST | `plans/:id/prepare` | `crm.read`, rate limited | `mode` | brief: questions, risks, next actions, attendee checks, agenda, facts with sources |
| POST | `plans/:id/cancel` | `transcript.process` | `notifyAttendees?`, `reason?` (300 characters) | `{ cancelled, calendarUpdated, mail }`; cancels the calendar event if booked, otherwise emails attendees a calendar cancellation when `notifyAttendees`. `mail` is `{ emailed, withoutEmail, mailConfigured }` or null |
| POST | `plans/:id/reschedule` | `transcript.process` | `scheduledAt` (ISO with offset, in the future), `durationMinutes?`, `reason?`, `notifyAttendees?` | `{ calendarUpdated, mail }`; planned or draft meetings only. Guests can't notify. Audited as `plan.rescheduled` |
| GET | `reports/slip` | `pipeline.oversee` | `window` (days 1–365, default 90, or `all`) | deals at risk of slipping, with reasons, totals by reason and by owner |
| POST | `prep/documents` | `transcript.process` | `accountId`, `kind`, `title`, `content` | adds a source |
| GET | `tools` | `crm.read` | | tool descriptions |
| POST | `tools/:name` | per tool (`crm.read`) | tool arguments | tool result |

### Added in this release
| Method | Path | Permission | Body or query | Result |
|---|---|---|---|---|
| POST | `auth/google/complete` | signed cookie from Google sign-in | `organizationName`, `role` | finishes a new Google sign-up |
| POST | `auth/verify`, `auth/verify/resend` | public / session | `token` | email verification |
| POST | `auth/reset/request`, `auth/reset/confirm` | public, rate limited | `email`; `token`, `password` | password reset |
| PATCH | `profile` | session | `displayName?`, `timeZone?` (IANA) | ok |
| GET, POST | `workspaces`, `workspaces/switch` | session | `organizationId` | workspaces you belong to; switch |
| GET | `team` | session | | members and roles |
| PATCH | `team/:id` | `org.manage` or `team.invite` (see Security model) | `role`, `handOverTo?` (member id), `reason?` (300 characters) | asks for a role change: `requestId`, `status` (`pending`, or `approved` when the owner's change has nobody else to confirm it), `waitingFor`, `notified`, `selfApproved` |
| GET | `team/:id/impact` | `org.manage` or `team.invite` | | open deals and waiting proposals of that person |
| DELETE | `team/:id` | `org.manage` | query `handOverTo?` | removes the member now; open deals go to `handOverTo` |
| GET | `role-changes` | session | | requests with status, who asked, who can confirm, `canDecide`, `canCancel` |
| POST | `role-changes/:id/decision` | a confirmer (never the asker or the person) | `approve`, `note?` | `status`, `handedOver` |
| POST | `role-changes/:id/cancel` | the asker, or the workspace owner (not for their own change) | | withdrawn |
| GET, POST | `invites` | `team.invite` | `email`, `role` | invitations; `link`, `emailed` |
| DELETE | `invites/:id` | `team.invite` | | revoked |
| GET | `invites/describe` | public, rate limited | `token` | workspace, inviter and role |
| POST | `invites/accept` | session | `token` | joins the workspace |
| GET, POST | `tokens` | session (not guests) | `name`, `scope` (`read`, `read_write`), `days` (1–90) | MCP tokens; the token is returned once |
| DELETE | `tokens/:id` | session | | revoked |
| GET, DELETE | `calendar` | session | | Google Calendar status; disconnect |
| POST | `copilot` | `crm.read`, 30 per 10 minutes | `messages[]` (`role`, `content`), `mode` | `answer`, approval `cards`, `links`, `engine`, `toolsUsed` |
| GET | `clients`, `clients/:id` | `crm.read` | `search` | client list; brain map branches and timeline |
| GET | `runs/:id` | `crm.read` | | latest orchestrator run for a plan or meeting |
| POST | `transcripts/audio` | `transcript.process` | multipart `file`, `language?` | timestamped transcript text (Groq Whisper) |
| GET | `accounts/similar` | `crm.read` | `name` | existing clients with a similar name |
| PATCH | `plans/:id` | `transcript.process` | `title?`, `scheduledAt?`, `attendees?`, `agenda?`, `clientContext?`, `confirm?`, `notifyAttendees?` | updated plan; updates the calendar event if booked |
| GET | `plans/:id/booking` | `crm.read` | | booking check and calendar status |
| POST | `plans/:id/book` | `transcript.process`, 20 per hour | `sendInvites` | Google Calendar event with a Meet link |
| GET | `plans/:id/ics` | `crm.read` | | `.ics` calendar file |
| GET | `mfa` | session | | `enabled`, `enabledAt`, `required`, `canRequire`, `backupCodesLeft`, `mustEnroll` |
| POST | `mfa/setup` | session (not guests), 10 per hour | `code?`: when a phone code is already on (moving to a new phone), a current code or a backup code | `secret` (shown once), `uri` (`otpauth://`), `qr` (PNG data URL), `moving` |
| POST | `mfa/confirm` | session, 10 per 10 minutes | `code` from the new phone | `enabledAt`, `moved`, `backupCodes` (10, shown once; earlier ones stop working) |
| POST | `mfa/backup-codes` | session, 10 per 10 minutes | `code` (phone or backup) | `backupCodes` (10, shown once; earlier ones stop working) |
| POST | `mfa/disable` | session, rate limited | `code` (phone or backup) | turns it off |
| POST | `team/:id/mfa-reset` | `org.manage` (not guests, not yourself) | | resets a teammate's phone code; they must set it up again before approving |
| POST | `companies` | `transcript.process` | `accountName`, `dealName`, `industry?`, `website?`, `confirm?` (a similar company exists and this is a different one), `people?` (customer speakers: `name`, `role?`) | `dealId`, `contacts`: a new company, a deal in Discovery and its contacts, for a transcript of a call with a new client. Refused with `conflict` when the name matches a company already in the CRM, unless `confirm` |
| POST | `transcripts/preview` | `transcript.process` | `dealId?` or, for a new company, `accountName?`; `format`, `text`, `speakerSides?` | speakers with their sides and job titles, read from the labels |
| GET | `currency` | session | | `target` (what this person sees totals in), `base` (workspace currency), `rates`, `ratesUpdatedAt`, `ratesUpdatedBy` (for live rates, the source), `chosen`, `mode` (`live` or `manual`), `source` (`{ name, url }` for live rates), `stale`, `liveUnavailable`, `manualRates`, `manualUpdatedAt` |
| PUT | `currency/display` | session | `currency`: a three-letter code, or `null` for the workspace currency | the view above. A code with no rate falls back to the workspace currency |
| PUT | `currency/workspace` | `org.manage` (not guests) | `base`, `mode?` (`live` or `manual`, default `manual`), `rates` (`{ "USD": 84.2 }`: one unit's worth in `base`; the fallback in live mode) | the view above; audited as `org.currency_updated` |
| POST | `currency/refresh` | `org.manage` | | fetches live rates now (6 an hour per workspace); 502 if no source answers, keeping the old rates |
| POST | `workspace/showcase` | `transcript.process` | | loads the fictional showcase companies and meetings; 409 if already loaded |
| PUT | `mfa/required` | `org.manage` (not guests) | `required` | whether every approver needs a phone code |

Wherever a phone code is asked for (including `approvals/:id/approve` with `method: "authenticator"`), a backup code such as `K7QFM-2XRAD` is accepted in its place, once. `GET team` adds `phoneCode` (`on`, `off` or `reset`) for people with `org.manage`.

`POST plans` also accepts `attendees[].email`, `clientContext` (`goals`, `investment`, `other`), `newCompany.website` and `confirmNewCompany`. `GET plans` accepts `accountId`.

Google sign-in also uses `GET /api/auth/google?invite=` and `GET /api/google/calendar/connect?returnTo=`.

## Read-only tools
`search_accounts`, `search_contacts`, `search_deals`, `list_meetings`, `read_transcript`, `read_summary`, `list_proposals`, `read_proposal`, `read_audit_history`, `read_risk_report`, `read_reliability_metrics`. They use the same web session. This is **not** a Model Context Protocol server.

## Error codes
| Code | Status |
|---|---|
| `bad_request` | 400 |
| `unauthenticated` | 401 |
| `forbidden` | 403 |
| `not_found` | 404 |
| `conflict` | 409 |
| `expired` | 410 |
| `payload_too_large` | 413 |
| `unsupported_media` | 415 |
| `policy_violation` | 422 |
| `rate_limited` | 429 |
| `provider_error` | 502 |
| `internal_error` | 500 |

## Example
```bash
curl -c jar -X POST http://localhost:3000/api/v1/demo/start -H "x-sp-request: 1"
curl -b jar http://localhost:3000/api/v1/deals
```

## Google sign-in
Browser redirects outside `/api/v1`:

| Method | Path | Result |
|---|---|---|
| GET | `/api/auth/google` | Stores state, nonce and PKCE verifier in a short-lived HttpOnly cookie and redirects to Google |
| GET | `/api/auth/google/callback` | Verifies the answer, sets the session cookie and redirects to `/app`; failures return to `/login` with a fixed notice |
