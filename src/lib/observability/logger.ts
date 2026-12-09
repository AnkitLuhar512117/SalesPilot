/** Structured logs to stdout (captured free by the host). Never pass transcript content or credentials. */
import { redactForLog } from "../guardrails/redaction";

type Fields = Record<string, string | number | boolean | null | undefined>;

function write(level: "info" | "warn" | "error", event: string, fields: Fields = {}) {
  if (process.env.NODE_ENV === "test") return;
  const safe = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === "string" ? redactForLog(v) : v]));
  console[level](JSON.stringify({ level, event, at: new Date().toISOString(), ...safe }));
}

export const logger = {
  info: (event: string, fields?: Fields) => write("info", event, fields),
  warn: (event: string, fields?: Fields) => write("warn", event, fields),
  error: (event: string, fields?: Fields) => write("error", event, fields),
};
