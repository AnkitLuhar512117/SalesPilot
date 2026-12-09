/**
 * Screens untrusted text (pasted notes, documents, transcripts) for prompt injection before any model reads it.
 * Two layers: fixed rules (always) and Groq's Llama Prompt Guard classifier (when AI mode is on and allowance remains).
 * Screening only removes or flags text; it never changes CRM data.
 */
import { config } from "../config";
import { GroqProvider, ProviderError } from "../ai/groq";
import type { Engine, Segment } from "../domain/types";
import { modelFor, releaseAi, reserveAi, setAiCooldown, type QuotaSubject } from "../ratelimit/service";
import { detectInjection } from "./injection-detector";

export const GUARD_THRESHOLD = 0.8;
const CHUNK_CHARS = 1_400;
const MAX_CLASSIFIER_CALLS = 16;

export interface ScreenResult {
  flagged: boolean;
  /** Which layers ran. "rules" alone means the classifier was not used (rules-only mode, unavailable or over allowance). */
  layers: Array<"rules" | "classifier">;
  score: number | null;
  ruleIds: string[];
  note: string | null;
}

function chunks(text: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += CHUNK_CHARS) out.push(text.slice(i, i + CHUNK_CHARS));
  return out;
}

async function classify(subject: QuotaSubject, texts: string[]): Promise<{ scores: number[]; note: string | null }> {
  const c = config();
  if (!c.GROQ_ENABLED || !c.GROQ_API_KEY) return { scores: [], note: "The safety classifier is not configured; rule checks were used." };
  const provider = new GroqProvider(undefined, modelFor("guard"));
  const scores: number[] = [];
  for (const text of texts.slice(0, MAX_CLASSIFIER_CALLS)) {
    const reservation = await reserveAi(subject, Math.ceil(text.length / 3.6) + 8, "guard");
    if (!reservation.ok) return { scores, note: `The safety classifier was skipped: ${reservation.reason}` };
    try {
      scores.push(await provider.injectionScore(text));
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      if (error.kind === "rate_limited") await setAiCooldown(error.retryAfterSeconds ?? 30, "guard");
      return { scores, note: "The safety classifier was unavailable; rule checks were used." };
    } finally {
      await releaseAi(reservation.id, null);
    }
  }
  const note = texts.length > MAX_CLASSIFIER_CALLS ? `Only the first ${MAX_CLASSIFIER_CALLS} parts were checked by the classifier; all parts were checked by rules.` : null;
  return { scores, note };
}

/** Screens one piece of free text, such as company notes or a pasted document. */
export async function screenText(subject: QuotaSubject, text: string, mode: Engine): Promise<ScreenResult> {
  const ruleIds = [...new Set(detectInjection(text).map((f) => f.ruleId))];
  if (mode === "demo" || !text.trim()) return { flagged: ruleIds.length > 0, layers: ["rules"], score: null, ruleIds, note: null };
  const { scores, note } = await classify(subject, chunks(text));
  const score = scores.length ? Math.max(...scores) : null;
  return {
    flagged: ruleIds.length > 0 || (score !== null && score >= GUARD_THRESHOLD),
    layers: scores.length ? ["rules", "classifier"] : ["rules"], score, ruleIds, note,
  };
}

/**
 * Screens transcript segments with the classifier and returns the sequence numbers it flags.
 * Segments are grouped into parts; a part that scores high is re-checked segment by segment so only the culprit is excluded.
 */
export async function screenSegments(subject: QuotaSubject, segments: Segment[], mode: Engine): Promise<{ flaggedSeqs: number[]; layers: ScreenResult["layers"]; note: string | null }> {
  if (mode === "demo" || !segments.length) return { flaggedSeqs: [], layers: ["rules"], note: null };
  const groups: Segment[][] = [];
  let current: Segment[] = [];
  let size = 0;
  for (const s of segments) {
    if (size + s.text.length > CHUNK_CHARS && current.length) { groups.push(current); current = []; size = 0; }
    current.push(s);
    size += s.text.length;
  }
  if (current.length) groups.push(current);
  const first = await classify(subject, groups.map((g) => g.map((s) => s.text).join("\n")));
  if (!first.scores.length) return { flaggedSeqs: [], layers: ["rules"], note: first.note };
  const suspects = groups.filter((_, i) => (first.scores[i] ?? 0) >= GUARD_THRESHOLD).flat();
  if (!suspects.length) return { flaggedSeqs: [], layers: ["rules", "classifier"], note: first.note };
  const second = await classify(subject, suspects.map((s) => s.text));
  // When the second pass could not run, flag the whole suspect part rather than nothing.
  const flaggedSeqs = suspects.filter((s, i) => second.scores[i] === undefined || second.scores[i]! >= GUARD_THRESHOLD).map((s) => s.seq);
  return { flaggedSeqs, layers: ["rules", "classifier"], note: first.note ?? second.note };
}
