# Privacy

This describes how the software behaves. It is not a legal privacy policy, and no compliance with GDPR or any other regime is claimed. Anyone using it with real data is responsible for their own legal basis, notices and agreements.

**Do not upload confidential or real personal information to a guest workspace or an unassessed deployment.**

## Data stored
| Data | Where | Retention |
|---|---|---|
| Transcript text, speakers, evidence, summaries, email drafts | PostgreSQL | Demo: workspace lifetime (24 h). Accounts: 30 days (`TRANSCRIPT_RETENTION_DAYS`) |
| Original uploaded files | Not stored | |
| CRM records, approved values, deal history | PostgreSQL | Until the organization is deleted |
| Audit events (identifiers and outcomes) | PostgreSQL | Until the organization is deleted |
| AI run records (no content) | PostgreSQL | Until the organization is deleted |
| Account email, name, password hash, Google account identifier | PostgreSQL | Until the organization is deleted |
| Contact form name, email and message | PostgreSQL | Until deleted in the database |
| IP addresses | Only keyed hashes | Rate-limit rows about 2 days, AI reservations 7 days, demo sessions with the workspace |

**Retention is opportunistic.** Expired data is purged when someone starts a new guest workspace, not by a scheduler. On an idle site, expired data remains until then (expired demo workspaces can no longer be accessed).

## Deletion
- **Delete meeting data** removes the transcript, segments, evidence, summary, email draft, proposal and transcript-derived activities. CRM values you approved, their history (which can contain quoted text) and audit events remain.
- **Delete this guest workspace** (Settings) removes the whole guest workspace, including history and audit.
- Standard accounts have no self-service organization deletion yet.
- Provider backups and point-in-time history follow the database provider's own policy.

## Third parties
| Party | Receives |
|---|---|
| Vercel (if deployed there) | Requests and application logs |
| Neon (if used) | The database |
| Google (only if you use Google sign-in) | The sign-in request; it returns name, email and account identifier |
| Groq (Groq analysis only) | Meeting date, speaker names and sides, and segment text with some identifiers masked |

Groq's data page (checked 4 December 2026, https://console.groq.com/docs/your-data) says inference data is not retained by default, may be logged for up to 30 days for reliability or abuse monitoring, that Zero Data Retention is available, and that data is processed in US Google Cloud. It did not address model training. Read the current terms yourself.

## Minimisation limits
Masking is pattern-based: emails, phone numbers, card-like numbers, a few national ID formats and credentials. The model refers to a masked value by its placeholder, and SalesPilot puts the real value back in its answer afterwards; the contact details on the meeting page are read from the stored transcript by code, not by the model. It does **not** remove names, companies, addresses, health details or other sensitive content in free text. Basic analysis sends nothing to any model provider.

## Logging
Structured logs contain events, identifiers, durations and error codes, with string fields redacted. Transcript text, passwords and tokens are not logged. For unexpected server errors the error message is logged after redaction, so review logs before sharing them.

No analytics, tracking cookies or advertising. Cookies are the session cookie and, during Google sign-in, a short-lived handshake cookie. The theme choice and whether Beam has said hello are kept in browser storage.

## What the site owner can see
Names, emails, workspaces, roles, usage totals and contact messages. The owner console does not show other workspaces' transcripts.
