# Database design

PostgreSQL. Source of truth: [`db/migrations`](../db/migrations).

## Relationships

```mermaid
erDiagram
  organizations ||--o{ organization_members : has
  users ||--o{ organization_members : joins
  users ||--o{ sessions : opens
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : in
  organizations ||--o{ accounts : owns
  accounts ||--o{ contacts : has
  accounts ||--o{ deals : has
  accounts ||--o{ documents : has
  deals ||--o{ deal_history : records
  deals ||--o{ activities : logs
  deals ||--o{ meetings : holds
  deals ||--o{ risk_signals : raises
  deals ||--o{ next_best_actions : suggests
  meetings ||--o{ activities : creates
  meetings ||--o{ meeting_participants : includes
  meetings ||--o{ transcripts : has
  transcripts ||--o{ transcript_segments : contains
  transcripts ||--o{ evidence_sources : provides
  evidence_sources ||--o{ evidence_quotes : yields
  transcripts ||--o| meeting_summaries : summarised
  transcripts ||--o| follow_up_emails : drafts
  transcripts ||--o| crm_proposals : produces
  crm_proposals ||--o{ proposal_changes : contains
  evidence_quotes ||--o{ proposal_changes : supports
  crm_proposals ||--o{ approvals : decided
  crm_proposals ||--o{ approval_tokens : confirms
  crm_proposals ||--o{ crm_sync_jobs : syncs
  crm_proposals ||--o{ crm_sync_conflicts : conflicts
  deals ||--o{ meeting_plans : plans
  meeting_plans |o--o| meetings : held_as
  organizations ||--o{ audit_events : audits
  organizations ||--o{ agent_runs : governs
```

`proposal_changes.evidence_quote_id`, `agent_runs.transcript_id` and `deal_history.proposal_id` are logical references without a foreign key.

## Table groups
| Group | Tables |
|---|---|
| Identity | organizations, users, roles, permissions, role_permissions, organization_members, sessions, demo_sessions |
| Protection (global) | rate_limit_buckets, ai_reservations, system_flags |
| Site (global) | contact_messages |
| CRM | deal_stages, accounts, contacts, deals, deal_history, activities, documents |
| Conversation | meeting_plans, meetings, meeting_participants, transcripts, transcript_segments, evidence_sources, evidence_quotes, meeting_summaries, follow_up_emails |
| Approval | crm_proposals, proposal_changes, approvals, approval_tokens |
| Integration | crm_connections, crm_sync_jobs, crm_sync_conflicts |
| Governance | agent_runs, usage_events, risk_signals, next_best_actions, audit_events |

## Integrity rules
| Constraint | Purpose |
|---|---|
| Composite foreign keys `(organization_id, …)` | A row cannot reference another tenant's parent |
| `transcripts UNIQUE (organization_id, deal_id, content_hash)` | Replay protection |
| `crm_proposals UNIQUE (organization_id, deal_id, transcript_id)` and a deterministic id | One proposal per transcript |
| `crm_sync_jobs UNIQUE (organization_id, idempotency_key)` | One job per proposal revision |
| Partial unique index on open `risk_signals` | One open signal per rule and deal |
| Partial unique index on `meeting_plans.meeting_id` | A plan is fulfilled by at most one meeting, and a meeting fulfils at most one plan |
| Trigger on `audit_events` | No updates; deletes only during an explicit tenant purge |
| `audit_events`, `approvals`, `deal_history` grant SELECT and INSERT only | The application role cannot rewrite history directly |

Deleting a meeting cascades to its transcript, segments, evidence, summary, email, proposal, approval rows and transcript-derived activities. CRM values already approved, their `deal_history` rows and audit events remain.

## Row-level security
Every tenant table has `ENABLE` and `FORCE ROW LEVEL SECURITY`. Policy `tenant_isolation` restricts role `salespilot_app` to `organization_id = current_setting('app.org_id')`. Tenant work runs as:

```sql
BEGIN;
SELECT set_config('app.org_id', '<uuid>', true);
SET LOCAL ROLE salespilot_app;
-- queries
COMMIT;
```

Policy `owner_access` lets the owning role migrate, resolve sessions and purge tenants. Global tables (identity and protection) are not granted to the application role, apart from read access to reference data.

## Migrations
`0015_leadership_meetings.sql` gives leadership `transcript.process` back (plan meetings, add calls).

`0014_role_menus_and_tours.sql` adds `role_change_requests` (who, from and to which role, who asked, an optional deal handover and reason, status `pending`/`approved`/`rejected`/`cancelled`/`expired`/`outdated`, who decided and their note, `self_approved`, `expires_at`), with a unique partial index so a person has at most one pending request. Like `organization_members`, it is not granted to the application role: only the server's team code reads and writes it, always filtered by workspace. It also adds `users.tour_seen_roles`, the roles whose tour the person has finished.

`0011_client_time_zone.sql`, `0012_meeting_purpose.sql` and `0013_tour_seen.sql` add the client's time zone on the company, the meeting's one-line purpose, and when the tour was first finished.

`0008_display_currency.sql` adds `organizations.base_currency`, `fx_rates` (typed by an admin), `fx_updated_at` and `fx_updated_by`; `users.display_currency`; and `deals.amount_currency`, so a deal value keeps its own currency (existing values are set to their budget currency, or USD, which is how they were shown before). Stored amounts are never converted.

`0009_reschedule_cancel.sql` adds to `meeting_plans`: `previous_scheduled_at`, `reschedule_count`, `change_reason` (the reason given for the last move or the cancellation), `cancelled_at`, and `ics_sequence`, which goes up with each change so calendar apps treat the newest update as current.

`0010_live_exchange_rates.sql` adds `fx_live`, a single shared row of rates per US dollar with their source and publication time (public data, not tenant data, read and written only by the server), and `organizations.fx_mode` (`live` or `manual`). Workspaces that had already typed rates are set to `manual`.

`0007_mfa_recovery.sql` adds `users.totp_recovery` (keyed hashes of the unused backup codes) and `users.totp_must_enroll` (set when an admin or the site operator resets someone's phone code).

`0006_approval_authenticator.sql` adds the phone code for approvals: `users.totp_secret` and `users.totp_pending` (sealed with AES-256-GCM), `users.totp_enabled_at`, `users.totp_last_step` (stops a code being used twice), `organizations.require_approval_mfa`, and `approval_tokens.method` (`screen` or `authenticator`).

`0005_team_calendar_copilot_mcp.sql` adds the `leadership` role and the `team.invite` permission; `organization_members.is_owner`; `users.time_zone`; `organization_invites` and `email_tokens` (verification and reset, stored hashed); `access_tokens` for the MCP server (hash, scope, expiry, revocation); `google_connections` (encrypted refresh token per user); the `draft` plan status and plan columns for client context, the source meeting, the calendar event, Meet link and booking; follow-up `recipients`; `pipeline_runs`, the orchestrator's step log; and `ai_reservations.model`. New tenant tables get forced row-level security.

`0004_meeting_plans.sql` adds `meeting_plans` (deal, time, length, attendees, agenda, company notes and an injection flag, status `planned`/`held`/`cancelled`, the stored brief and which engine wrote it, the meeting that fulfilled it), with tenant row-level security. Deleting the meeting sets `meeting_id` back to null; deleting the deal deletes its plans. It also adds `short_message`, `logged_at` and `logged_by_name` to `follow_up_emails`, and the `pipeline.oversee` permission for managers and admins.

`0003_identity_and_contact.sql` adds `users.email_verified`, `users.google_sub` (unique) and `contact_messages`, which the application role cannot read.

Files in `db/migrations` apply once, in name order, recorded in `schema_migrations`. PGlite applies them automatically. For a server database run `npm run db:migrate`: it reads `.env.local` (variables already set win) and uses `DATABASE_URL_UNPOOLED` when present, otherwise `DATABASE_URL`. There are no down migrations.
