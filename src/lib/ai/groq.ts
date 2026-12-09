/** GroqProvider: the only real inference provider. Server side only; the key never leaves this module's request headers. */
import { config } from "../config";

export interface CompletionRequest {
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: unknown;
  maxTokens: number;
}

export interface Completion {
  content: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

export type ProviderErrorKind = "rate_limited" | "unavailable" | "timeout" | "auth" | "rejected" | "truncated" | "refusal";

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
  get retryable() {
    return this.kind === "unavailable";
  }
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  complete(request: CompletionRequest): Promise<Completion>;
}

let fetchOverride: typeof fetch | undefined;
/** Tests replace the network layer, never the provider logic. */
export function setGroqFetchForTests(impl: typeof fetch | undefined) {
  fetchOverride = impl;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}
export interface ToolSpec { type: "function"; function: { name: string; description: string; parameters: unknown } }

export interface Transcription { text: string; durationSeconds: number | null; segments: Array<{ start: number; end: number; text: string }> }

export class GroqProvider implements LlmProvider {
  readonly name = "groq";
  readonly model: string;
  private readonly fetchImpl: typeof fetch;
  constructor(fetchImpl?: typeof fetch, model?: string) {
    this.fetchImpl = fetchImpl ?? fetchOverride ?? fetch;
    this.model = model ?? config().GROQ_MODEL;
  }

  private async post(path: string, init: { json?: unknown; form?: FormData }, timeoutMs = config().GROQ_TIMEOUT_MS): Promise<Response> {
    const c = config();
    let response: Response;
    try {
      response = await this.fetchImpl(`${c.GROQ_API_BASE_URL}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${c.GROQ_API_KEY}`, ...(init.json ? { "Content-Type": "application/json" } : {}) },
        body: init.json ? JSON.stringify(init.json) : init.form,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new ProviderError(timedOut ? "timeout" : "unavailable", timedOut ? "The AI service did not respond in time." : "The AI service could not be reached.");
    }
    if (!response.ok) {
      if (response.status === 429) throw new ProviderError("rate_limited", "The AI service's rate limit was reached.", Number(response.headers.get("retry-after")) || 60);
      if (response.status === 401 || response.status === 403) throw new ProviderError("auth", "The AI service rejected the server credentials.");
      if (response.status === 413) throw new ProviderError("rejected", "The file is too large for the AI service.");
      if (response.status >= 500) throw new ProviderError("unavailable", `The AI service is unavailable (HTTP ${response.status}).`);
      throw new ProviderError("rejected", `The AI service rejected the request (HTTP ${response.status}).`);
    }
    return response;
  }

  /** One turn of a tool-calling conversation (used by the Copilot). The model only ever receives read-only tools. */
  async chat(messages: ChatMessage[], tools: ToolSpec[], maxTokens: number): Promise<{ message: ChatMessage; inputTokens: number | null; outputTokens: number | null }> {
    const reasoning = this.model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low", include_reasoning: false } : {};
    const response = await this.post("/chat/completions", { json: { model: this.model, temperature: 0.2, max_completion_tokens: maxTokens, ...reasoning, messages, ...(tools.length ? { tools, tool_choice: "auto" } : {}) } });
    const body = (await response.json().catch(() => null)) as { choices?: Array<{ finish_reason?: string; message?: ChatMessage }>; usage?: { prompt_tokens?: number; completion_tokens?: number } } | null;
    const message = body?.choices?.[0]?.message;
    if (!message) throw new ProviderError("unavailable", "The AI service returned an unreadable response.");
    return { message: { role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls }, inputTokens: body?.usage?.prompt_tokens ?? null, outputTokens: body?.usage?.completion_tokens ?? null };
  }

  /** Probability (0–1) that the text is a prompt-injection or jailbreak attempt, from Llama Prompt Guard. */
  async injectionScore(text: string): Promise<number> {
    const response = await this.post("/chat/completions", { json: { model: this.model, messages: [{ role: "user", content: text }] } }, 15_000);
    const body = (await response.json().catch(() => null)) as { choices?: Array<{ message?: { content?: string } }> } | null;
    const score = Number(body?.choices?.[0]?.message?.content);
    if (!Number.isFinite(score)) throw new ProviderError("unavailable", "The safety classifier returned an unreadable score.");
    return Math.min(1, Math.max(0, score));
  }

  async transcribe(file: Blob, filename: string, language?: string): Promise<Transcription> {
    const form = new FormData();
    form.set("file", file, filename);
    form.set("model", this.model);
    form.set("response_format", "verbose_json");
    form.set("temperature", "0");
    if (language) form.set("language", language);
    const response = await this.post("/audio/transcriptions", { form }, 180_000);
    const body = (await response.json().catch(() => null)) as { text?: string; duration?: number; segments?: Array<{ start: number; end: number; text: string }> } | null;
    if (!body || typeof body.text !== "string") throw new ProviderError("unavailable", "The AI service returned an unreadable transcription.");
    return { text: body.text, durationSeconds: body.duration ?? null, segments: (body.segments ?? []).map((x) => ({ start: x.start, end: x.end, text: x.text.trim() })) };
  }

  async complete(request: CompletionRequest): Promise<Completion> {
    const c = config();
    const reasoning = this.model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low", include_reasoning: false } : {};
    let response: Response;
    try {
      response = await this.fetchImpl(`${c.GROQ_API_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${c.GROQ_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          temperature: 0.1,
          max_completion_tokens: request.maxTokens,
          ...reasoning,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user },
          ],
          response_format: { type: "json_schema", json_schema: { name: request.schemaName, strict: true, schema: request.jsonSchema } },
        }),
        signal: AbortSignal.timeout(c.GROQ_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      // The underlying error is deliberately not propagated: it may echo request details.
      throw new ProviderError(timedOut ? "timeout" : "unavailable", timedOut ? "The AI service did not respond in time." : "The AI service could not be reached.");
    }

    if (!response.ok) {
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after")) || 60;
        throw new ProviderError("rate_limited", "The AI service's rate limit was reached.", retryAfter);
      }
      if (response.status === 401 || response.status === 403) throw new ProviderError("auth", "The AI service rejected the server credentials.");
      if (response.status >= 500) throw new ProviderError("unavailable", `The AI service is unavailable (HTTP ${response.status}).`);
      throw new ProviderError("rejected", `The AI service rejected the request (HTTP ${response.status}). Check the configured model.`);
    }

    const body = (await response.json().catch(() => null)) as {
      choices?: Array<{ finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    } | null;
    const choice = body?.choices?.[0];
    if (!choice?.message) throw new ProviderError("unavailable", "The AI service returned an unreadable response.");
    if (choice.message.refusal) throw new ProviderError("refusal", "The model declined to analyze this content.");
    if (choice.finish_reason === "length") throw new ProviderError("truncated", "The model response was cut off before completion.");
    return {
      content: choice.message.content ?? "",
      inputTokens: body?.usage?.prompt_tokens ?? null,
      outputTokens: body?.usage?.completion_tokens ?? null,
    };
  }
}
