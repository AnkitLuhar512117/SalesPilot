import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : v.toLowerCase() === "true"));

const int = (fallback: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : Number(v)))
    .pipe(z.number().int().nonnegative());

const str = (fallback: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : v));

const schema = z.object({
  DATABASE_URL: str(""),
  APP_SECRET: str(""),
  GROQ_API_KEY: str(""),
  GROQ_API_BASE_URL: str("https://api.groq.com/openai/v1"),
  GROQ_MODEL: str("openai/gpt-oss-120b"),
  /** Smaller, faster model for the Copilot chat. */
  GROQ_FAST_MODEL: str("openai/gpt-oss-20b"),
  /** Prompt-injection classifier used to screen pasted notes, documents and transcripts. */
  GROQ_GUARD_MODEL: str("meta-llama/llama-prompt-guard-2-86m"),
  /** Speech to text for uploaded recordings. */
  GROQ_STT_MODEL: str("whisper-large-v3-turbo"),
  GROQ_ENABLED: bool(true),
  GROQ_DAILY_REQUEST_CAP: int(900),
  GROQ_DAILY_TOKEN_CAP: int(190_000),
  GROQ_TPM_BUDGET: int(7_600),
  GROQ_SESSION_DAILY_CAP: int(5),
  GROQ_IP_DAILY_CAP: int(10),
  GROQ_USER_DAILY_CAP: int(60),
  GROQ_COPILOT_USER_DAILY_CAP: int(120),
  GROQ_MAX_CONCURRENCY: int(2),
  GROQ_MAX_TRANSCRIPT_CHARS: int(11_000),
  GROQ_MAX_OUTPUT_TOKENS: int(3_200),
  GROQ_TIMEOUT_MS: int(45_000),
  ALLOW_SIGNUP: bool(true),
  ADMIN_EMAILS: str(""),
  GOOGLE_CLIENT_ID: str(""),
  GOOGLE_CLIENT_SECRET: str(""),
  APP_URL: str(""),
  GOOGLE_CALENDAR_ENABLED: bool(true),
  SMTP_HOST: str(""),
  SMTP_PORT: int(587),
  SMTP_USER: str(""),
  SMTP_PASS: str(""),
  /** Sender shown on account emails; defaults to SMTP_USER. */
  SMTP_FROM: str(""),
  /** Where contact-form messages are emailed. Empty: to the addresses in ADMIN_EMAILS. */
  CONTACT_EMAIL: str(""),
  /** Look up daily exchange rates from a free public source. Set to false to use only rates typed by an admin. */
  FX_LIVE_ENABLED: bool(true),
  MAX_AUDIO_BYTES: int(24_000_000),
  MCP_ENABLED: bool(true),
  DEMO_TTL_HOURS: int(24),
  DEMO_MAX_ACTIVE: int(400),
  TRANSCRIPT_RETENTION_DAYS: int(30),
  MAX_UPLOAD_BYTES: int(2_000_000),
  MAX_TRANSCRIPT_CHARS: int(60_000),
  TRUST_PROXY: bool(false),
});

export type Config = z.infer<typeof schema> & { appSecret: string };

const DEV_SECRET = "local-development-secret-not-for-deployment";

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.parse(env);
  const deployed = Boolean(env.VERCEL);
  if (deployed && parsed.APP_SECRET.length < 32) {
    throw new Error("APP_SECRET must be set to at least 32 characters in a deployed environment.");
  }
  if (deployed && !parsed.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in a deployed environment.");
  }
  return {
    ...parsed,
    TRUST_PROXY: parsed.TRUST_PROXY || deployed,
    appSecret: parsed.APP_SECRET || DEV_SECRET,
  };
}

let cached: Config | undefined;
export function config(): Config {
  return (cached ??= loadConfig());
}
export function resetConfigForTests(): void {
  cached = undefined;
}
