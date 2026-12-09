/** RateLimitService: database-backed so limits hold across serverless instances. */
import { config } from "../config";
import { asSystem } from "../db/client";
import { AppError } from "../errors";
import { logger } from "../observability/logger";

export async function consume(bucket: string, limit: number, windowSeconds: number): Promise<boolean> {
  const windowStart = new Date(Math.floor(Date.now() / (windowSeconds * 1000)) * windowSeconds * 1000).toISOString();
  return asSystem(async (q) => {
    const [row] = await q.query<{ count: number }>(
      `INSERT INTO rate_limit_buckets (bucket_key, window_start, count) VALUES ($1, $2, 1)
       ON CONFLICT (bucket_key, window_start) DO UPDATE SET count = rate_limit_buckets.count + 1
       RETURNING count`,
      [bucket, windowStart],
    );
    return Number(row!.count) <= limit;
  });
}

export async function enforce(bucket: string, limit: number, windowSeconds: number): Promise<void> {
  if (!(await consume(bucket, limit, windowSeconds))) {
    logger.warn("rate_limit.exceeded", { bucket: bucket.split(":")[0] });
    throw new AppError("rate_limited", "Too many requests. Please wait a moment and try again.");
  }
}

export interface QuotaSubject {
  sessionKey: string;
  ipHash: string;
  /** Set for signed-in (non-demo) users. */
  userKey: string | null;
}

export type Reservation = { ok: true; id: string } | { ok: false; reason: string };

const todayStart = () => `${new Date().toISOString().slice(0, 10)}T00:00:00Z`;

/** Groq's free limits are per model (console.groq.com/settings/limits, read 5 December 2026); these stay under them. */
export interface ModelBudget { requestsPerDay: number; tokensPerDay: number; tokensPerMinute: number; requestsPerMinute: number; audioSecondsPerHour?: number; audioSecondsPerDay?: number }

export type ModelKind = "main" | "fast" | "guard" | "speech";

export function modelFor(kind: ModelKind): string {
  const c = config();
  return { main: c.GROQ_MODEL, fast: c.GROQ_FAST_MODEL, guard: c.GROQ_GUARD_MODEL, speech: c.GROQ_STT_MODEL }[kind];
}

export function budgetFor(kind: ModelKind): ModelBudget {
  const c = config();
  switch (kind) {
    case "main": return { requestsPerDay: c.GROQ_DAILY_REQUEST_CAP, tokensPerDay: c.GROQ_DAILY_TOKEN_CAP, tokensPerMinute: c.GROQ_TPM_BUDGET, requestsPerMinute: 28 };
    case "fast": return { requestsPerDay: 900, tokensPerDay: 190_000, tokensPerMinute: 7_600, requestsPerMinute: 28 };
    case "guard": return { requestsPerDay: 13_000, tokensPerDay: 450_000, tokensPerMinute: 14_000, requestsPerMinute: 28 };
    case "speech": return { requestsPerDay: 1_800, tokensPerDay: Number.MAX_SAFE_INTEGER, tokensPerMinute: Number.MAX_SAFE_INTEGER, requestsPerMinute: 18, audioSecondsPerHour: 6_800, audioSecondsPerDay: 27_000 };
  }
}

const cooldownKey = (model: string) => `groq_cooldown:${model}`;

/**
 * Reserves shared Groq capacity for one call before it is made. For speech, "estimatedTokens" is audio seconds.
 * Denials are reasons a person can read; the caller falls back to the labelled rules-only engine.
 */
export async function reserveAi(subject: QuotaSubject, estimatedTokens: number, kind: ModelKind = "main"): Promise<Reservation> {
  const c = config();
  const model = modelFor(kind);
  const budget = budgetFor(kind);
  return asSystem(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(727275)");
    const flag = await q.query("SELECT 1 FROM system_flags WHERE key = $1 AND expires_at > now()", [cooldownKey(model)]);
    if (flag.length) return { ok: false, reason: "The free AI allowance is cooling down after a rate-limit response." };
    const [u] = await q.query<Record<string, string>>(
      `SELECT count(*) AS requests,
              coalesce(sum(tokens), 0) AS tokens,
              count(*) FILTER (WHERE session_key = $2) AS session_requests,
              count(*) FILTER (WHERE ip_hash = $3) AS ip_requests,
              count(*) FILTER (WHERE user_key = $4) AS user_requests,
              count(*) FILTER (WHERE created_at > now() - interval '60 seconds') AS minute_requests,
              coalesce(sum(tokens) FILTER (WHERE created_at > now() - interval '60 seconds'), 0) AS minute_tokens,
              coalesce(sum(tokens) FILTER (WHERE created_at > now() - interval '1 hour'), 0) AS hour_tokens,
              count(*) FILTER (WHERE active AND lease_expires_at > now()) AS in_flight
         FROM ai_reservations WHERE created_at >= $1 AND model = $5`,
      [todayStart(), subject.sessionKey, subject.ipHash, subject.userKey, model],
    );
    const n = (k: string) => Number(u![k] ?? 0);
    const deny = (reason: string): Reservation => ({ ok: false, reason });
    if (n("requests") >= budget.requestsPerDay) return deny(kind === "main" ? "Today's shared analysis limit has been reached." : "Today's shared limit for this feature has been reached.");
    if (n("tokens") + estimatedTokens > budget.tokensPerDay) return deny("Today's shared token budget has been used up.");
    if (budget.audioSecondsPerDay !== undefined) {
      if (n("tokens") + estimatedTokens > budget.audioSecondsPerDay) return deny("Today's shared audio allowance has been used up.");
      if (n("hour_tokens") + estimatedTokens > budget.audioSecondsPerHour!) return deny("The shared audio allowance for this hour is used up. Try again later.");
    }
    if (kind !== "guard") {
      if (subject.userKey) {
        const cap = kind === "fast" ? c.GROQ_COPILOT_USER_DAILY_CAP : kind === "speech" ? 30 : c.GROQ_USER_DAILY_CAP;
        if (n("user_requests") >= cap) return deny("You have reached your daily limit for this feature.");
      } else {
        const sessionCap = kind === "fast" ? c.GROQ_SESSION_DAILY_CAP * 4 : c.GROQ_SESSION_DAILY_CAP;
        const ipCap = kind === "fast" ? c.GROQ_IP_DAILY_CAP * 4 : c.GROQ_IP_DAILY_CAP;
        if (n("session_requests") >= sessionCap) return deny("This guest session has used its analyses for today.");
        if (n("ip_requests") >= ipCap) return deny("Your network has used its analyses for today.");
      }
    }
    if (n("minute_requests") >= budget.requestsPerMinute) return deny("The shared per-minute limit is busy. Try again in a minute.");
    if (n("minute_tokens") + estimatedTokens > budget.tokensPerMinute) return deny("The shared per-minute limit is busy. Try again in a minute.");
    if (n("in_flight") >= c.GROQ_MAX_CONCURRENCY * (kind === "guard" ? 4 : 1)) return deny("Too many analyses are running right now.");
    const lease = new Date(Date.now() + c.GROQ_TIMEOUT_MS * (kind === "speech" ? 3 : 1) + 10_000).toISOString();
    const [row] = await q.query<{ id: string }>(
      `INSERT INTO ai_reservations (session_key, ip_hash, user_key, tokens, lease_expires_at, model) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [subject.sessionKey, subject.ipHash, subject.userKey, estimatedTokens, lease, model],
    );
    return { ok: true, id: row!.id };
  });
}

export async function releaseAi(id: string, actualTokens: number | null): Promise<void> {
  await asSystem((q) => q.query("UPDATE ai_reservations SET active = false, tokens = coalesce($2, tokens) WHERE id = $1", [id, actualTokens]));
}

export async function setAiCooldown(seconds: number, kind: ModelKind = "main"): Promise<void> {
  const until = new Date(Date.now() + Math.min(Math.max(seconds, 5), 86_400) * 1000).toISOString();
  await asSystem((q) =>
    q.query(
      `INSERT INTO system_flags (key, value, expires_at) VALUES ($1, '1', $2)
       ON CONFLICT (key) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
      [cooldownKey(modelFor(kind)), until],
    ),
  );
}

export interface AiStatus {
  /** A key is present and the operator has not switched it off. */
  configured: boolean;
  available: boolean;
  reason: string | null;
  model: string;
  requestsToday: number;
  requestCap: number;
  tokensToday: number;
  tokenCap: number;
  maxChars: number;
}

export async function aiStatus(): Promise<AiStatus> {
  const c = config();
  const usage = await asSystem(async (q) => {
    const [u] = await q.query<{ requests: string; tokens: string }>(
      "SELECT count(*) AS requests, coalesce(sum(tokens),0) AS tokens FROM ai_reservations WHERE created_at >= $1 AND model = $2",
      [todayStart(), c.GROQ_MODEL],
    );
    const flag = await q.query("SELECT 1 FROM system_flags WHERE key = $1 AND expires_at > now()", [cooldownKey(c.GROQ_MODEL)]);
    return { requests: Number(u!.requests), tokens: Number(u!.tokens), cooling: flag.length > 0 };
  });
  const reason = !c.GROQ_API_KEY ? "No AI key is configured on this server."
    : !c.GROQ_ENABLED ? "AI analysis is switched off by the site owner."
    : usage.cooling ? "The AI service is busy; please try again later."
    : usage.requests >= c.GROQ_DAILY_REQUEST_CAP || usage.tokens >= c.GROQ_DAILY_TOKEN_CAP ? "Today's shared allowance is used up."
    : null;
  return {
    configured: Boolean(c.GROQ_API_KEY) && c.GROQ_ENABLED,
    available: reason === null,
    reason,
    model: c.GROQ_MODEL,
    requestsToday: usage.requests,
    requestCap: c.GROQ_DAILY_REQUEST_CAP,
    tokensToday: usage.tokens,
    tokenCap: c.GROQ_DAILY_TOKEN_CAP,
    maxChars: c.GROQ_MAX_TRANSCRIPT_CHARS,
  };
}
