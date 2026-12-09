/**
 * Recordings → text with Groq Whisper (whisper-large-v3-turbo). There is no rules-only fallback for audio, so when
 * Groq is unavailable the person is told plainly. Whisper does not say who is speaking, so the text comes back with
 * timestamps for the person to add names before analysis; nothing is guessed.
 */
import type { AuthContext } from "../auth/context";
import { config } from "../config";
import { GroqProvider, ProviderError } from "../ai/groq";
import { AppError } from "../errors";
import { Run } from "../orchestrator/run";
import { modelFor, releaseAi, reserveAi, setAiCooldown } from "../ratelimit/service";

export const AUDIO_EXTENSIONS = ["mp3", "mp4", "m4a", "mpeg", "mpga", "wav", "webm", "ogg", "flac"] as const;

const stamp = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${String(m).padStart(2, "0")}:${ss}`;
};

/** Rough length from file size, used only to reserve allowance before the real duration is known. */
const estimateSeconds = (bytes: number, ext: string) => Math.max(30, Math.round(bytes / (ext === "wav" ? 176_000 : ext === "flac" ? 90_000 : 16_000)));

export interface AudioResult { text: string; durationSeconds: number | null; lines: number; note: string }

export async function transcribeAudio(ctx: AuthContext, name: string, bytes: Uint8Array, language?: string): Promise<AudioResult> {
  const c = config();
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (!(AUDIO_EXTENSIONS as readonly string[]).includes(ext)) throw new AppError("unsupported_media", `Audio must be one of: ${AUDIO_EXTENSIONS.join(", ")}.`);
  if (!bytes.length) throw new AppError("bad_request", "The file is empty.");
  if (bytes.length > c.MAX_AUDIO_BYTES) throw new AppError("payload_too_large", `Recordings can be up to ${Math.floor(c.MAX_AUDIO_BYTES / 1_000_000)} MB. Split longer calls, or export a lower-quality mp3.`);
  if (!c.GROQ_ENABLED || !c.GROQ_API_KEY) throw new AppError("conflict", "Transcribing recordings needs AI, which isn’t set up on this site. Paste or upload a text transcript instead.");

  const run = new Run("transcription");
  const subject = { sessionKey: ctx.sessionId, ipHash: ctx.ipHash, userKey: ctx.isDemo ? null : ctx.userId };
  try {
    const result = await run.step("transcribe", "Turn the recording into text", async () => {
      const reservation = await reserveAi(subject, estimateSeconds(bytes.length, ext), "speech");
      if (!reservation.ok) throw new AppError("rate_limited", `The recording can’t be transcribed right now: ${reservation.reason} You can paste a text transcript instead.`);
      let used: number | null = null;
      try {
        const out = await new GroqProvider(undefined, modelFor("speech")).transcribe(new Blob([bytes as BlobPart]), name, language);
        used = out.durationSeconds ? Math.ceil(out.durationSeconds) : null;
        return { value: out, engine: `AI · ${modelFor("speech")}`, note: used ? `${Math.round(used / 60)} min of audio` : null };
      } catch (error) {
        if (error instanceof ProviderError) {
          if (error.kind === "rate_limited") await setAiCooldown(error.retryAfterSeconds ?? 60, "speech");
          throw new AppError(error.kind === "rate_limited" ? "rate_limited" : "provider_error", `${error.message} You can paste a text transcript instead.`);
        }
        throw error;
      } finally {
        await releaseAi(reservation.id, used);
      }
    });
    const lines = result.segments.length
      ? result.segments.filter((s) => s.text).map((s) => `[${stamp(s.start)}] ${s.text}`)
      : result.text.split(/(?<=[.!?])\s+/).filter(Boolean);
    if (!lines.join("").trim()) throw new AppError("bad_request", "No speech was found in this recording.");
    await run.save(ctx, null);
    return {
      text: lines.join("\n"), durationSeconds: result.durationSeconds, lines: lines.length,
      note: "Recordings don’t say who is speaking. Add the speaker’s name at the start of each line (for example “Daniel Reed: …”) so customer statements can be verified.",
    };
  } catch (error) {
    await run.save(ctx, null, "failed");
    throw error;
  }
}
