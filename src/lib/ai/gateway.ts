/** LLMGateway: every model call goes through here. Quota, timeout, retry, validation, fallback and governance. */
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { config } from "../config";
import type { Engine } from "../domain/types";
import { logger } from "../observability/logger";
import { releaseAi, reserveAi, setAiCooldown, type QuotaSubject } from "../ratelimit/service";
import { GroqProvider, ProviderError, type LlmProvider } from "./groq";
import { toStrictJsonSchema, validateOutput } from "./output-validator";

export interface AgentRun {
  correlationId: string;
  task: string;
  provider: string;
  model: string;
  promptVersion: string;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number;
  validationOutcome: "valid" | "invalid" | "not_called" | "deterministic";
  violations: string[];
  retries: number;
  fallbackReason: string | null;
}

export interface GatewayRequest<T> {
  task: string;
  promptVersion: string;
  mode: Engine;
  subject: QuotaSubject;
  system: string;
  user: string;
  inputChars: number;
  schemaName: string;
  schema: z.ZodType<T>;
  deterministic: () => T;
}

export interface GatewayResult<T> {
  data: T;
  engine: Engine;
  /** Why AI mode was not used, when it was requested. */
  note: string | null;
  run: AgentRun;
}

const MAX_ATTEMPTS = 2;
export const estimateTokens = (text: string) => Math.ceil(text.length / 3.6);

let providerOverride: LlmProvider | undefined;
export function setProviderForTests(provider: LlmProvider | undefined) {
  providerOverride = provider;
}

export async function runStructured<T>(request: GatewayRequest<T>): Promise<GatewayResult<T>> {
  const c = config();
  const started = Date.now();
  const run: AgentRun = {
    correlationId: randomUUID(), task: request.task, provider: "deterministic", model: "rules-v1",
    promptVersion: request.promptVersion, inputTokens: null, outputTokens: null, durationMs: 0,
    validationOutcome: "deterministic", violations: [], retries: 0, fallbackReason: null,
  };

  const fallback = (reason: string | null): GatewayResult<T> => {
    // The deterministic engine passes through the same schema as the model.
    const data = request.schema.parse(request.deterministic());
    run.fallbackReason = reason;
    run.durationMs = Date.now() - started;
    if (reason) logger.warn("ai.fallback", { task: request.task, reason, correlationId: run.correlationId });
    return { data, engine: "demo", note: reason, run };
  };

  if (request.mode === "demo") return fallback(null);
  if (!c.GROQ_ENABLED || !c.GROQ_API_KEY) return fallback("AI analysis isn’t set up on this site.");
  if (request.inputChars > c.GROQ_MAX_TRANSCRIPT_CHARS) {
    return fallback(`The input exceeds the ${c.GROQ_MAX_TRANSCRIPT_CHARS.toLocaleString("en-US")}-character limit for AI analysis on the free plan.`);
  }

  const provider = providerOverride ?? new GroqProvider();
  const jsonSchema = toStrictJsonSchema(request.schema);
  const inputEstimate = estimateTokens(request.system + request.user + JSON.stringify(jsonSchema));
  // Groq rejects a single request that cannot fit inside the per-minute token budget.
  const maxTokens = Math.min(c.GROQ_MAX_OUTPUT_TOKENS, c.GROQ_TPM_BUDGET - inputEstimate);
  if (maxTokens < 800) return fallback("The input is too large for the free-tier per-minute token limit.");

  let lastReason = "AI analysis failed.";
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const reservation = await reserveAi(request.subject, inputEstimate + maxTokens);
    if (!reservation.ok) return fallback(attempt === 0 ? reservation.reason : lastReason);
    run.provider = provider.name;
    run.model = provider.model;
    run.retries = attempt;
    let used: number | null = null;
    try {
      const completion = await provider.complete({ system: request.system, user: request.user, schemaName: request.schemaName, jsonSchema, maxTokens });
      run.inputTokens = completion.inputTokens;
      run.outputTokens = completion.outputTokens;
      used = completion.inputTokens !== null && completion.outputTokens !== null ? completion.inputTokens + completion.outputTokens : null;
      const result = validateOutput(completion.content, request.schema);
      if (result.ok) {
        run.validationOutcome = "valid";
        run.durationMs = Date.now() - started;
        logger.info("ai.completed", { task: request.task, ms: run.durationMs, tokens: used, correlationId: run.correlationId });
        return { data: result.data, engine: "groq", note: null, run };
      }
      run.validationOutcome = "invalid";
      run.violations.push(result.violation);
      lastReason = "The model’s response failed validation and was discarded.";
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      run.validationOutcome = "not_called";
      run.violations.push(`provider:${error.kind}`);
      lastReason = error.message;
      if (error.kind === "rate_limited") await setAiCooldown(error.retryAfterSeconds ?? 60);
      if (!error.retryable) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
    } finally {
      await releaseAi(reservation.id, used);
    }
  }
  return fallback(lastReason);
}
