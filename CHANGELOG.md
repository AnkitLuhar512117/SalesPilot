# Changelog

## 0.2.0 (unreleased), 5 December 2026

### Added
- Roles at sign-up (sales person or sales manager), a leadership role, team invitations, workspace switching, per-person time zone, email verification and password reset (with SMTP).
- Role-based home: Your day (sales person), Team today (manager), Pipeline overview (leadership).
- Two-person approval rule.
- Meeting plans: attendee emails, the client's goals and investment, new or existing client handling with a similar-name check, draft status.
- Brief: "The client in brief", points to note, a new or existing client badge.
- Google Calendar booking with a Google Meet link, after confirmation, with optional invitations sent by Google; edits and cancellations follow; `.ics` download as a fallback.
- Recording upload transcribed by Groq Whisper.
- Follow-ups name who they go to (To and CC) and open in Gmail or another email app.
- The next meeting is drafted after each debrief, with an agenda from open promises and questions.
- Rep Copilot: plain-language questions over eight read tools, with approval cards that still need a person and a code.
- Client 360: a brain map and timeline per client.
- Orchestrator run log ("How this was made") on briefs and debriefs.
- MCP server at `/api/mcp` with personal access tokens, and a Skill file for IDE agents. No approval tool.
- Landing page: new headline and problem statement, human-in-the-loop subheading, boarding-pass strip.
- The foot of every email is now the A2 "sunrise card" banner (`public/email/banner.png`: Beam on a rayed yellow sun, the SalesPilot wordmark, the site link), shown as a picture loaded from the site and linked to it, never attached. Without a public https address it falls back to a text card in the same colours. The text footer now says "Sent with SalesPilot". No email carries an attachment: a calendar invitation, update or cancellation travels inside the email itself (a `text/calendar` part, which Gmail, Outlook and Apple Mail show with Accept / Remove), not as an `invite.ics` file. The banner script was removed; `public/email/banner.png` stays.
- Flight SP-101 (`/flight`): a 56-second cartoon opened by scanning or tapping the QR code on the boarding pass. Drawn characters at a made-up B2B consulting firm lose time to research, briefs, call notes, follow-ups and CRM updates and miss a deadline; then Beam flies in with SalesPilot. Drawn in SVG and animated with CSS (no video file, nothing to pay for). It plays like a video (pause, scene steps, replay, keyboard, full screen where the browser allows), honours reduced motion, and the story is also on the page as text.
- Two sample meeting transcripts (a new client, then the follow-up) and a step-by-step pipeline check list in `docs/samples`.
- A third, shorter sample (Harbourline Logistics) for a quick check, with an unplanned attendee on purpose.
- A second full sample deal, Stridewell Athletics (a made-up sportswear brand), with two meetings and its own section in the checklist. Both sample deals run as an automated test (`tests/samples.test.ts`).
- Phone code for approvals: set up an authenticator app in Settings → Approval security (QR code), then approve with the code from the phone. Codes work once. Owners and admins can require it for every approver. Migration `0006_approval_authenticator.sql`.
- A transcript can be added for a client who isn't in the CRM yet: **After the call → A new company**. A brand-new user lands on this instead of an empty page. The company, a deal in Discovery and the customer speakers, with the job titles read from the transcript, are created when the transcript is analysed, after the same similar-name check as the meeting planner.
- Drafted next meetings are listed under "Which planned meeting was this?" (marked "(draft)"), and their page has **The call is done — add the transcript**. With no plan in the link, the one meeting that started in the last day is picked.
- Money in several currencies: **Settings → Currency**. An admin sets the workspace currency and types exchange rates; each person chooses the currency they see totals in. Converted amounts are marked ≈ next to the amount as said. A deal in a currency with no rate is left out of totals and named. Budgets are read in AED, SGD, AUD, CAD, JPY, CHF, CNY and ZAR as well as INR, USD, EUR and GBP, and in billions. Migration `0008_display_currency.sql`.
- Phone code recovery: 10 one-time backup codes shown once at setup (copy or download), usable in place of the phone code; **New or lost phone** moves the phone code to a new phone with a current or backup code; **New backup codes**; a workspace admin can reset a teammate's phone code from Settings → Team; the site operator can reset by email with `npm run mfa:reset`. Migration `0007_mfa_recovery.sql`.
- **Confirm this meeting** on a drafted next meeting also books it in Google Calendar with a Google Meet link and emails the invitations, in the same click, when the calendar is connected. A tick box under the attendees says what will happen and to how many people, and the button reads "Confirm, book and send invitations". Untick it to confirm only. If the booking fails, the meeting stays confirmed and the page says why, with **Book with Google Meet** to try again.
- Client's time zone, kept on the company (plan form and draft editor). Invitations, calendar files and the move and cancel emails give the meeting time on both sides with the zone written out ("8:00 PM India Standard Time", "4:30 PM Israel Standard Time"), and a Google Calendar event is set in the client's zone. When it isn't set, it is guessed from the client's email address for countries with one time zone, and said to be a guess. The editor warns when the browser's time zone differs from the profile's. Migration `0011_client_time_zone.sql`.
- Invitations say **why we're meeting** in one or two lines instead of listing the agenda. A drafted next meeting gets its why line from where the deal stands; otherwise the first two agenda points stand in. (There is no field to type it: it was removed from the plan forms.) The agenda stays in SalesPilot, for you and the brief. Migration `0012_meeting_purpose.sql`.
- Drafted next meetings get a title and a why line from where the deal stands, e.g. "Proposal review with Saranvi Pharma Distribution" and "To walk you through our proposal for … and agree scope, price and timing." (kickoff, final terms, proposal review, business case, solution walkthrough or follow-up). The title is the invitation's subject. Their agenda no longer repeats "Budget was not identified in this conversation" lines.
- **After the call** suggests a meeting title from what was talked about ("Discovery call with …", "Proposal and pricing review with …", "Contract signed and next steps with …") once the transcript is read, unless you typed one or picked a plan.
- The contact form also emails each message to `CONTACT_EMAIL` (or the `ADMIN_EMAILS` addresses), with replies going to the sender. Messages are still stored if email isn't set up or fails.
- Landing page: new headline "Walk in prepared. Walk out with proof.", a two-line introduction and a shorter problem statement. The sign-in page uses the same headline.
- Rules-engine labels are shorter: "Rules engine" instead of "Basic analysis · rules only, no language model", and the digest no longer ends with "No language model was used." The label stays, so rules output is never shown as AI.
- A SalesPilot AI banner at the foot of every email SalesPilot sends: a dark boarding-pass card with Beam waving, the logo, the name and the line "Turn every client call into a CRM you can trust." The pictures (`public/email/beam.png`, `logo.png`) load from the site, so they appear only when `APP_URL` is a public https address; otherwise the banner is text and colour only; invitations Google sends end with a "Scheduled with SalesPilot AI" line.
- Guided tour on first visit, adapted to the person's role, pointing at each part of the menu. It can be started again from the **Tour** button. It is now a short "flight" with Beam: a boarding pass, a flight path across the stops and an arrival card at the end. No questions to answer. Keyboard: arrows and Escape.
- Reschedule or cancel a planned meeting from its page, with an optional reason. Attendees with an email address can be emailed a calendar update (moved) or cancellation, with the new and old time, the reason, the agenda and who organised it; replies go to the organiser. Meetings booked in Google Calendar are updated there and Google emails the attendees. The page shows where a meeting moved from, how many times, and why. Guest workspaces can't email. Migration `0009_reschedule_cancel.sql`.
- Live exchange rates (the default for new workspaces): fetched from a free, keyless public source (ExchangeRate-API, then the European Central Bank's rates via Frankfurter), at most twice a day, shared by all workspaces. Pages say "Live rates" only. ExchangeRate-API was dropped (its free tier asks for a credit link on every page); rates now come only from the European Central Bank via Frankfurter, with AED, SAR, QAR, OMR, BHD and JOD at their fixed US-dollar pegs. A stored copy from the old source is replaced on the next page load. If no source answers, the last rates are kept and marked out of date; if none were ever fetched, the admin's own rates are used. Admins can switch to rates set by hand and refresh on demand. Set `FX_LIVE_ENABLED=false` to turn it off. Migration `0010_live_exchange_rates.sql`.
- **Load showcase data**: now only through the API; the buttons were removed from real accounts, since the guest workspace on the home page shows sample data. Originally: ten fictional client companies in nine currencies with 30 meetings: 17 held calls whose transcripts go through the real pipeline (rules engine, no AI quota, no approver emails), 9 upcoming (two of them moved, with reasons), 2 drafts and 2 cancelled. Nothing is approved; proposals wait for a person. Only loaded when pressed, and only once per workspace.
- A third full sample deal, Saranvi Pharma Distribution (made up): four half-hour calls from discovery to a signed agreement, two of them today, with a client info sheet (`docs/samples/10-client-info-saranvi-pharma.md`) giving the plan details, the About the client text and four sources for the deal brief. It runs as an automated test (`tests/saranvi.test.ts`) and has its own section in the checklist.
- Speaker sides are read as soon as a transcript is pasted. Each person shows their job title and can be set to Customer, Our team or Not sure; one click marks everyone left as Customer. The company's name in a speaker's label counts as the customer's side.

- Neon setup: `npm run db:migrate` and `npm run mfa:reset` read `.env.local`, migrations use Neon's direct connection (`DATABASE_URL_UNPOOLED`), and on Vercel the database pool is attached with `attachDatabasePool` so idle connections close.
- Accounts: a missing region is guessed from the client's time zone, then their website, then their email addresses (when they agree), and a missing industry from words in the company's name. Each guess says where it came from and is never written to the CRM or cited in a brief. A pencil sets either value by hand (audited as `crm.account_updated`); clearing it brings the guess back. The clients page shows the industry guess too.
- Cookie choice: a banner asks once to Accept or Decline. The sign-in cookie is always set, because signing in needs it; the answer is kept for a year either way. The light or dark choice is remembered only after Accept.
- Landing page: new headline "Turn every client call into a CRM you can trust.", a shorter introduction, a problem statement about the time lost before and after every call, a table comparing the usual way with SalesPilot step by step (no timings: nothing was measured), and new "What you get" cards.
- An empty workspace offers Plan a meeting, Add a call transcript and Add a deal; **Load sample companies** and **Load showcase data** are gone from real accounts (After the call included).

### Added (8 December 2026)
- Card numbers, API keys, database addresses and ID numbers are cut to their last 4 characters (`•••• 1111`) in proposed CRM values, and the change is marked needs review with a warning. Amounts, dates, order numbers, emails and phones are unchanged. Test in `tests/guardrails.test.ts`.
- Seven diagrams drawn in Eraser, in `docs/diagrams/` and the README: architecture, system design, meeting workflow, web app flow, the transcript-to-CRM sequence, approval states and the data model.

- **Role changes need a confirmation.** Asking for a new role for someone no longer changes it: the request waits for someone senior enough. A sales person's change is confirmed by a sales manager, leadership or an admin; a sales manager's by leadership or an admin; leadership's by an admin; anything to or from admin by the workspace owner. Never by the person who asked or the person it is about. Confirmers get an email; the person gets one when it is confirmed, and the asker when it is decided. **Settings → Role changes** shows each request with who asked, who can confirm, and who confirmed or turned it down, with their note; requests can be withdrawn and expire after 7 days. One open request per person. At confirmation everything is checked again (the person still has the old role, the confirmer is still allowed, the workspace keeps at least one approver). If nobody else in the workspace can confirm, the owner's own change goes through at once and is recorded as self-approved. Removing someone who has left stays immediate (admins and the owner only). Audit actions `org.role_change_requested`, `…_approved`, `…_rejected`, `…_cancelled`, `org.member_role_changed`, `org.member_removed`.
- Promotions and moves: before sending, the panel lists what the person gains and loses and their open deals and waiting proposals. Moving someone to leadership, or removing them, can hand their open deals to a teammate. Losing approval cancels their unused confirmation codes. A promoted person still can't approve a proposal they submitted earlier (two-person rule).
- The menu follows the role: a sales person sees 13 pages, a sales manager and leadership 17, an admin 18 (the owner also sees Integrations). Pages outside the role show who they are for instead of an error, and the API refuses the same actions.
- The tour is per role. Each role gets its own stops and words, remembered on the account per role, so after a role change the new role's tour starts once and marks the new pages "New for you". Guests get it too, every time they switch "View as".
- Guest workspace: **Start over with fresh sample data** in Settings. The guest data card says the workspace is the visitor's alone: every visitor gets their own copy, so deleting or resetting it never touches anyone else's.
- Migration `0014_role_menus_and_tours.sql`: `role_change_requests` and `users.tour_seen_roles` (it also took `transcript.process` from leadership, which `0015_leadership_meetings.sql` gives back).

### Changed (8 December 2026)
- The owner setup code is gone from sign-up. The site owner's address signs up like any other; owner rights (the owner console) start once the address is confirmed by the emailed link, a password reset link or Google sign-in. Until then the dashboard says so and offers **Send the email again**. `ADMIN_SETUP_CODE` is no longer used.
- Diagrams: the web app flow and data model are updated (admin role, role changes, confirmed owner address, `role_change_requests`), and a new diagram shows the role-change confirmation chain (`docs/diagrams/08-role-changes.png`).
- Leadership plans meetings and adds calls like a sales manager; their home stays the Pipeline overview, and their tour starts with the pipeline. (Briefly made oversight only during this change, then given back; migration `0015_leadership_meetings.sql`.)
- A test now fails if a workspace table is open to the tenant database role without row-level security.
- Starting the guest workspace, and switching "View as", go to the dashboard, where the tour for that role starts. Before, a guest landed on After the call.
- The workspace owner keeps workspace settings and invitations whatever sales role they hold.

### Removed (8 December 2026)
- Before publishing the code: the out-of-date roadmap, product overview and case study (the README covers them), the Neon CLI config `neon.ts` and the unused `@neon/config` and `@neon/env` packages. The app never used them; it connects through `DATABASE_URL`.
- `.claude/` and the personal interview notes are now ignored by git.

### Changed (7 December 2026)
- MCP server: a new read tool, `find_deals`, gives each deal's `dealId`, and `upcoming_meetings` now gives each meeting's `planId`. Before, no read tool returned either, so an agent in Claude Code or another terminal couldn't submit a transcript for an existing deal or brief an existing meeting without asking the person to copy an id from a page address. The in-app Copilot's answers are unchanged. The Skill file and MCP guide say where the ids come from.
- MCP server: `submit_transcript` returns what the meeting page shows: the summary, the follow-up email draft (marked as not sent), each proposed CRM change with its field label, old and new value, whether it was verified or needs review, and the line it came from, and the drafted next meeting. Before, it returned only ids and a link, so an agent had to send the person to the app to see any of it.
- MCP server: `submit_transcript` says plainly when the transcript supported no CRM change, instead of always saying an update waits for approval. A read-only token that tries a write tool is told the token is read-only, not that the person's role forbids it.
- No script runs inside the page's React tree any more (React warned "Encountered a script tag" whenever the page was re-rendered in the browser, for example after an error). The light theme needs no attribute, the scroll reveal checks `@media (scripting: enabled)` instead of a `js` class, and the old saved dark-mode choice is cleared by the cookie banner.
- The cookie banner file exports only its component (the consent helpers moved to `src/lib/consent.ts`), so editing it no longer forces a full page reload in development.
- `<html>` carries `data-scroll-behavior="smooth"`: links within a page still scroll smoothly, and moving to another page jumps to the top instead of gliding. This ends Next.js's "Detected `scroll-behavior: smooth`" warning.
- The database connection asks for `sslmode=verify-full` (certificate and host name checked) when the address says `require`, `prefer` or `verify-ca`, as Neon's does. The driver already treated them that way; saying so keeps that protection when the driver changes their meaning, and ends its "SECURITY WARNING" on every start.
- Contact details said in a call are kept and used. Every email address and phone number in a transcript is read by code, exactly as written, with whose it is and what was asked: **change** ("please use my new email …"), **invite** ("just invite Maria and Arjun: …") or **shared**. The meeting page lists them under **Contact details from the call**, with the line they came from, the address they replace and how each compares with the CRM contact. A changed or newly given address goes into the follow-up's recipients (marked "address from the call") and the draft of the next meeting, and people the client asked to invite are added to that draft with their address and role. CRM contacts are still never changed automatically.
- The AI still gets placeholders such as `[EMAIL_2]` instead of real addresses and numbers, and is now told to write the placeholder when it mentions one, so the summary and email draft show the real value instead of "the address you provided". Placeholders written another way (`EMAIL_2`, `[email 2]`) are put back too. A sentence or email draft with a placeholder or an address the transcript never had is removed or replaced.
- More phone formats are masked before the AI reads a transcript or notes: `(415) 555-0132`, `415-555-0132`, `0044 …`, and a bare 10-digit number when the sentence is about phoning. Amounts, dates and order or invoice numbers are left alone. A number written with `+` is masked as a phone, never as a card.

### Changed (6 December 2026)
- The database moved to Neon's Singapore region, and `vercel.json` runs the functions in Singapore (`sin1`) next to it.
- Faster against a distant database: the session and the money settings are read once per page, the shared exchange rates are kept in memory for five minutes, reliability counts come back in one query, a new guest workspace and each deal's risks are written in batches, the Clients page reads in parallel, and a long-running server opens its first connections at start-up. `DB_TRACE=1` logs each transaction's round trips (statement text only).
- Home page: the problem text is gone; How it works and Safety hold still while you scroll through their steps, so each step lines up with its picture and the safety timeline starts at the first step; the roles move on by themselves every 6 seconds (pausing while you point at them); the home page shows four questions and the rest are on the new FAQ page.
- Light theme only: the light/dark switch is gone.
- The welcome tour opens once per account, after the first sign-up or sign-in, and is remembered on the account (guests: on the browser).
- The menu shows each role only the pages it may use: a sales person no longer sees the Approval center, Deals at risk, CRM reliability or Audit & activity. Those pages show a short note instead if opened directly, and the API for reliability and the full audit list now needs the oversight permission.
- Each tenant transaction sends its setup together with BEGIN (three round trips instead of five), and outside Vercel idle database connections are kept for four minutes, so pages load faster against a distant database.
- Exchange rates come from the European Central Bank (via Frankfurter), plus fixed dollar pegs; the "Rates by Exchange Rate API" credit is gone.

### Fixed
- A go-live date is no longer offered as the expected close date. "We want it live by June" or "implementation completed by March" says when the work must be done, not when the customer signs: it goes into the implementation timeline only. Before, it was also proposed as the close date (the end of the month, next year if no year was said) and marked for review, which asked a manager to correct a guess. A date said with signing or decision words ("we'd like to sign before 15 December 2026") is still the close date; a date with neither is still offered for a person to check. This applies to the rules engine and to Groq alike. The sample checklist is updated.
- The rules-only engine now finds the decision-maker when a customer says it about themselves: "I'll be the one signing off on this", "I'll be the one approving this", "I make the final call", "I have the final say", "it's my decision", "the final sign-off is with me", "I'm the budget holder". The proposed CRM value is the speaker's name, not their title, and the follow-up draft stops asking who decides. A role next to "signing off" or "final call" counts too ("Our COO is signing off"). Not counted: a vendor speaking, a negative ("I'm not the one who signs off", "I don't make the final call"), a question, or "I'll make the call to our IT team".
- MCP server: a `GET` (the optional event stream) gets `405`. Before, it opened a stream the stateless server never writes to and held it until the 60-second limit, and clients reconnect straight away, so each open Claude Code, Cursor or VS Code session would have kept a server function running all day. A request with a malformed `Origin` (such as `null`) is refused with 403 instead of failing with a 500.
- The browser tests (`e2e/`) follow the current pages: the plan form's "Agenda for you" label, and no theme switch. All 10 pass.
- A brief that dropped two statements for the same reason in one section showed the note twice and made React warn about duplicate keys. The note now says it once, with how many ("2 statements were removed: each has no citation").
- The rules-only digest ("Rule-based digest of a conversation with 4 identified speakers") was withheld as "did not pass validation" whenever its speaker count didn't appear in the transcript. Only a model's figures are checked against the transcript now.
- A next meeting drafted from a day agreed in the call keeps that day on the organiser's own clock. It used to combine the day with the time in UTC, so an early-morning meeting in India (or an evening one in the Americas) could be drafted a day off.
- A speaker titled "Customer Success Lead", "Client Partner" or similar is no longer read as the customer because of the word "customer" in the title; their side comes from the plan's attendees or the company name in the label.
- Briefs no longer warn "no next meeting" for a meeting already planned.
- Buying-role coverage no longer credits one person with every role from their job title.
- Next-meeting agenda lines quote the promise or question they come from.
- The rules engine no longer reads "No problem." as a pain point.
- Meetings linked to a plan keep the planned start time. Before, they were stored at midnight UTC.
- The next meeting is drafted for the date agreed in the call ("Let's schedule … on 18 December 2026"), at the same time of day, instead of always a week later.
- A brief for a brand-new client no longer asks what changed "since we last spoke".
- Customers who join a call without being on the plan are added to the follow-up and the next meeting.
- The AI instructions define a pain point, so a client's problems are recorded as facts and can move the stage.
- The product says "SalesPilot AI" instead of naming the AI provider. The privacy page and setup docs still name it.
- A reviewer can accept the suggested value of a field with conflicting evidence: saving it unchanged now counts as their decision. Before, they had to type a different value or leave the field out.
- A date in a proposal request ("send us a proposal by 8 January 2027") is no longer proposed as the close date.
- The decision-maker is the person named with the role ("Rhea Malhotra, our VP Finance, signs off", "Our CFO, Suresh Iyer, …") instead of "(individual not named)".
- The rules engine reads "sold out" and "by hand" as pain points.
- Totals no longer add amounts in different currencies as if they were US dollars (for example a £120,000 deal counted as $120,000 in the open pipeline).
- A month later in a sentence is no longer missed after the verb "may" ("procurement may push the signature to February").
- A transcript added from a plan uses the plan's attendees for speaker sides and the plan's time as the meeting time, even when the page sends neither.
- The next meeting keeps the planned time of day when the meeting was analysed before its planned day.
- Briefs don't repeat recap or next-step lines already in the plan's agenda, open a new client's agenda with introductions, and ask what the known decision-maker needs to see to approve.

## 0.1.0 (unreleased), 4 December 2026

### Added
- The meeting loop: plan a meeting (CRM deal or a new company), get a cited brief with questions to ask, risks, next actions, attendee checks and sources, link the transcript afterwards, then plan the next meeting.
- Follow-up short message alongside the email draft, and a button to log a sent follow-up on the deal. Nothing is sent by SalesPilot.
- Deals at risk of slipping for managers and admins: rule-based reasons, totals by reason and owner, and the next step for each deal.
- New look: paper, ink and highlighter-yellow palette, new logo, and Beam redrawn as an original cartoon pup.
- New identity: logo, light and dark themes, motion, and Beam, an interactive mascot that greets visitors and answers written questions.
- New landing page with FAQ and contact form; split sign-in and sign-up page.
- Open sign-up, Google sign-in, site owner addresses, owner console, sample companies for empty workspaces.
- Transcript ingestion in nine formats with speaker-side review.
- Groq structured analysis with quota protection, and a labelled deterministic demo engine.
- Evidence verification, prompt-injection flagging and PII masking.
- CRM proposals, human approval with confirmation codes, idempotent simulated write-back with read-back.
- Multi-tenant PostgreSQL schema with row-level security and a hash-chained audit log.
- Public demo workspaces, dashboards, risk and next-action rules, reliability metrics, sales prep, read-only tools.
- Unit, integration, API and browser tests; documentation.

### Fixed during pre-release review
- A deal brief could cite the same CRM fact twice when an account note was present.
- Deleting a meeting, or expiring its transcript, now also removes activities that quoted it.
- Notes and documents added for sales prep are sanitised before storage.
- Test runner upgraded to clear `npm audit` findings in development dependencies.
