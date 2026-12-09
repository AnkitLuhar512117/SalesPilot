# Known limitations

## Not verified
| Item | State |
|---|---|
| Live AI calls | Made by hand on 5 December 2026: pre-meeting briefs, three Copilot questions and two analyses of the Harbourline sample. Results varied between the two analyses. Whisper transcription and Prompt Guard screening are tested only against a fake HTTP layer |
| Phone code with a real phone | Never tried with an authenticator app on a phone. The codes match the RFC 6238 test values, and the browser run computed them with a script |
| Real Google sign-in and Calendar | Never run. Tested only with fake Google responses |
| Account email | Never sent through a real SMTP server. Tested with a captured outbox |
| MCP clients | Tested with the official SDK client (Vitest, and over real HTTP against a production build) and with the real Claude Code CLI against a production build; not with Cursor or VS Code, and not yet against the deployed site |
| Neon or any server PostgreSQL | Migrations, sign-up, sign-in, a meeting plan and tenant isolation checked by hand on Neon (PostgreSQL 18) on 6 December 2026. The automated tests still use embedded PGlite |
| Deployment | Not performed; there is no public URL |
| Performance, load, accessibility | Not measured or audited |
| Security | No independent assessment |

## Product
- Only the built-in CRM works. HubSpot, Salesforce and Dynamics are drafts.
- Recordings are transcribed by Groq Whisper with timestamps but no speaker names; add `Name:` labels before the debrief. On Vercel, request bodies over about 4.5 MB are rejected before they reach the app, so long recordings must be trimmed or compressed. Scanned PDFs are not supported.
- Groq analysis accepts about 11,000 transcript characters and perhaps a few dozen analyses per day for the whole site.
- Signed-contract artifacts are honoured by the policy engine but cannot be uploaded in the UI.
- Deals cannot be closed as lost through a proposal.
- Email and short-message drafts are saved, never sent by SalesPilot. "Open in Gmail" and "Other email app" only open a pre-filled draft. Logging a follow-up records the user's word that they sent it; nothing checks.
- Times are shown in each person's time zone (default Asia/Kolkata, set in Settings).
- Calendar booking is one-way: SalesPilot creates, updates and cancels its own events in the person's Google Calendar. It does not read the calendar, so meetings planned elsewhere are not imported and changes made in Google are not synced back.
- While the Google consent screen is in testing mode, only listed test users (up to 100) can sign in, and Google expires their refresh tokens after 7 days, so the calendar has to be reconnected weekly.
- The pre-meeting brief uses only the CRM, the user's notes and documents added for sales prep. It does no web research.
- Attendees are matched to CRM contacts by exact name after normalising spaces and case, so nicknames and spelling differences are missed.
- Password reset and email verification need SMTP. No second factor at sign-in and no organization deletion for standard accounts.
- Contact messages are stored for the owner console; nothing is emailed, and there is no delete button.
- Beam answers only from a written FAQ; the Rep Copilot is the chat assistant.
- The Copilot reads only through eight fixed tools; it cannot search transcripts' full text or the web, and keeps no conversation history between visits.
- The two-person rule does not apply when a person is the only approver in the workspace.
- AI run records have no organization-wide report screen.
- The MCP server is stateless: no server notifications, resumable streams or OAuth; it uses personal access tokens.
- The client brain map shows at most 12 items per branch.
- A new company is matched against existing clients by name only; a different spelling can still create a duplicate.

## Accuracy
- The rules-only reader is a keyword matcher for English. It will miss and mislabel statements.
- Live exchange rates are the European Central Bank's daily reference rates, served free by Frankfurter (two addresses, tried in turn), refreshed at most twice a day. They are not trading rates. The ECB publishes about 30 currencies; AED, SAR, QAR, OMR, BHD and JOD are added at their fixed US-dollar pegs. Other currencies have no live rate and are left out of totals and named. The pages say only "Live rates". If neither answers, the last rates are kept and marked out of date. Free sources can change their terms or stop; admins can switch to rates set by hand.
- Rescheduling or cancelling emails go only to attendees with an email address on the plan, and only when the box is ticked; the SalesPilot address sends them, with replies going to the organiser. Whether a mail app moves the event depends on the app accepting the calendar update.
- After every analysed call a next meeting is drafted, even when one is already planned for that deal, so a deal can show a draft next to a planned meeting. Delete or confirm the one you don't need.
- Showcase data is fictional and is processed by the rules engine, not the AI, so its extracted facts reflect the rules engine's coverage. Deal values from meetings are budgets: a deal's own value is only set by sample data, so totals of deals created from transcripts stay at zero until a value is added.
- A month with no day ("push the signature to February") is read as the last day of that month and marked as an assumption. Phrases with no month at all ("in a few weeks", "after Diwali") are not read as dates.
- Evidence verification proves a quote exists and who said it, not that it means what the category claims.
- Summary and email wording is not semantically verified.
- Speaker side is inferred from labels and contact names or set by the user, and is trusted.
- Injection detection is heuristic.
- Money parsing covers USD, INR, EUR and GBP; date parsing covers common English forms.
- Risk, reliability and slip scores are fixed-weight rules, not predictions, and are not validated against outcomes. “Likely to slip” means enough warning signs are on the record, not a measured probability.

## Operations and security
- A person who loses their phone and all ten backup codes needs a workspace admin to reset their phone code. A sole admin in that position needs the site operator (`npm run mfa:reset`). SalesPilot has no support desk of its own.
- Backup codes are shown once. SalesPilot can't show them again, only make new ones (which needs a current code).
- The phone code protects approvals only, not sign-in.
- The guided tour is remembered per person per browser. It shows again on a new browser or after clearing site data; it can be closed at once or started from the **Tour** button.
- Retention purge runs only when someone starts a guest workspace.
- Deleting a meeting does not remove approved CRM values, their history (which can contain quoted text) or audit events.
- PII masking is pattern-based and leaves names and business content.
- Card numbers (13 to 19 digits that pass the Luhn check), API keys, database addresses and ID numbers (US SSN, Aadhaar, PAN) are cut to their last 4 characters in proposed CRM values. Other account numbers (an AWS account id, a bank account, an IBAN) are not recognised and reach the proposal whole. The mask applies to what SalesPilot proposes; a person who edits a proposal can type any value, and the full number stays in the stored transcript and its evidence quotes.
- Contact details from a call are matched to a person by rules (the address itself, "my email", the name just before it, a list of names and addresses in the same order). A line that names nobody leaves the detail without an owner, and a bare phone number without a "+", brackets or a word like "call" or "mobile" nearby is not recognised. CRM contacts have no phone field, and changing a contact's email in the CRM is not part of a proposal yet: the meeting page shows the difference, and a person updates the contact.
- CSP allows inline scripts.
- The audit chain is tamper-evident, not protection against a database owner.
- No CI, alerting or backup automation.
- Vercel Hobby is non-commercial; selling the product needs different hosting.

## Teams and database distance
- A workspace is one team. Nobody "reports to" a particular manager: every sales manager, leadership member and admin in the workspace sees and approves the whole workspace's CRM updates.
- Role changes: in a workspace where nobody else qualifies to confirm, the owner's own change applies without a second person (recorded as self-approved). Removing a member needs no confirmation. Handing deals over matches the CRM's deal owner by the person's display name, so a deal whose owner name was typed differently is not moved. Confirmation emails go only to verified addresses; everyone sees waiting requests in Settings either way.
- Each database round trip costs the distance to the database. The database is in Neon's Singapore region; from India a round trip measured about a tenth of a second (US East was about a quarter), so pages take around half a second to a second in local development against Neon. The deployed functions run in Singapore too (`vercel.json`). The first request after Neon has scaled to zero also waits for it to wake. Visitors far from Singapore wait a little longer for each page, but database trips stay short.
