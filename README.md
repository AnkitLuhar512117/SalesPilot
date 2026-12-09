# SalesPilot AI

**Know the client before the call. Trust the CRM after it.**

SalesPilot AI is a B2B sales-intelligence app built around the meeting loop. Before a client meeting it prepares a brief where every line cites its source. After the call it reads the transcript and proposes CRM updates, each backed by an exact quote. A sales manager approves those updates before anything changes. Then it drafts the follow-up email and the next meeting.

> AI proposes. Evidence supports. Rules validate. Humans approve. Systems execute. Everything is audited.

![Evidence explorer: every proposed CRM change shows the exact line it came from](docs/screenshots/evidence.png)

**Live:** https://salespilot-black.vercel.app (try **Explore with sample data**; no account needed).

**Status:** a portfolio project, version 0.1.0. It runs on free tiers, has no real users and claims no compliance certification. See [Known limitations](docs/KNOWN_LIMITATIONS.md) and the [Test report](docs/TEST_REPORT.md) for exactly what has and hasn't been verified.

---

## Contents
- [Why it exists](#why-it-exists)
- [Features](#features)
- [How it keeps AI honest](#how-it-keeps-ai-honest)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Using it](#using-it)
- [Architecture](#architecture)
- [Diagrams](#diagrams)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Deployment](#deployment)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## Why it exists
CRM records drift from reality. Notes are written from memory, budgets get rounded up, and a salesperson's hope becomes a "confirmed" commitment. If a language model writes straight into the CRM, every hallucination becomes data.

SalesPilot treats the model as an **untrusted analyst**. It may suggest; it may never write. Every suggestion must quote the transcript word for word. Code checks the quote and builds the change, and a person approves it before it reaches the CRM.

## Features

| Area | What you get |
|---|---|
| **Before the meeting** | Meeting plans with attendees, goals and agenda. A pre-meeting brief (client summary, risks, questions to ask, who is coming) where every line cites a CRM record, note or document. Booking in Google Calendar with a Google Meet link, or an `.ics` download |
| **After the call** | Paste or upload a transcript (TXT, VTT, SRT, JSON, CSV, HTML, RTF, DOCX, text PDF), or upload a recording for Groq Whisper to transcribe. You get a summary, facts with verbatim quotes, open questions, a follow-up email draft, proposed CRM changes and a drafted next meeting |
| **Approval** | Sales managers and leadership review each change beside its quote, edit it if needed and approve with a one-time code or an authenticator-app code. A two-person rule stops people approving their own submissions. The write is idempotent, read back and audited |
| **Clients** | A 360° brain map and timeline per client: deals, meetings, people, risks, promises, follow-ups |
| **Rep Copilot** | Ask about your clients, risks and approvals in plain English. It reads through fixed tools under your permissions. It can show an approval card, but it can never approve |
| **For leaders** | A deals-at-risk view: open deals scored by warning signs on the record (a slipping close date, a quiet customer, no decision-maker…), each with its reasons and a recommended next step |
| **MCP server** | Use SalesPilot from Claude Code, Cursor or VS Code with a personal access token. There are 12 tools for reading, planning, briefing and submitting transcripts, and none for approving |
| **Teams** | Roles (sales person, sales manager, leadership, admin) with their own menus and tours, role changes confirmed by someone senior, invitations, per-person time zones, display currency with live exchange rates |
| **Governance** | A hash-chained audit log, AI run records, quota protection, prompt-injection flagging, PII masking before text is sent to the model |
| **Works without AI** | With no Groq key, or once a free-tier limit is reached, a rules-only reader takes over. Its results are clearly labelled **"Basic analysis · rules only, no language model"** |
| **Flight SP-101** | Scan the QR code on the home page's boarding pass with a phone, or tap it, to watch a 56-second cartoon: a made-up consulting team goes from sales busywork and a missed deadline to SalesPilot, with Beam as the pilot. It is drawn in SVG and animated with CSS, not a video file, and the story is also on the page as text |

## How it keeps AI honest

```mermaid
flowchart LR
  T[Transcript] --> P[Parse and<br/>assign speakers]
  P --> I[Injection scan<br/>and PII masking]
  I --> M["Groq model<br/>(or rules-only reader)"]
  M -->|facts + exact quotes| V{Evidence check<br/>in code}
  V -->|quote not found,<br/>wrong speaker,<br/>invented number| R[Rejected]
  V -->|verified| B[Code builds the<br/>proposed change]
  B --> H{Manager<br/>approves?}
  H -->|yes, with code| W[Write to CRM,<br/>read back, audit]
  H -->|no| X[Nothing changes]
```

1. **Claims need receipts.** The model must return each fact with a verbatim quote and the line it came from, under a strict JSON schema.
2. **Code verifies.** The quote must exist in that exact line, said by the right side of the call (a budget must come from the customer, not the seller), with no number that isn't in the quote.
3. **Code decides the value.** Amounts and dates are parsed from the quote by code. Stage changes follow written exit criteria. The model never supplies a value that gets written.
4. **A person executes.** Approval needs the right role, a one-time code bound to that exact version of the proposal, and a check that the CRM hasn't changed underneath.
5. **Isolation in the database.** Every tenant table has row-level security, so a missing `WHERE` clause cannot leak another company's data.

## Quick start

You need **Node.js 20.9 or later**. No database or API key is required: an embedded PostgreSQL (PGlite) runs inside the app.

```bash
git clone <this-repository>
cd salespilot
npm install
npm run dev
```

Open http://localhost:3000 and choose **Explore with sample data**. This creates a private guest workspace with fictional companies. The [demo guide](docs/DEMO_GUIDE.md) walks through it in about five minutes.

## Configuration

Copy [`.env.example`](.env.example) to `.env.local` and fill in only what you need. Never commit `.env.local`. Restart the app after a change.

| Setting | Needed for |
|---|---|
| `GROQ_API_KEY` | AI analysis, briefs, Copilot and transcription (free key from the Groq console). Without it, the rules-only reader is used |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | A server PostgreSQL such as Neon (pooled and direct strings). Leave empty to use embedded PGlite |
| `APP_SECRET` | Required when deployed: random text of at least 32 characters |
| `APP_URL` | The public address of the site (used in emails and links) |
| `ADMIN_EMAILS` | Site owner addresses. The owner console opens once that address is confirmed (email link or Google sign-in) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | **Continue with Google** and Google Calendar booking |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Account emails: invitations, verification, password reset, approval alerts, meeting invitations |
| `MCP_ENABLED` | The MCP server at `/api/mcp` (on by default) |

Everything else has safe defaults, including the caps that keep the shared Groq key inside the free tier. See [Free-tier limits](docs/FREE_TIER_LIMITS.md).

## Using it

### Roles
| Role | Home page | Can approve CRM updates |
|---|---|:-:|
| Sales person | **Your day**: meetings, deals and to-dos | |
| Sales manager | **Team today**: approvals waiting, deals at risk | ✓ |
| Leadership | **Pipeline overview**: pipeline, slip outlook, CRM reliability; can also plan meetings and add calls | ✓ |
| Admin | The sales role they hold, plus workspace settings, members and integrations | ✓ |

Each role sees only its own pages in the menu and gets its own tour. A role change happens only after someone senior enough confirms it in **Settings → Role changes**: a sales person's by a sales manager, leadership or an admin; a sales manager's by leadership or an admin; leadership's by an admin; anything involving admin by the workspace owner. Never by the person who asked or the person it is about.

### The meeting loop
1. **Plan** (`/app/plans`): add the meeting, attendees and the client's goals, then open the cited brief. Book it in Google Calendar if connected.
2. **Debrief** (`/app/workspace`): after the call, paste the transcript (lines like `Name: text`) and confirm who was on the customer's side.
3. **Review**: read the summary, the evidence behind each fact and the proposed CRM changes.
4. **Approve**: a manager or leader approves with a one-time code. The CRM is updated, read back and audited.
5. **Follow up**: open the drafted email in Gmail or your mail app and send it yourself. SalesPilot never sends follow-ups for you.
6. **Next meeting**: a draft is ready from what's still open. Confirm it and the loop repeats.

### From your IDE (MCP)
Create a token in **Settings → Access tokens**, then add the server to your MCP client:

```bash
claude mcp add --transport http salespilot http://localhost:3000/api/mcp --header "Authorization: Bearer <your-token>"
```

Full instructions and the tool list are in the [MCP guide](docs/MCP_GUIDE.md).

## Architecture

One Next.js application with one PostgreSQL database: no queues, caches or object storage. It is designed to run at **₹0** on free tiers (Vercel Hobby, Neon Free, Groq Free).

![SalesPilot AI architecture](docs/diagrams/01-architecture.png)

More detail: [System architecture](docs/SYSTEM_ARCHITECTURE.md) · [Architecture decisions](docs/ARCHITECTURE_DECISIONS.md) · [Database design](docs/DATABASE_DESIGN.md) · [Transcript-to-CRM workflow](docs/TRANSCRIPT_TO_CRM_WORKFLOW.md).

## Diagrams

Drawn with [Eraser](https://www.eraser.io). The architecture diagram is in the section above.

### System design: from transcript to CRM
Every transcript passes the same pipeline. It is parsed and screened, then the AI (or the labelled rules-only reader) extracts facts. Code checks each fact against the transcript and builds the proposal. Everything is saved in one transaction, and nothing reaches the CRM until a person approves.

![System design](docs/diagrams/02-system-design.png)

### The meeting workflow
One loop per client meeting: plan, brief, call, debrief, approve, follow up, and the next meeting is drafted.

![Meeting workflow](docs/diagrams/03-meeting-workflow.png)

### Web app flow
The pages a visitor, sales person, sales manager and leader can reach, and where the owner console and MCP access come in.

![Web app flow](docs/diagrams/04-web-app-flow.png)

### Sequence: transcript to approved CRM update
The calls between the services, from posting a transcript to the CRM write-back, including a repeat submission and the AI fallback.

![Transcript to CRM sequence](docs/diagrams/05-transcript-sequence.png)

### Proposal approval states
A proposal can only reach the CRM through **Applying**. Editing it creates a new revision, so old approval codes stop working, and a change in the CRM underneath turns it into a conflict.

![Approval states](docs/diagrams/06-approval-states.png)

### Data model
The core tables. Every table that holds workspace data carries `organization_id` and is either under forced row-level security or closed to the tenant database role (sign-in, membership and role-change tables, reached only by the server's own code); a test checks both. All 47 tables are defined in [`db/migrations`](db/migrations).

![Data model](docs/diagrams/07-data-model.png)

### Role changes
Nobody's role changes until someone senior enough confirms it, never the person who asked or the person it is about. Everything is checked again at the moment of confirming, and the workspace always keeps someone who can approve CRM updates.

![Role changes](docs/diagrams/08-role-changes.png)

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS 4, Motion (animations), Lucide icons |
| Validation | Zod 4 (API input and AI output) |
| Database | PostgreSQL: PGlite (embedded) locally and in tests, Neon when deployed, via `pg` |
| AI | Groq only: `openai/gpt-oss-120b` (analysis, briefs), `openai/gpt-oss-20b` (Copilot), Llama Prompt Guard 2 (screening), Whisper (transcription) |
| AI tooling | Model Context Protocol SDK (`@modelcontextprotocol/sdk`) |
| Auth | Self-hosted sessions, scrypt password hashes, Google OAuth (PKCE), TOTP authenticator codes |
| Files | `mammoth` (DOCX), `unpdf` (PDF) |
| Email | `nodemailer` over SMTP, `.ics` calendar invitations |
| Tests | Vitest (unit and integration), Playwright (browser) |
| Hosting target | Vercel Hobby (Singapore) + Neon Free (Singapore) |

## Project structure

```
db/migrations/          SQL schema, applied in order
docs/                   design, security, operations and test documentation
  diagrams/             architecture, workflow, data-model and role-change diagrams
  samples/              fictional transcripts used by the demo and the tests
e2e/                    Playwright browser tests
mcp/skills/             an agent skill for using the MCP server
public/email/           pictures used in account emails
scripts/                database migration and admin scripts
src/app/                pages (App Router), /api/v1, /api/mcp, Google OAuth routes
src/components/         shared UI
src/lib/
  ai/                   LLM gateway, Groq provider, rules-only reader, output validation
  guardrails/           sanitising, prompt-injection detection, PII masking, evidence checks
  policy/ proposals/    field and stage rules, proposal building
  approvals/            human approval and CRM write-back
  crm/                  adapter contract and the built-in CRM
  intelligence/         risk, next actions, reliability, sales-prep briefs
  copilot/ mcp/         Rep Copilot tools and the MCP server
  auth/ db/ audit/ ratelimit/ services/ transcripts/ email/ …
tests/                  Vitest suites
```

## Testing

```bash
npm run verify      # type check, unit + integration tests, production build
npm run build && npm run test:e2e   # browser tests against the production build
```

The automated tests use an in-memory PostgreSQL and fake Groq and Google responses, so they need no keys and spend nothing. Safety rules are tested as refusals: each test shows that the unsafe thing cannot happen. Results and dates are in the [test report](docs/TEST_REPORT.md).

## Deployment

The [deployment guide](docs/DEPLOYMENT_GUIDE.md) covers Vercel Hobby, Neon Free and Groq Free step by step, with no payment card. Apply the schema with:

```bash
npm run db:migrate
```

Vercel Hobby is for non-commercial use only.

## Documentation

| Topic | Documents |
|---|---|
| Product | [Requirements](docs/PRODUCT_REQUIREMENTS.md) · [Demo guide](docs/DEMO_GUIDE.md) |
| Design | [Architecture](docs/SYSTEM_ARCHITECTURE.md) · [Decisions](docs/ARCHITECTURE_DECISIONS.md) · [Database](docs/DATABASE_DESIGN.md) · [API](docs/API_SPECIFICATION.md) |
| AI | [Agent design](docs/AI_AGENT_DESIGN.md) · [Groq](docs/GROQ_INTEGRATION.md) · [MCP guide](docs/MCP_GUIDE.md) · [Workflow](docs/TRANSCRIPT_TO_CRM_WORKFLOW.md) · [Evidence and safety](docs/EVIDENCE_AND_SAFETY.md) |
| Trust | [Security](docs/SECURITY_MODEL.md) · [Privacy](docs/PRIVACY.md) · [CRM integrations](docs/CRM_INTEGRATIONS.md) |
| Running | [Free-tier limits](docs/FREE_TIER_LIMITS.md) · [Deployment](docs/DEPLOYMENT_GUIDE.md) · [Operations](docs/OPERATIONS.md) |
| Quality | [Testing strategy](docs/TESTING_STRATEGY.md) · [Test report](docs/TEST_REPORT.md) · [Known limitations](docs/KNOWN_LIMITATIONS.md) · [Changelog](CHANGELOG.md) |

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md). Some rules must not be weakened: analysis code never writes deal records, every tenant query goes through `withTenant`, and no AI or tool module may import the approval service.

**Safety notice:** don't upload confidential or real personal information to a guest workspace or to a deployment nobody has assessed.

## License
[MIT](LICENSE)
