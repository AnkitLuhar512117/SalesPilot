# Security model

No penetration test or independent assessment has been performed, and no certification is claimed.

## Tenant isolation

```mermaid
flowchart TD
  R[Request with session cookie] --> S[Resolve session<br/>organization and role from the database]
  S --> P{Permission for this action?}
  P -->|no| F[403]
  P -->|yes| T[Transaction: set app.org_id<br/>SET LOCAL ROLE salespilot_app]
  T --> RLS[(Row-level security<br/>organization_id = app.org_id)]
  RLS --> K[Composite foreign keys keep references inside the tenant]
```

The organization id comes from the session, never from the request.

## Controls
| Threat | Control |
|---|---|
| Cross-tenant access | Forced row-level security, restricted role, composite keys |
| Session theft | Random token, only its SHA-256 stored; HttpOnly, SameSite=Lax, Secure over HTTPS |
| CSRF | Custom request header plus Origin check |
| Password attacks | scrypt, uniform work for unknown emails, per-IP and per-email limits |
| Privilege escalation | Permissions checked in the dispatcher and again in services |
| Claiming the owner address | Owner status needs a listed address that is confirmed: the emailed confirmation link, a password reset link, or Google sign-in. Until then the account is ordinary and the dashboard says why. Team administrators cannot create accounts for owner addresses |
| Forged Google answer | State, nonce and PKCE; code exchanged server to server; issuer, audience, expiry and verified-email claims checked |
| Account pre-registration | Google sign-in removes an unverified password and its sessions; unverified accounts inside a shared team are not linked |
| Contact form abuse | Per-address and site-wide limits, hidden bot-trap field, input sanitising |
| Unauthorized CRM change | Approval chain in [TRANSCRIPT_TO_CRM_WORKFLOW.md](TRANSCRIPT_TO_CRM_WORKFLOW.md) |
| Prompt injection | [EVIDENCE_AND_SAFETY.md](EVIDENCE_AND_SAFETY.md). Company notes typed into a meeting plan are checked too; flagged notes are left out of the brief, and the brief says so |
| Brief changing the CRM | Preparing a brief only reads. The deal is changed only by an approved proposal |
| Plan misuse | A plan can be linked to one transcript only, of the same deal, inside the same tenant |
| Messages sent on a user's behalf | None. Follow-ups are drafts; logging one only records that a person sent it |
| Malicious files | Extension allow-list, magic bytes, strict UTF-8, size cap, DOCX expansion cap, PDF page cap; files are parsed in memory and not stored |
| SQL injection | Parameterised queries; writable column names come from a fixed allow-list |
| XSS | React escaping; CSP and security headers |
| Secret leakage | Server-only environment variables, redacted logs, fixed error messages |
| Abuse of the shared AI key | Daily, per-session, per-IP, per-minute and concurrency caps; kill switch |
| Someone else approving at an unlocked laptop | Optional phone code for approvals: an authenticator app (RFC 6238, 6 digits, 30 seconds, one step of clock drift allowed). The secret is sealed with AES-256-GCM, shown once as a QR code and key, and only turned on after the person types a matching code. Each code works once. Turning it off needs a current code. An owner or admin can require it for everyone who approves; approvers without it are then refused until they set it up. No SMS, so no cost. Not for guest workspaces |
| Lost phone | Ten one-time backup codes, issued each time a phone is set up and shown once, stored only as keyed hashes (HMAC-SHA256 with `APP_SECRET`). A backup code works in place of the phone code: to approve, to move to a new phone, to make new backup codes or to turn it off. Moving to a new phone needs a current code or a backup code, keeps the old phone working until the new one is confirmed, and replaces all backup codes. A workspace admin can reset a teammate's phone code (never their own); the teammate then can't approve, even by screen code, until they set up a phone again, so a reset never lowers protection. The site operator can do the same from the command line. Each of these is in the audit log |
| Approving your own update | Two-person rule: whoever submitted a transcript cannot approve its proposal while another manager or leader is in the workspace. A person working alone can, and the audit records it as self-approved |
| An AI or tool approving | The Copilot and the MCP server have no approve action. The Copilot only shows an approval card; a person requests a code and types it in the app. Token sessions are refused `proposal.approve` and `proposal.edit` |
| Stolen MCP token | Tokens (`spk_…`) are random, stored only as SHA-256, expire within 90 days, can be revoked, are limited to 10 per person and 120 requests a minute. Read-only tokens get only read permissions. Requests with a foreign `Origin` are refused |
| Copilot prompt injection | Questions are screened by Groq Prompt Guard; the model can only call fixed read tools under the asker's permissions; tool output is clipped and treated as data |
| Invitation misuse | Invitation links are random, stored hashed, single-use, bound to one email address and expire in 7 days. Managers and leadership can invite up to their own seniority; only the workspace owner can invite an admin. A newer invitation replaces an open one |
| Calendar access | The `calendar.events` scope is asked for only when a person connects their calendar. Google access and refresh tokens are encrypted with a key derived from `APP_SECRET`. Nothing is booked or sent until the person confirms; invitations are sent by Google only when they tick the box |
| Account emails | Links and names only, never transcript text or CRM values. Reset and verification links are single-use and short-lived; a reset request answers the same for unknown addresses |
| Audit tampering | Append-only grants and trigger, per-organization hash chain, verification endpoint |

## Roles
| Permission | Sales person (rep) | Sales manager | Leadership | Admin |
|---|:-:|:-:|:-:|:-:|
| `crm.read` | ✓ | ✓ | ✓ | ✓ |
| `transcript.process` (plan meetings, transcripts, follow-ups) | ✓ | ✓ | ✓ | ✓ |
| `proposal.edit`, `proposal.approve`, `data.delete` | | ✓ | ✓ | ✓ |
| `pipeline.oversee` (deals-at-risk view) | | ✓ | ✓ | ✓ |
| `team.invite` | | ✓ | ✓ | ✓ |
| `org.manage` | | | | ✓ |

The person who created a workspace also gets `org.manage` and `team.invite`, whatever sales role they chose. Sign-up offers sales person, sales manager or leadership for the workspace you create; joining someone else's workspace takes an invitation, which sets the role. Admin comes only by invitation from the owner.

### Role changes
A role change is a request until someone confirms it. The confirmer must rank above the person's current role and at least as high as the new one (sales person 1, sales manager 2, leadership 3, admin 4); anything to or from admin needs the workspace owner. The person who asked and the person it is about never confirm. When nobody else in the workspace qualifies, the owner is asked; when the owner asks and nobody else qualifies, the change applies at once and the audit marks it self-approved. Everything is re-checked when the decision is made: the person still holds the old role, the confirmer still qualifies, and the workspace keeps at least one sales manager, leadership member or admin while it has other members. One open request per person; requests expire after 7 days. Losing approval cancels unused confirmation codes. Every step is audited.

Removing a member is immediate (admins and the owner), since the usual reason is that the person has left.

## Site owner
The owner console reads names, emails, workspace names, roles, counts and contact messages across the site. It does not read other workspaces' transcripts or CRM records. Whoever holds the database credentials can access everything.

Guest visitors can switch their own role inside their own workspace to observe enforcement. A guest workspace has one person, so the two-person rule lets the guest approve their own proposal, and the audit records it as self-approved.

## Known weaknesses
- CSP permits inline scripts (Next.js bootstrap).
- No second factor at sign-in (the phone code protects approvals only) and no session management screen. Email verification and password reset work only when SMTP is configured.
- Someone can register another person's (non-owner) address with a password. A later Google sign-in takes a solo workspace over; in a shared team it is refused, so that address cannot use Google sign-in.
- The ID token comes directly from Google's token endpoint over HTTPS and its claims are checked; its signature is not separately verified.
- IP-based limits depend on the host's forwarded headers; shared networks share limits, and rotating addresses evade them.
- The hash chain detects edits but cannot stop someone with owner access to the database from rewriting the whole chain.
- The application connects as the database owner and drops to the restricted role per transaction. Code that skips `withTenant` is not isolated; `asSystem` use is limited to authentication, quotas, migration and purge, and needs care in review.
- Row-level security is tested automatically on embedded PGlite. On Neon it was checked once by hand: a second workspace got 404 for the first one's meeting plan. There is no automated test against Neon.
- Dependency audit: `npm audit` reported no known vulnerabilities on 4 December 2026. Re-run it regularly.

## Reporting and response
For a suspected key leak: revoke the Groq key, rotate `APP_SECRET` (invalidates outstanding confirmation codes and IP hashes) and the database password, redeploy, and review logs and the audit trail. Report vulnerabilities privately to the repository owner rather than in a public issue.
