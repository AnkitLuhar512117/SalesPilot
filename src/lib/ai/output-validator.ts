/** StructuredOutputValidator: model text becomes data only after strict parsing. Nothing is silently repaired. */
import { z } from "zod";
import { containsSecret } from "../guardrails/redaction";

export type Validation<T> = { ok: true; data: T } | { ok: false; violation: string };

export function validateOutput<T>(content: string, schema: z.ZodType<T>): Validation<T> {
  if (containsSecret(content)) return { ok: false, violation: "output_contains_secret" };
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    return { ok: false, violation: "invalid_json" };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, violation: `schema_mismatch:${issue?.path.join(".") || "root"}:${issue?.code}` };
  }
  return { ok: true, data: parsed.data };
}

const UNSUPPORTED = new Set(["$schema", "maxLength", "minLength", "maxItems", "minItems", "pattern", "format"]);

/** JSON Schema for Groq strict mode. Length limits are enforced by Zod after the response arrives. */
export function toStrictJsonSchema(schema: z.ZodType): unknown {
  const strip = (node: unknown, isPropertyMap = false): unknown => {
    if (Array.isArray(node)) return node.map((n) => strip(n));
    if (!node || typeof node !== "object") return node;
    return Object.fromEntries(
      Object.entries(node)
        .filter(([k]) => isPropertyMap || !UNSUPPORTED.has(k))
        .map(([k, v]) => [k, strip(v, !isPropertyMap && k === "properties")]),
    );
  };
  return strip(z.toJSONSchema(schema));
}
