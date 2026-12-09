# Free-tier limits and cost guardrails

Budget: **₹0**. Verified against provider documentation on **4 December 2026**. Free tiers change; re-check before every deployment.

## Selected services

| Service | Role | Card required | Behaviour at limit | Auto-upgrade |
|---|---|---|---|---|
| Vercel Hobby | Hosting (Next.js) | Not stated on the plan page; card details are only mentioned for upgrading | Feature paused, usually until 30 days pass | No. No overage billing on Hobby |
| Neon Free | PostgreSQL | Neon FAQ states no card required | Compute suspended until next period; writes fail when storage is full | No |
| Groq Free | AI inference | Free plan | HTTP 429 with `retry-after` | No, unless you switch plan yourself |
| GitHub (public repo) | Source, CI | No | Actions are free for public repositories | No |

### Vercel Hobby
- Included monthly: 1,000,000 function invocations, 4 active CPU-hours, 360 GB-hours memory, 100 GB fast data transfer.
- Function duration: 300 s maximum. Memory: 2 GB maximum.
- Request body: 4.5 MB. SalesPilot caps uploads at 2 MB.
- **Restriction:** Vercel's fair-use guidelines limit Hobby to non-commercial, personal use. A portfolio demo fits. **Selling SalesPilot would require moving hosts or paying.** The app is a standard Node.js server (`next start`), so it is not locked in.
- Source: https://vercel.com/docs/plans/hobby, https://vercel.com/docs/functions/limitations

### Neon Free
- 100 projects, 10 branches per project, 100 CU-hours per project per month, 1 GB storage per project, 5 GB egress per project per month.
- Scales to zero after 5 minutes idle (first request afterwards is slower).
- No data is deleted when limits are hit.
- Safe configuration: one project, use the **pooled** connection string, never add a card or switch plan.
- Source: https://neon.com/docs/introduction/plans

### Groq Free (`openai/gpt-oss-120b`, default)
| Limit | Value |
|---|---|
| Requests per minute | 30 |
| Requests per day | 1,000 |
| Tokens per minute | 8,000 |
| Tokens per day | 200,000 |

- Limits apply per organisation, so every public visitor shares them.
- **The 8,000 TPM limit is the tightest constraint.** One analysis (prompt + transcript + output) must fit inside it, so Groq analysis accepts about 11,000 transcript characters. Deterministic mode accepts more.
- `llama-3.3-70b-versatile` and `llama-3.1-8b-instant` were shut down on 16 August 2026 and are not used.
- Source: https://console.groq.com/docs/rate-limits, https://console.groq.com/docs/models, https://console.groq.com/docs/deprecations

### Other Groq models used
The Copilot (`openai/gpt-oss-20b`), screening (`meta-llama/llama-prompt-guard-2-86m`) and transcription (`whisper-large-v3-turbo`) have their own free-tier limits on Groq, checked by the user on the Groq limits page on 5 December 2026. The app keeps each under its own budget, a little below those limits: see [GROQ_INTEGRATION.md](GROQ_INTEGRATION.md#models). Free-tier limits change; check https://console.groq.com/settings/limits.

## Application caps (defaults, all configurable)

| Variable | Default | Meaning |
|---|---|---|
| `GROQ_DAILY_REQUEST_CAP` | 120 | Shared-key requests per UTC day |
| `GROQ_DAILY_TOKEN_CAP` | 150000 | Shared-key tokens per UTC day |
| `GROQ_TPM_BUDGET` | 7600 | Rolling one-minute token reservation |
| `GROQ_SESSION_DAILY_CAP` | 5 | AI analyses per demo session per day |
| `GROQ_IP_DAILY_CAP` | 10 | AI analyses per IP per day |
| `GROQ_USER_DAILY_CAP` | 30 | AI analyses per signed-in user per day |
| `GROQ_MAX_CONCURRENCY` | 2 | Simultaneous Groq calls |
| `GROQ_MAX_TRANSCRIPT_CHARS` | 11000 | AI-mode transcript size |
| `GROQ_MAX_OUTPUT_TOKENS` | 3200 | `max_completion_tokens` |
| `GROQ_TIMEOUT_MS` | 45000 | Per-request timeout |
| `GROQ_ENABLED` | true | Kill switch |

When any cap is reached the app switches to the **rules-only reader** and labels the result as such. The token cap resets at 00:00 UTC.

## Estimated capacity
A typical analysis uses roughly 4,000–7,000 tokens. With a 150,000 daily cap that is **about 20–35 AI analyses per day** for the whole public site, and at most one or two per minute. Deterministic mode is limited only by hosting and database quotas. These are estimates, not measurements.

Database: a processed meeting stores tens of kilobytes. Demo workspaces expire after 24 hours and are purged, so 1 GB is ample for a portfolio demo.

## Alternatives considered

| Option | Why not selected |
|---|---|
| Supabase Free | 500 MB per database; projects pause after 7 days of low activity, which breaks a portfolio link |
| Cloudflare Workers + D1 | 10 ms CPU per request on Free is risky for SSR and PDF/DOCX parsing; D1 is SQLite with no row-level security |
| Render / Fly free web services | Not evaluated in depth |
| Redis, queues, object storage, paid monitoring | Not needed; replaced by Postgres tables and synchronous processing |

## Billing safety checklist
1. Do not add a payment card to Vercel, Neon or Groq.
2. Keep the Groq organisation on the Free plan.
3. Do not enable add-ons, integrations or trials in any dashboard.
4. Use the provider subdomain (`*.vercel.app`); do not buy a domain.
