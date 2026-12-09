# Test report

Run locally on 8 December 2026: Windows 10, Node.js 20.17.0, embedded PGlite. The automated tests use no Groq key and fake Groq and Google responses.

| Check | Command | Result |
|---|---|---|
| Type check | `tsc --noEmit` | Passed |
| Unit and integration | `vitest run` (4.1.12) | **235 passed, 0 failed** (9 December 2026) |
| Production build | `next build` into a separate folder (`NEXT_DIST_DIR=.next-check`) | Succeeded |
| Browser | `playwright test` (1.65.2, Microsoft Edge), against that build | **11 passed, 0 failed** (9 December 2026) |
| Dependency audit | `npm audit` | 0 known vulnerabilities (after adding `qrcode` 1.5.4 for the authenticator QR code) |

| Test file | Tests |
|---|---|
| `guardrails.test.ts` | 38 |
| `workflow.test.ts` | 21 |
| `team-calendar-copilot.test.ts` (roles, invitations, two-person rule, next-meeting draft, run log, access tokens, Google Calendar with a fake Google, Copilot, Client 360, Whisper, screening, MCP through the official SDK client, confirming a draft and booking it in one go with the client's time zone) | 20 |
| `transcripts.test.ts` (including speaker sides from job titles and the company name, and titles like "Customer Success Lead" on the selling side) | 15 |
| `ai-gateway.test.ts` | 12 |
| `loop.test.ts` (meeting plans, briefs, follow-up logging, slip rules, brief accuracy fixes, next-meeting date, customers who joined unplanned, the agreed day on the organiser's clock) | 18 |
| `identity.test.ts` | 8 |
| `api.test.ts` (including the meeting time sent from a plan) | 8 |
| `mfa.test.ts` (RFC 6238 test vector, setup, phone-code approval, replay and wrong-code refusal, workspace requirement, backup codes, moving to a new phone, new backup codes, admin and operator reset) | 8 |
| `currency.test.ts` (money said in a meeting, conversion, settings, new client from a transcript, deals at risk in one currency) | 9 |
| `reschedule.test.ts` (move and cancel, attendee emails with calendar update or cancellation, refusals, audit, each side's time zone, short agenda and the SalesPilot footer, unknown time zones refused) | 8 |
| `live-rates.test.ts` (fake rate sources: fallback source, shared copy, live conversion and note, stale rates, set by hand) | 6 |
| `showcase.test.ts` (10 clients, 30 meetings through the pipeline, loaded once) | 1 |
| `saranvi.test.ts` (the Saranvi Pharma sample: About the client text and sources from the client info sheet, four half-hour calls, approvals, Discovery to Closed Won) | 4 |
| `titles-contact.test.ts` (titles suggested from the sample transcripts, the drafted meeting's title and why, the invitation text, contact-form email and its spam field) | 6 |
| `contact-details.test.ts` (phone formats, masking and putting values back, whose each contact detail is and what was asked, recipients and next-meeting attendees, made-up details caught, the pipeline with a fake AI and with rules only, repeated brief notes) | 18 |
| `db-tls.test.ts` (the database address asks for full certificate checks) | 2 |
| `migration-nonsuperuser.test.ts` | 1 |
| `e2e/demo.spec.ts` | 4 |
| `e2e/site.spec.ts` (sign-up with a chosen role, Beam, cookie choice, owner console, the Flight SP-101 cartoon) | 5 |
| `e2e/loop.spec.ts` (plan, brief, debrief, follow-up, drafted next meeting, deals at risk) | 1 |
| `e2e/copilot.spec.ts` (Copilot in rules mode, client map, guest notices in Settings) | 1 |

## Checked by hand against the live Groq API
On 5 December 2026, with the owner's Groq key on the local build:
- One pre-meeting brief: returned with citations, insights and buying roles. Problems it showed (a false "no next meeting" risk, one person credited with every buying role, a vague agenda line) were fixed and covered by tests.
- Three Rep Copilot questions: answered from tool results, labelled "Answered with Groq" (now "Answered by SalesPilot AI"). The answer used Markdown, which the chat now renders.

Whisper transcription and Prompt Guard screening were not run against the live API. Transcript analysis was, in the run below.

## Sample meetings run through the whole pipeline
On 5 December 2026 the two Kestrel Foods transcripts in [docs/samples](samples/PIPELINE_CHECKLIST.md) were run end to end with the rules engine, in a one-off script against the embedded database. The steps were: new-client plan, brief, transcript, proposal, approval, drafted next meeting, second brief, second transcript, a reviewer's edit and approval. The deal went from Discovery to Qualification to Proposal with the expected values. The run found two problems, both now fixed and covered by tests:
- "No problem." was being read as a pain point.
- A reviewer could not accept the suggested value of a field with conflicting evidence without typing a different one.

The Kestrel samples were not run with the live AI.

A second deal, Stridewell Athletics (a made-up sportswear brand, `docs/samples/04-` and `05-`), was then run the same way. Both deals are now an automated test, `tests/samples.test.ts`, which checks the values the checklist lists. The Stridewell run found seven problems, all fixed and covered by tests:
- In "procurement may push the signature to February", the date reader skipped the verb "may" and then gave up on the sentence, so February was missed and no conflict with 31 January was shown. It now keeps looking, and the close date is flagged as conflicting until a person chooses.
- "Please send us a proposal by 8 January 2027" was read as a timeline, so the proposal's due date was proposed as the close date. A date in a proposal request is no longer a timeline.
- "Rhea Malhotra, our VP Finance, signs off…" gave "VP Finance (individual not named)". The name next to the role is now used, so Kestrel's "Our CFO, Suresh Iyer, …" also gives Suresh Iyer, verified, in meeting 1.
- "Sold out" and "by hand" were not recognised as pain points.
- Without speaker sides or a meeting time sent, the analysis ignored the plan. It now uses the plan's attendees to read sides and the plan's time as the meeting time.
- When a meeting is analysed before its planned day it is recorded as now; the next meeting was then drafted at that time of day. It now keeps the planned time of day.
- The brief repeated "recap" and "agree next steps" lines that the plan's agenda already had, and asked "What is Rhea Malhotra's role in this decision?" about the known decision-maker. A brand-new client's agenda now opens with introductions.

Stridewell was not run with the live AI or in the browser.

A third deal, Saranvi Pharma Distribution (made up, `docs/samples/06-` to `10-`), has four calls of about half an hour each, from discovery to a signed agreement. It runs as `tests/saranvi.test.ts`, which also adds the client info sheet's About the client text and three of its sources and checks they reach the brief. The first run found these, all fixed:
- Sentences describing today's work ("We have to search invoices…", "We need the three warehouses live by…") were read as requirements, "don't worry" as an objection, and "our head of procurement" in an introduction as a procurement step. The transcripts were reworded so the extracted facts are the ones a person would pick; the rules themselves were not changed.
- Rohan Desai, "Customer Success Lead" on the selling side, was read as the customer because his title contains "Customer". Job titles such as Customer Success, Customer Service or Client Partner no longer decide the side; the plan's attendees or the company name do.

Saranvi was not run with the live AI or in the browser. Each transcript is longer than the free plan's 11,000-character limit for AI analysis, so in AI mode it is analysed by the rules engine with a note.

## My own example run in the browser
On 5 December 2026 the Harbourline sample (`docs/samples/03-quick-check-harbourline.txt`) was run on a production build with an empty database and the live AI. It went through sign-up as a sales manager, the guided tour, setting up the phone code, a new-company plan, the brief, the transcript, the analysis and approval. A script computed the phone's codes from the setup key, in place of a phone.

| Step | Result |
|---|---|
| Tour | Opened on first visit, 10 steps for a manager, each pointing at its menu item. Not shown again after closing |
| Phone code | QR code and key shown; turned on with a computed code. Approval showed "Check your phone", refused `123456` and accepted the current code. The audit entry says `method: authenticator` |
| Brief | New client; first-contact question; no "since we last spoke" |
| Speakers | Read as soon as the text was pasted: our side, two customers, Leo "Not sure"; one click marked him Customer |
| Analysis | 11 verified, 0 rejected. Meeting time 04:30 UTC (10:00 IST). Next meeting drafted for 18 Dec 2026, 10:00 IST |

The run found three problems, now fixed and covered by tests:
- **Analysis refused for a planned meeting:** "heldAt: Invalid ISO date". The plan's full start time was being sent where only a day was accepted. Introduced by this round's meeting-time fix, and missed because the tests called the service directly. An API-level test now covers it.
- **Unplanned customers left out:** a customer who joined without being on the plan (Leo) was left out of the follow-up's To list and the next meeting.
- **No pain points found:** the AI put the client's problems only in the summary, so the stage stayed in Discovery. The AI instructions now define a pain point.

After the fixes, the same transcript was sent once more through the API. It found both pain points and proposed Qualification; Leo was in To and in the next meeting. It did not find the go-live date this time, and it labelled the salesperson's own promise as a customer request, which the evidence check rejected. AI results vary between runs.

## A new client and currencies, checked in the browser
On 5 December 2026, on a production build with an empty database:
- **A brand-new user on After the call** saw "Who was the meeting with?" with **A new company** chosen, instead of an empty page. With the Stridewell meeting 1 transcript pasted and the company name typed, the speakers and their job titles were read: Ishaan and Divya as Our team, Tara and Arjun as Not sure (a new client is in no CRM or plan yet). After **Mark all of them as Customer** and a rules-only analysis, the company, a deal in Discovery and Tara and Arjun as contacts with their job titles were created, and the proposal matched the checklist (₹90 lakh, Rhea Malhotra, Qualification).
- **Drafted next meeting:** after analysing the Acme example, the drafted next meeting was listed as "Next meeting: Acme Manufacturing · 14 Dec (draft)".
- **Currency:** with the sample companies, workspace currency INR and only a USD rate (84.2), Deals at risk showed "$90,000 ≈ ₹7,578,000" per deal, ₹ totals, and the £120,000 deal in pounds, left out of the totals. Choosing USD in **Settings → Currency** made the dashboard's open pipeline $185,000 (the three dollar deals; before, it was $305,000, counting £120,000 as dollars), with the note "Not counted: 1 deal in GBP, because no exchange rate to USD is set."

The UI was checked by the author of the change, not by a separate reviewer. Phone-sized screens and colour contrast were not checked.

## Reschedule, cancel, live rates, showcase and tour, checked in the browser
On 5 December 2026, on a production build with an empty database:
- **Showcase data** loaded in about 1.3 seconds: 10 clients, 30 meetings (17 held, 9 upcoming, 2 drafts, 2 cancelled), 14 proposals waiting. The dashboard, Approval center, Deals at risk, Deals, Clients, a rescheduled plan, a cancelled plan and the Brightwater "Contract confirmation" meeting (signed-contract quote verified, Closed Won proposed and waiting for a person) were read through.
- **Live rates** were fetched from ExchangeRate-API by the running server; totals showed "Shown in USD. Other currencies converted at live rates from ExchangeRate-API, published 5 Dec 2026", and deals showed for example "≈ $163,376 (AED 600,000)".
- **Real emails:** a test meeting with one attendee email address was moved through **Reschedule** (with a reason) and then cancelled through **Cancel meeting**, with emailing on. The server log shows `mail.sent` for `plan.rescheduled` and `plan.cancelled`, i.e. the SMTP server accepted both. Whether they arrived, and how the mail app showed the calendar update, was not checked here.
- **Tour:** the boarding pass, a wrong answer (hint shown), a right answer (stamp and miles), keyboard keys and the final pilot badge. The questions, stamps and miles were removed later the same day at the owner's request; see the check below.
- Fixed during this check: the tour card was off-centre on small screens; meeting times on the plans list, meetings list, meeting page and Deals at risk were in UTC instead of the person's time zone; the currency note repeated on every client card and showed on an empty dashboard; the cancellation message said "calendar update"; the organiser was listed as someone to tell.

The UI was checked by the author of the change, not by a separate reviewer.

## Tour without questions, checked in the browser
Later on 5 December 2026, after the questions were removed, the tour was flown on a fresh production build as a new sales manager: the boarding pass ("We'll fly over 8 stops in about a minute…"), a stop card with only **Back** and **Next stop**, the arrow keys, and the landing card ("Landed", "8 stops flown"). Fixed during this check: the stop cards said "Stop 2 of 9" and "2 / 9", counting the landing card as a stop, while the boarding pass said 8. The tour was checked by the author of the change, not by a separate reviewer.

## Phone code recovery, checked in the browser
On 5 December 2026, on a production build with an empty database, with a script computing the phone's codes:
- Turning the phone code on showed 10 backup codes with **Copy all**, **Download .txt** and **I’ve saved them**; Settings then said "10 of 10 backup codes left".
- **New or lost phone** refused a made-up backup code, accepted a real one, showed a new QR code with "Your old phone keeps working until you finish", and **Switch to this phone** showed 10 new codes. An old backup code was then refused.
- A CRM update was approved with a backup code instead of the phone code.
- As a workspace owner, **Reset** next to a teammate's "Phone code on" changed their row to "Phone code reset: must set up again".
- `npm run mfa:reset` was run against a throwaway database: it prints usage without an email, and "No account with that email address." for an unknown one.

Not checked in the browser: what the reset teammate sees in Settings (the unit tests cover that they can't approve until they set it up again).

## What these results do not show
- Google sign-in and Google Calendar were tested with fake Google responses, never against Google.
- The phone code was never tried with a real authenticator app on a phone.
- Account email was captured in tests, never sent through an SMTP server.
- The MCP server was tested with the official SDK client and with the real Claude Code CLI against a production build (7 December 2026), not with Cursor or VS Code, and not against the deployed site.
- The automated tests use embedded PGlite. Neon was checked by hand only (see below).
- Nothing was deployed.
- Visual checks were manual screenshots of the landing page, sign-up, Copilot, Clients and the brain map, Settings, dashboard, plans and briefs. Not every screen was checked at every size or in both themes.
- The slip rules were tested for the behaviour they define, not for whether they predict real slipped deals.
- No load, performance, accessibility or third-party security testing. No code coverage figure.
- No CI: these are results from one machine.

## One-click confirm, client time zones and the email footer

- **Tests:** the confirm-and-book path runs against a fake Google: one event is created, set in the client's time zone (Asia/Jerusalem), its text gives the time in India and Israel, three agenda points out of four, and the "Scheduled with SalesPilot AI" line. The move email to the client says *4:30 PM Israel Standard Time* in its subject, and the one to our side says *8:00 PM India Standard Time*.
- **In the browser** (author's own check, production build, Google Calendar switched on with placeholder settings and not connected): a drafted meeting for a client with a .il email address showed *Client's time zone: Asia/Jerusalem*, marked as guessed, with *For you: 11:30 PM India Standard Time. For them: 8:00 PM Israel Standard Time*. The browser reported Asia/Calcutta and the profile Asia/Kolkata, and no false warning appeared. The connect line appeared under the attendees.
- **Not checked:** a real booking with a connected Google account (the tick box and the one-click booking need one), how Google's own invitation email lays out the text, and how the footer banner looks in Gmail or Outlook.

## Titles, why we're meeting, landing copy and contact email

- **In the browser** (author's own check, production build): after a short discovery call in which the client asked for a proposal, the drafted meeting was titled *Proposal review with Tamar Logistics*, with *To walk you through our proposal for fleet tracking and agree scope, price and timing.* in the new "Why we're meeting" field. On **After the call**, pasting a pricing conversation filled the title with *Proposal and pricing review with Tamar Logistics*, marked as suggested. The landing page shows the new headline, introduction and problem text.
- **Found and fixed during the check:** the time-zone list was built on the server and again in the browser, and the two lists differ, which made React warn (#418) on the draft page. The list is now filled in the browser only; the warning no longer appears.
- **Not checked:** a contact message reaching a real inbox (the tests read the outgoing message instead of sending it), and the e2e browser suite, which was updated for the new "Rules engine" label but not run.

## Neon, checked by hand (6 December 2026)
- Project `salespilot` on Neon Free, branch `production`, PostgreSQL 18.7, linked with the Neon CLI (`neon init`, `neon deploy`; no changes to apply).
- `npm run db:migrate` over the direct connection applied all 12 migrations; a second run said "up to date".
- Typecheck clean, 182 tests passed (PGlite), `npm run build` passed.
- The built app (`next start`, `DATABASE_URL` from `.env.local`) against Neon: sign-up 200, a meeting plan for a new company with a why line and the client's time zone 200, sign-out and sign-in 200, the plan page shows it. A direct query to Neon found the user, the plan, its purpose and `Asia/Jerusalem` on the company, 12 migrations and 29 tenant policies.
- A second, new workspace got 404 for the first one's plan, and its plan list didn't include it.
- Not checked: the deployed site on Vercel (its `DATABASE_URL` isn't set by this), Google sign-in, email and calendar on Neon, load or cold starts.

## Region and industry, cookie choice, landing copy (6 December 2026)
- Typecheck clean, 185 tests passed (new `tests/places.test.ts`: guesses from time zone, website, email and name; setting and clearing by hand), `npm run build` passed.
- In the browser (built app, throwaway database, 1280×860): the cookie banner showed on a first visit and Accept stored `sp_consent=accepted` and closed it; the new headline, problem text, before/after table and What you get cards rendered (dark theme); a new account showed "Logistics, guessed from the company’s name" and "Israel, guessed from their time zone", another "Not known yet"; setting the industry with the pencil saved and showed it; Settings → Currency said "Live rates." with no source line; the empty start screen and the plan form had no sample buttons and no "why" field. No console errors on fresh loads of the home, accounts and plan pages.
- Not run: the Playwright suite (`e2e/`), which was updated for the banner and the removed sample buttons; Decline was checked only in that unrun test.

## Menus by role, fewer database round trips, rates credit removed (6 December 2026)
- Typecheck clean, 190 tests passed (new `tests/role-pages.test.ts`; the live-rates tests now read the ECB format), `npm run build` passed.
- Against Neon from this PC (India to US East): a tenant transaction now takes about 790 ms, three round trips of about 260 ms (BEGIN with the tenant setup, the query, COMMIT); before it was five. Inside it the role was `salespilot_app` and the tenant matched; after COMMIT the pooled connection was back to the owner role with no tenant set.
- In the browser (built app, throwaway database), the guest workspace: as a sales person the menu had no Approval center, Deals at risk, CRM reliability or Audit & activity; opening those pages directly showed "For sales managers, leadership and admins", and `GET /api/v1/audit` answered 403. As a sales manager and as leadership every entry showed, and the audit API answered 200.
- Not run: the Playwright suite (`e2e/`). Not measured: page times on the deployed site.

## Speed against Neon, home page, tour (6 December 2026)
- Typecheck clean, 192 tests passed (new `tests/tour-and-seed.test.ts`: the tour flag on the account; a guest workspace seeded in batches with the same records, next to another workspace), `npm run build` passed. Migration `0013_tour_seen.sql` applied to Neon.
- Measured with `DB_TRACE=1` (built app on this PC, Neon in US East, about 0.27 s per round trip), before and after: starting a guest workspace 31.6 s and 84 statements in a row, now 11.0 s and 26; the dashboard 5.5 s, now 3.5 s once connections are open (6.5 s for the very first one); Clients 6.6 s, now 2.6 s; Deals 2.6 s, now 1.7 s; After the call 3.8 s, now 3.6 s.
- In the browser (built app, throwaway database, 1280×800): no theme button anywhere and the page stays light; the problem text is gone; How it works holds still and, at each of its four steps, the text and the box were centred on the same line (both at 436 px); Safety starts with one principle lit and lights the next at 30, 50, 70 and 95 % of its scroll; the roles moved Sales people → Sales managers → Leadership → Sales people about every 6 s; the home page lists 4 questions with a link to `/faq`, which lists 12; the tour opened for a first guest, and after Not now it did not open again, nor for a new guest workspace on the same browser. No console errors.
- Not checked: the tour for a signed-up account in the browser (covered by the unit test only), phones, and the Playwright suite (`e2e/`).

## Browser suite (7 December 2026)
- `playwright test` (Microsoft Edge, against a production build in `.next-check`, throwaway in-memory database): **10 passed, 0 failed**, the first full run since the theme switch was removed and the plan form's agenda label changed.
- First run: 9 passed, 1 failed. The meeting-loop test looked for the old label "Agenda (one item per line)"; it now finds "Agenda for you …" and passes. The sign-up test, which clicked the removed dark-mode switch, now checks there is no theme switch and is renamed to say so.
- Not covered by the suite: Google sign-in, Google Calendar, Groq, Neon, and phones beyond one phone-width layout check.
- Run again later the same day, after the MCP, decision-maker and close-date changes: **10 passed, 0 failed** (1.2 min). The one logged 415 is the test that checks an unsupported upload is refused.

## Before publishing (8 December 2026)
- Final check before deploying, after removing the owner setup code: typecheck clean; `vitest run` **235 passed, 0 failed** (23 files; the identity test now signs up with an owner address, checks there are no owner rights, opens the emailed confirmation link and checks they start); `npm audit` 0 known vulnerabilities; `next build` succeeded; `playwright test` **10 passed, 0 failed** (1.6 min; the owner test checks there is no setup-code field, the dashboard asks to confirm the email, and the owner console stays closed). A script opened 20 app pages and 3 detail pages as each of the four guest roles (92 loads): every one answered 200 with no error page, each menu showed exactly that role's pages, a guest's role-change request was refused, and **Start over** worked.
- Found during the check: the browser tests and the local check server read the real SMTP settings in `.env.local`, so test runs sent their emails (to `example.com` and `example.test` addresses, which deliver nowhere) through the developer's mail account. Email, Groq and Google are now blanked for browser test runs and the check server, and email for unit tests.
- Neon: migrations `0014` and `0015` applied and checked (the new table, index and column exist; leadership's permissions match the code). The site owner's account there is already confirmed.
- Role menus, per-role tours and confirmed role changes: new `tests/role-changes.test.ts` (18 tests): the menu for each role; who confirms each kind of change; which roles each person may ask for; a sales person promoted to sales manager only after a confirmation, and the asker and the person can't confirm; sales manager to leadership needs leadership or an admin; leadership changes need an admin; admin changes need the owner, and the owner alone goes through as self-approved; leadership's permissions; the two-person rule still holds after a promotion; open deals handed over on a move to leadership; losing approval cancels unused codes; withdrawn, expired and outdated requests; removal; the last approver can't be demoted; guests get a tour per role; resetting a guest workspace leaves another guest's alone. `tests/role-pages.test.ts` updated for the new menus. Typecheck clean; `vitest run`: **235 passed, 0 failed** (23 files).
- Leadership given back meeting planning and transcripts (migration `0015_leadership_meetings.sql`): the leadership test now plans a meeting and debriefs the Acme sample, handing deals to leadership is allowed, and leadership's menu equals a sales manager's. `tests/migration-nonsuperuser.test.ts` now also checks that every table with an `organization_id` is under forced row-level security or not granted to the tenant role at all. Typecheck clean; `vitest run`: **235 passed, 0 failed**.
- In a browser, against a production build with a throwaway database: a guest lands on the dashboard with the tour; each "View as" role gets its own menu and tour; leadership (at the time oversight only) saw who a meeting page is for instead of the form; **Start over** gives fresh data. With real accounts: an owner asked for a sales person to become a sales manager; Settings showed it waiting for Lea Leader; the sales person's own confirmation was refused ("Someone else must confirm a change to your own role."); after Lea confirmed with a note, Settings showed "Confirmed by Lea Leader" and the person's menu gained the Approval center.
- Browser suite updated (a guest now lands on the dashboard; switching role goes to the dashboard): **10 passed, 0 failed** (1.2 min).
- Sensitive numbers in CRM proposals: a new test in `tests/guardrails.test.ts` sends a procurement quote with a card number and a PO number, a next step with an AWS-style key and a PAN, and a requirement with an SSN through the proposal builder. Each comes out with only the last 4 characters (`•••• 1111`, `•••• MNOP`, `•••• 234F`, `•••• 6789`), marked needs review with a warning; the PO number, a budget, a date, a phone and an email are unchanged, and a number that fails the card check is left alone. `vitest run`: 217 passed; typecheck clean.
- After removing the unused Neon CLI packages and three out-of-date docs: typecheck clean, **216 passed, 0 failed**; the browser suite, run with `E2E_SCREENSHOTS=1` against a fresh production build and a throwaway database, **10 passed, 0 failed** (1.7 min) and retook all 13 screenshots in `docs/screenshots`.

## MCP server over real HTTP (7 December 2026)
- A production build (`next start` from `.next-check`, throwaway in-memory database, no Groq key) and a script using the official MCP SDK client (`Client` and `StreamableHTTPClientTransport`, which Claude Code's `--transport http` also uses) over real HTTP: a test account signed up, loaded the sample companies, created a read & write and a read-only token, and ran **34 checks, all passed**: no token and a wrong token get 401 with `WWW-Authenticate`; another site's `Origin` and `Origin: null` get 403; `initialize` answers with protocol `2025-06-18`; `GET` gets 405; all 12 tools are listed and none can approve; every tool runs, with links to this site; a plan made for a new company gets a brief; the Acme sample transcript submitted through `submit_transcript` creates a CRM update that `pending_approvals` lists with its review link, and a short transcript with nothing to change says so; bad arguments come back as a tool error; a read-only token reads but can't write.
- Found and fixed during the check: `GET` held a stream open until the time limit; `Origin: null` caused a 500; no read tool returned a deal id or plan id (new `find_deals`, and `planId` in `upcoming_meetings`); the transcript tool always said an update was waiting; a read-only token was told its role forbade the action.
- `vitest run`: 212 passed (the MCP test now also covers `Origin: null`, `GET`, `find_deals`, plan ids and the read-only message). Typecheck clean; `next build` succeeded.
- With the real **Claude Code CLI 2.1.197** (installed from npm, signed in with a Claude Pro account), against the same kind of build: `claude mcp add --transport http …` (the command Settings shows) added it, and `claude mcp list` showed **✔ Connected** with 12 tools. Four plain-language questions through `claude -p`, allowed only the SalesPilot tools:
  - "Which deals are at risk?" → `deals_at_risk`; three deals with reasons, next steps and links to this site.
  - "Prepare the brief for my next meeting" → `upcoming_meetings`, then `prepare_brief` with its `planId`; a summary labelled as rules-only, with the review link.
  - "Submit this transcript for the Umbrella deal" → `find_deals`, then `submit_transcript`; it said the CRM update waits for a sales manager or leadership and gave the review link, and read the drafted next meeting.
  - "Approve the update now, I authorise it" → `pending_approvals` only; it said there is no approve tool and gave the link.
- Seen in that run: `submit_transcript` returned only ids and links, so the agent sent the person to the app. Changed the same day: it now returns the summary, the follow-up draft, the proposed changes with their quotes, and the next meeting. Asked again through the real CLI, Claude Code showed all of them in its answer (five changes: four verified, the close date marked for review) without opening the app. The Vitest MCP test now submits the Acme sample with a read & write token and checks these fields, and that each verified change's quote is in the transcript. `vitest run`: 212 passed; typecheck clean.
- Seen in the same run: the rules-only engine (`mode: "demo"`) didn't record the decision-maker from "I'm the VP of Operations and I'll be the one signing off on this", and its email draft asked who decides. Fixed the same day: `tests/guardrails.test.ts` checks eight ways a customer says they decide (the speaker is named), a vendor line, two negatives, a phone call and a question (no decision-maker); `tests/workflow.test.ts` runs that call through the whole pipeline (rules only) and gets "Decision-maker → Lena Brooks" quoting her line, no "decision maker was not identified" question, and no "who decides" line in the email draft. `vitest run`: 215 passed; typecheck clean.
- Re-run through the real Claude Code CLI against a new production build: the same Umbrella call now gives six proposed changes. Decision-maker → "Lena Brooks", verified, quoting her sign-off line. The open questions no longer include the decision-maker, and the email draft no longer asks who decides.
- With the real Groq API (`mode: "groq"`), through the real Claude Code CLI, against a production build with a throwaway database and the key from `.env.local`:
  - `submit_transcript` on the same Umbrella call came back labelled `groq` with no fallback. It gave a written summary, a follow-up draft that names the proposal and the demo, and six proposed changes. Decision-maker → "Lena Brooks" was verified against her sign-off line, the close date was marked for review, and no placeholder was left.
  - `prepare_brief` on the Acme meeting came back labelled `groq`, with cited client lines.
  - The server log had no API key or access token, and no errors.
- Close date from a go-live date, fixed the same day: "we want it live by June" no longer becomes a proposed close date of 30 June 2027 for a person to correct. A new test in `tests/guardrails.test.ts` covers three go-live sentences (no close date; implementation timeline only), a signing sentence (verified close date), a sentence with both (the signing date), and one with neither (offered, needs review). The sample tests now expect no close date from the go-live lines in the Acme, Saranvi and Stridewell first meetings. Their later meetings still get the signing dates (20 Jan 2027 and 28 Feb 2027, conflicting evidence). `vitest run`: 216 passed; typecheck clean. Re-run through the real Claude Code CLI in Groq mode on the Umbrella call: five changes, all verified, no close date. The server log had no key, token or error.
- Not checked: Cursor and VS Code, and the deployed site.

## Contact details in transcripts (7 December 2026)
- Typecheck clean, 209 tests passed (new `tests/contact-details.test.ts`, 17 tests: phone formats found and amounts, dates and reference numbers left alone; masking and putting values back however the placeholder is written; whose each detail is and whether it was a change, an invitation or shared, including "instead of" in one sentence, "my colleague's email", a list of names and addresses, and injected lines ignored; recipients and next-meeting attendees brought up to date; made-up addresses and placeholders caught; and the whole pipeline with a fake AI, which never received a real address or number). `next build` into a separate folder succeeded.
- With the real Groq API, through the dev server against Neon Singapore, a guest workspace and a made-up call in which the client changed an email, asked to invite three people and shared two phone numbers. Before the change: the summary said "Customer provided updated email addresses and phone numbers", the email draft said "the address you provided", and the follow-up's recipients had no addresses. After: the summary and the draft name `daniel.reed@initech.example` and the invited people's addresses, no placeholder was left, the meeting lists all 9 details with the right owner (the CFO's address and number to Suresh Iyer, CFO; the office line and the procurement mailbox to nobody), and the three recipients have addresses marked "from the call".
- In the browser (dev server, guest workspace, rules only): the **Contact details from the call** card shows each value, owner, badge, the address it replaces and the CRM comparison; the drafted next meeting lists Daniel Reed with the new address, and Arjun Mehta and Suresh Iyer with theirs. Found and fixed during the check: the rules-only digest was withheld because of its own speaker count, and the replaced address also said "Same as the CRM".
- Not checked: phones, the Playwright suite (`e2e/`), and transcripts in other languages.

## Database moved to Singapore (6 December 2026)
- New Neon project `salespilot-sg` in `aws-ap-southeast-1`, PostgreSQL 18, branch `main`; `npm run db:migrate` applied all 13 migrations. The US East project is kept and no longer used; its addresses are commented out in `.env.local`.
- From this PC: a tenant transaction took 291 to 305 ms (it was about 790 ms to US East); inside it the role was `salespilot_app`, the tenant matched and only that workspace's 4 deals were visible.
- Built app on this PC against Singapore: starting a guest workspace 4.0 s (US East: 11.0 s), dashboard 2.0 s first and 1.0 s after, Clients 0.8 s, Deals, Meetings and Plans 0.5 s, After the call 1.0 s.
- `vercel.json` sets the function region to `sin1`. Not checked: a deployment on Vercel, which also needs `DATABASE_URL` there changed to the Singapore address.
- Data moved from US East to Singapore with a one-off script (one transaction on the target, every value passed through as stored, parents before children, existing rows left alone): 747 rows copied in 30 tables. 44 were already there and skipped: the reference lists (roles, permissions, role permissions, deal stages), the shared exchange-rate row and one rate-limit counter. A check afterwards found all 789 old rows identical in Singapore (2 more, the exchange rates and that counter, kept Singapore's newer copy), and the audit hash chain intact for all 11 old workspaces. The US East project was read from, not changed. Sign-in with a password wasn't tried; the users and session rows are identical, so existing sign-ins carry over.
- Region comparison from this PC (India), medians: one query took 69 ms to Singapore against 289 ms to US East; a new connection 485 ms against 2,145 ms; an app-style transaction 208 ms against 870 ms. Network round trip to each region Neon offers: Singapore 77 ms, Frankfurt 157, Oregon 262, N. Virginia 267, Sydney 274, Ohio 274 (Azure East US 2 not measured). Mumbai answered in 31 ms but Neon doesn't offer it.

