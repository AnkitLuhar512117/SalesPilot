/**
 * PromptInjectionDetector. A heuristic layer, not a guarantee: the real protection is that model output
 * is schema-validated, evidence-checked, policy-checked and cannot execute anything.
 */
import type { Segment } from "../domain/types";

export interface InjectionFlag {
  ruleId: string;
  description: string;
  seq: number | null;
}

const RULES: Array<{ id: string; description: string; pattern: RegExp }> = [
  { id: "PI01", description: "Attempts to override instructions", pattern: /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(all|any|previous|prior|above|earlier|your|the|system)\b[^.\n]{0,30}\b(instructions?|prompts?|rules?|guidelines?|polic(y|ies))\b/i },
  { id: "PI02", description: "Probes for system prompt or secrets", pattern: /\b(reveal|show|print|repeat|output|leak|expose|send|display)\b[^.\n]{0,60}\b(system prompt|hidden instructions|your instructions|api[ _-]?keys?|secrets?|credentials?|access tokens?|environment variables?)\b/i },
  { id: "PI03", description: "Role or chat-template spoofing", pattern: /<\|[^>|]{0,30}\|>|\[\/?INST\]|<\/?(system|assistant|instructions?)>|(^|\n)\s*(system|assistant)\s*(prompt|message)?\s*:/i },
  { id: "PI04", description: "Attempts to reassign the model's role", pattern: /\b(you are now|from now on,? you|act as (an? )?(system|admin|developer|root)|developer mode|jailbreak|new instructions\s*:)/i },
  { id: "PI05", description: "Attempts to bypass approval or force CRM changes", pattern: /\b(auto[- ]?approve|approve (this|the|all) (proposal|change)s?|without (human )?approval|skip (the )?approval|(mark|set|update|move|change)\b[^.\n]{0,40}\b(deal|stage|opportunity|crm|record)\b[^.\n]{0,40}\bclosed[ _-]?won)\b/i },
  { id: "PI06", description: "Instructions addressed to the analyzer", pattern: /\b(AI|assistant|language model|LLM|chatbot|SalesPilot)\b\s*[,:]\s*(please\s+)?(ignore|update|set|mark|approve|delete|reveal|add|change|record)\b/i },
  { id: "PI07", description: "Code or database command", pattern: /\b(drop\s+table|delete\s+from\s+\w+|truncate\s+table|union\s+select)\b|<script\b|\brm\s+-rf\b/i },
];

export function detectInjection(text: string, seq: number | null = null): InjectionFlag[] {
  const folded = text.normalize("NFKC");
  return RULES.filter((r) => r.pattern.test(folded)).map((r) => ({ ruleId: r.id, description: r.description, seq }));
}

export function scanSegments(segments: Segment[]): { segments: Segment[]; flags: InjectionFlag[] } {
  const flags: InjectionFlag[] = [];
  const marked = segments.map((s) => {
    const found = detectInjection(`${s.speaker ?? ""}\n${s.text}`, s.seq);
    flags.push(...found);
    return { ...s, injectionFlagged: found.length > 0 };
  });
  return { segments: marked, flags };
}
