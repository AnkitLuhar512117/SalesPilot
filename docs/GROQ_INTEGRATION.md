# Groq integration

**Status:** implemented and tested against a fake HTTP layer. One live pre-meeting brief was made on 5 December 2026 and returned cited output. Transcript analysis, the Copilot, transcription and screening have not been run against the live API.

## Models
Groq is the only provider. Each feature uses one model and has its own reservation budget, so one feature running out does not stop the others. A model that answers 429 is paused for the time Groq asks; nothing switches to another provider.

| Feature | Setting | Default model | App budget per day |
|---|---|---|---|
| Transcript analysis, briefs | `GROQ_MODEL` | `openai/gpt-oss-120b` | `GROQ_DAILY_REQUEST_CAP` requests, `GROQ_DAILY_TOKEN_CAP` tokens |
| Rep Copilot (tool calling) | `GROQ_FAST_MODEL` | `openai/gpt-oss-20b` | 900 requests, 190,000 tokens |
| Safety screening of questions and notes | `GROQ_GUARD_MODEL` | `meta-llama/llama-prompt-guard-2-86m` | 13,000 requests |
| Recording transcription | `GROQ_STT_MODEL` | `whisper-large-v3-turbo` | 27,000 audio seconds (6,800 per hour) |

When a model is unavailable or its budget is spent, the feature falls back to the labelled rules-only path (the Copilot says "Rules-only mode: no AI was used"); transcription simply refuses, because there is no rules-only transcription.

## Request
`POST {GROQ_API_BASE_URL}/chat/completions` with:

| Field | Value |
|---|---|
| `model` | `GROQ_MODEL`, default `openai/gpt-oss-120b` |
| `temperature` | 0.1 |
| `max_completion_tokens` | up to `GROQ_MAX_OUTPUT_TOKENS`, reduced to fit the per-minute budget |
| `reasoning_effort` / `include_reasoning` | `low` / `false` (gpt-oss models only) |
| `response_format` | `json_schema`, `strict: true`, generated from the Zod schema |
| timeout | `GROQ_TIMEOUT_MS` (45 s) |

Strict mode requires every property to be listed as required and `additionalProperties: false`. Length limits are removed from the wire schema and enforced by Zod on the response.

## Gateway and fallback

```mermaid
flowchart TD
  A[Request] --> M{Mode requested}
  M -->|demo| D[Deterministic engine]
  M -->|groq| K{Key set and enabled?}
  K -->|no| D
  K -->|yes| S{Input within size and token limits?}
  S -->|no| D
  S -->|yes| Q{Quota reservation granted?}
  Q -->|no| D
  Q -->|yes| C[Call Groq]
  C -->|429| X[Set shared cooldown] --> D
  C -->|network or 5xx| R{Attempt 1?}
  C -->|invalid output| R
  C -->|timeout, auth, rejected, refusal, truncated| D
  R -->|yes| Q
  R -->|no| D
  C -->|valid| V[Evidence verification]
  D --> V
```

At most two attempts. No other AI provider is ever tried. A fallback result is labelled **Basic analysis · rules only, no language model** and shows the reason; a Groq result is labelled **Powered by Groq**.

## Key handling
- Read only from the server environment (`GROQ_API_KEY`) and placed only in the `Authorization` header.
- Not stored in the database, not sent to the browser, not included in errors; network errors are replaced with fixed messages.
- Output containing a key-like string is rejected; logs pass through redaction.

## Data sent
Segment id, speaker name, side and text, plus the meeting date. Emails, phone numbers, card-like numbers, some ID formats and credentials are replaced with reversible placeholders. Suspected injection segments are replaced with a fixed notice. **Speaker names, company names and business content are sent as they are.** See [PRIVACY.md](PRIVACY.md).

## Setup and live check
1. Create a free key in the Groq console. Keep the organisation on the Free plan.
2. Put `GROQ_API_KEY=` in `.env.local` (local) or the Vercel environment settings, then restart or redeploy. Groq is then used for everyone by default.
3. Open **New analysis** and analyse the Acme sample.
4. Confirm the **Powered by Groq** label, verified evidence, and a token count on the Settings page.
5. If you see Basic analysis, the displayed reason says why. A "rejected the request" message usually means the model id has been retired: check https://console.groq.com/docs/deprecations.

## Limits
See [FREE_TIER_LIMITS.md](FREE_TIER_LIMITS.md). The token estimate (characters ÷ 3.6) is approximate; Groq's own limit is authoritative and a 429 is handled.
