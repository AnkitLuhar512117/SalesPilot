# Deployment guide: Vercel Hobby + Neon Free + Groq Free

**Deployed on 9 December 2026** at https://salespilot-black.vercel.app (Vercel Hobby, Singapore `sin1`, Neon Free in Singapore), from this folder with the Vercel CLI. Checked live: the health check, the landing page, the Flight SP-101 cartoon and QR code, a guest sample workspace (the database connection), the security headers, and the MCP endpoint refusing a request without a token. Not yet checked live: Google sign-in, email sending, Groq analysis and the owner console. Re-check [FREE_TIER_LIMITS.md](FREE_TIER_LIMITS.md) before changing plans.

Deploying with the CLI instead of a GitHub import: `npx vercel@latest login` (a device code you approve in the browser), `vercel link`, add the variables below with `vercel env add NAME --environment production`, then `vercel deploy --prod`. `vercel.json` sets the framework to Next.js and the region; `.vercelignore` keeps `.env.local` and local data out of the upload.

## Before you start
- Do not add a payment card anywhere. If a step asks for one, stop.
- Vercel Hobby is for non-commercial use.
- Do not buy a domain; use the `*.vercel.app` address.
- Free accounts needed: GitHub, Vercel, Neon, Groq (optional; the site works without it), Google (optional, for Google sign-in).

## 1. Check locally
```powershell
npm install
```
```powershell
npm run verify
```

## 2. Push to GitHub
```powershell
git init -b main
```
```powershell
git add .
```
```powershell
git status
```
Confirm no `.env.local`, `.data/` or `node_modules/` is listed, then commit and push to a new repository.

## 3. Create the database
1. In Neon, create one project on the Free plan in the same region as the Vercel functions. This project uses **AWS Asia Pacific (Singapore), `aws-ap-southeast-1`**, and `vercel.json` runs the functions in Singapore (`sin1`; the Hobby plan allows one region of your choice). The two must match: every database round trip goes between them, and a page makes several. A region can't be changed later; moving means a new Neon project and running the migrations on it.
2. Put both connection strings in `.env.local`: `DATABASE_URL` (pooled, host ends in `-pooler`) and `DATABASE_URL_UNPOOLED` (direct). With the Neon CLI linked to the project, `neon env pull` writes both.
3. Apply the schema from your machine. The script reads `.env.local` and uses the direct connection, because the pooler can't hold the session a migration needs:

```powershell
npm run db:migrate
```

With `DATABASE_URL` in `.env.local`, `npm run dev` also uses Neon instead of the embedded database.

Expected output: `Applied: 0001_init.sql, 0002_activity_meeting_link.sql, 0003_identity_and_contact.sql`. The migration creates the role `salespilot_app`. If it fails on role creation or `GRANT`, the database user lacks `CREATEROLE`; use the project's owner role.

## 4. Create the application secret
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## 5. Deploy on Vercel
Import the repository as a Next.js project on the Hobby plan and set these environment variables **before the first deployment**:

| Variable | Value |
|---|---|
| `DATABASE_URL` | Neon pooled connection string. On Vercel the pool is attached with `attachDatabasePool` so idle connections are closed |
| `APP_SECRET` | the secret from step 4 |
| `GROQ_API_KEY` | your key, or leave unset for rules-only analysis |
| `ADMIN_EMAILS` | the owner's address |
| `APP_URL` | the site address, for example `https://your-project.vercel.app` |

Everything else has safe defaults (see [`.env.example`](../.env.example)). Sign-up is open by default; set `ALLOW_SIGNUP=false` to close it. Mark the secrets as sensitive. No build settings need changing.

## 6. Verify the live site
| Check | Expected |
|---|---|
| `/api/v1/health` | `{"data":{"status":"ok"}}` (does not touch the database) |
| Explore with sample data | Workspace loads (proves the database works) |
| Sign up as the owner (email, then open the confirmation link; or Google) | **Owner console** appears; other accounts do not see it |
| Send a contact message | It appears in the owner console |
| Analyze the Acme sample | Evidence and a pending proposal |
| Approve with the code | "SalesPilot CRM write-back: succeeded" |
| Activity page | "Hash chain intact" |
| Rep role | Cannot approve |
| Delete meeting data; delete guest workspace | Both succeed |
| Analysis with a key | Label "Powered by Groq" |
| Response headers | CSP present; session cookie has `Secure` and `HttpOnly` |
| Two private windows | Neither sees the other's data |

Tenant isolation, Groq and Google sign-in have not been exercised on these providers, so do not skip the last checks.

## Updating and rolling back
Run `npm run db:migrate` against Neon before deploying code that adds a migration (this release adds `0005_team_calendar_copilot_mcp.sql`, `0006_approval_authenticator.sql` and `0007_mfa_recovery.sql`). Vercel can promote an earlier deployment; database changes are not rolled back automatically.

## Turning things off
- Groq: set `GROQ_ENABLED=false` and redeploy, or remove or revoke the key.
- Site: pause or delete the Vercel project.

## Google sign-in
Optional, and not yet tested against real Google. Creating an OAuth client in Google Cloud Console needs no payment card; if you are asked for one, stop.

1. In Google Cloud Console create a project, then configure the OAuth consent screen (external, with the basic `openid`, `email` and `profile` scopes, plus `https://www.googleapis.com/auth/calendar.events` if you want calendar booking). Enable the **Google Calendar API** for the project.
2. Create an OAuth client of type **Web application**.
3. Add the authorized redirect URI `<site>/api/auth/google/callback`. For local use: `http://localhost:3000/api/auth/google/callback`.
4. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `APP_URL`, then redeploy or restart.

Sign-in and calendar use the same redirect URI. Calendar access is asked for separately, only when a person clicks **Connect Google Calendar** in Settings or on a meeting. Set `GOOGLE_CALENDAR_ENABLED=false` to hide booking.

While the consent screen is in testing mode, only the test users you list (up to 100) can sign in, and Google expires calendar access after 7 days. Publishing an app that asks for the calendar scope requires Google's verification.

## Account email
Optional. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and optionally `SMTP_FROM`. A free Gmail account works with an app password (`smtp.gmail.com`, port 587) within Gmail's daily sending limit. Without SMTP, invitation links are shown to copy and email verification and password reset are unavailable.

## MCP server
On by default at `<site>/api/mcp`. Set `MCP_ENABLED=false` to turn it off. See [MCP_GUIDE.md](MCP_GUIDE.md).

## Accounts
With SMTP set, password sign-ups get a verification email. An owner address signs up like any other, but the owner console opens only after the address is confirmed: the emailed link, a password reset link, or Google sign-in. Without SMTP, use Google sign-in for the owner.

## Running elsewhere
Any host with Node 20.9 or later: `npm run build`, then `npm start`, with `DATABASE_URL` and `APP_SECRET` set. Behind a proxy that sets `x-forwarded-for`, set `TRUST_PROXY=true`. Without `VERCEL` set, the app does not force these two variables, so set them yourself.
