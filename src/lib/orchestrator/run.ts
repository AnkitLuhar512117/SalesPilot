/**
 * Orchestrator. Every pipeline (brief, debrief, approval follow-on, transcription, copilot answer) runs as named steps.
 * Each step records how it ran: done, degraded (a labelled fallback was used), skipped or failed. A required step that
 * fails stops the pipeline with a clear error; an optional step that fails is recorded and the pipeline continues.
 * The run log is stored per tenant so people can see exactly how a result was produced.
 */
import type { AuthContext } from "../auth/context";
import { withTenant } from "../db/client";
import { AppError } from "../errors";
import { logger } from "../observability/logger";

export type RunKind = "brief" | "debrief" | "approval" | "copilot" | "transcription";
export type StepStatus = "done" | "degraded" | "skipped" | "failed";

export interface StepRecord {
  name: string;
  label: string;
  status: StepStatus;
  /** e.g. "Groq · openai/gpt-oss-120b", "Rules only", "Code" */
  engine: string | null;
  note: string | null;
  ms: number;
}

export interface StepOutcome<T> { value: T; status?: StepStatus; engine?: string | null; note?: string | null }

export class Run {
  readonly steps: StepRecord[] = [];
  private readonly started = Date.now();
  constructor(readonly kind: RunKind) {}

  /** Runs a required step. If it throws, the step is recorded as failed and the error is passed on. */
  async step<T>(name: string, label: string, fn: () => Promise<StepOutcome<T>>): Promise<T> {
    const t = Date.now();
    try {
      const out = await fn();
      this.steps.push({ name, label, status: out.status ?? "done", engine: out.engine ?? null, note: out.note ?? null, ms: Date.now() - t });
      return out.value;
    } catch (error) {
      this.steps.push({ name, label, status: "failed", engine: null, note: error instanceof AppError ? error.message : "Unexpected error.", ms: Date.now() - t });
      throw error;
    }
  }

  /** Runs a step whose failure must not stop the pipeline; returns the fallback value instead. */
  async optional<T>(name: string, label: string, fallback: T, fn: () => Promise<StepOutcome<T>>): Promise<T> {
    try {
      return await this.step(name, label, fn);
    } catch (error) {
      logger.warn("orchestrator.optional_step_failed", { kind: this.kind, step: name, code: error instanceof AppError ? error.code : "unexpected" });
      return fallback;
    }
  }

  skip(name: string, label: string, note: string) {
    this.steps.push({ name, label, status: "skipped", engine: null, note, ms: 0 });
  }

  get status(): "succeeded" | "degraded" | "failed" {
    if (this.steps.some((s) => s.status === "failed")) return this.steps.at(-1)?.status === "failed" ? "failed" : "degraded";
    return this.steps.some((s) => s.status === "degraded") ? "degraded" : "succeeded";
  }

  async save(ctx: AuthContext, subjectId: string | null, status: "succeeded" | "degraded" | "failed" = this.status): Promise<void> {
    await withTenant(ctx.orgId, (q) =>
      q.query(
        `INSERT INTO pipeline_runs (organization_id, kind, subject_id, status, steps, started_by, started_at, finished_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,now())`,
        [ctx.orgId, this.kind, subjectId, status, JSON.stringify(this.steps), ctx.userId, new Date(this.started).toISOString()],
      )).catch((error) => logger.error("orchestrator.save_failed", { kind: this.kind, detail: error instanceof Error ? error.message : "unknown" }));
  }
}

export async function latestRun(ctx: AuthContext, subjectId: string, kind?: RunKind): Promise<{ status: string; steps: StepRecord[]; finishedAt: string | null } | null> {
  const [row] = await withTenant(ctx.orgId, (q) =>
    q.query<{ status: string; steps: StepRecord[]; finished_at: string | null }>(
      "SELECT status, steps, finished_at FROM pipeline_runs WHERE subject_id = $1 AND ($2::text IS NULL OR kind = $2) ORDER BY started_at DESC LIMIT 1",
      [subjectId, kind ?? null]));
  return row ? { status: row.status, steps: row.steps, finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null } : null;
}
