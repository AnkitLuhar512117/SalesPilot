/** SensitiveDataRedactionService: minimises what reaches the model provider and the logs. */
import { EMAIL_PATTERN, replacePhones } from "./contact-patterns";

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

type Rule = { kind: string; pattern: RegExp; accept?: (m: string) => boolean } | { kind: string; replace: (text: string, swap: (m: string) => string) => string };

// Order matters: a value is masked by the first rule that takes it. A number written with a leading "+" is a phone,
// never a card, however its digits add up.
const RULES: Rule[] = [
  { kind: "SECRET", pattern: /\b(gsk_[A-Za-z0-9]{16,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b|\bBearer\s+[A-Za-z0-9._-]{20,}/g },
  { kind: "SECRET", pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/\S+/g },
  { kind: "EMAIL", pattern: EMAIL_PATTERN },
  { kind: "CARD", pattern: /(?<![+\d])\b(?:\d[ -]?){12,18}\d\b/g, accept: (m) => luhn(m.replace(/\D/g, "")) },
  { kind: "ID", pattern: /\b\d{3}-\d{2}-\d{4}\b|\b\d{4}\s\d{4}\s\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b/g },
  { kind: "PHONE", replace: replacePhones },
];

const KINDS = "SECRET|EMAIL|CARD|ID|PHONE";
/** A placeholder as a model may write it back: "[EMAIL_1]", "EMAIL_1", "[email 1]", "[EMAIL-1]". */
const LOOSE_TOKEN = new RegExp(String.raw`\[\s*(${KINDS})[ _-]?(\d{1,3})\s*\]|\b(${KINDS})_(\d{1,3})\b`, "gi");
/** A placeholder left in text after restoring: one the model made up, standing for no value in the source. */
export const LEFTOVER_PLACEHOLDER = new RegExp(String.raw`\[\s*(?:${KINDS})[ _-]?\d{1,3}\s*\]|\b(?:${KINDS})_\d{1,3}\b`, "i");

/** Told to the model wherever masked text is sent, so it refers to a value by its placeholder instead of vaguely. */
export const PLACEHOLDER_RULES = `CONTACT DETAILS
- Email addresses, phone numbers and other identifiers in the data are replaced by placeholders such as [EMAIL_1] or [PHONE_2]. Each placeholder stands for one real value, which the application puts back after you answer.
- When you write about a contact detail (a changed email, people to invite, a number to call), write its placeholder exactly as it appears, for example "The customer asked to use [EMAIL_2] from now on". Never write "the address provided", "redacted" or "masked".
- Never invent a placeholder or a contact detail.`;

export interface Redactor {
  redact: (input: string) => string;
  restore: (value: string) => string;
  count: () => number;
}

/** Reversible placeholders, so model quotes can be mapped back to the original source before verification. */
export function createRedactor(): Redactor {
  const byValue = new Map<string, string>();
  const byToken = new Map<string, string>();
  const redact = (input: string): string => {
    let text = input;
    for (const rule of RULES) {
      const swap = (match: string) => {
        let token = byValue.get(match);
        if (!token) {
          token = `[${rule.kind}_${byValue.size + 1}]`;
          byValue.set(match, token);
          byToken.set(token, match);
        }
        return token;
      };
      text = "replace" in rule
        ? rule.replace(text, swap)
        : text.replace(rule.pattern, (match) => (rule.accept && !rule.accept(match) ? match : swap(match)));
    }
    return text;
  };
  // Models sometimes drop the brackets or change the case; any spelling of a known placeholder gets its value back.
  const restore = (value: string) => value.replace(LOOSE_TOKEN, (t, k1?: string, n1?: string, k2?: string, n2?: string) =>
    byToken.get(`[${(k1 ?? k2)!.toUpperCase()}_${n1 ?? n2}]`) ?? t);
  return { redact, restore, count: () => byValue.size };
}

const CRM_MASKED: Record<string, string> = { SECRET: "a key or password", CARD: "a card number", ID: "an ID number" };

/**
 * For values proposed for the CRM: a card number, key, password-bearing address or ID number is cut down to its last
 * 4 characters ("•••• 1111"), so a person can still tell which one it was without the CRM holding it. Email addresses
 * and phone numbers are left alone (they are handled as contact details), and so are amounts, dates and order numbers.
 */
export function maskForCrm(input: string): { text: string; masked: string[] } {
  const found = new Set<string>();
  let text = input;
  for (const rule of RULES) {
    if ("replace" in rule || !(rule.kind in CRM_MASKED)) continue;
    text = text.replace(rule.pattern, (match) => {
      if (rule.accept && !rule.accept(match)) return match;
      found.add(CRM_MASKED[rule.kind]!);
      return `•••• ${match.replace(/[\s-]/g, "").slice(-4)}`;
    });
  }
  return { text, masked: [...found] };
}

/** Irreversible redaction for logs and error reports. */
export function redactForLog(input: string): string {
  return createRedactor().redact(input.slice(0, 2000)).slice(0, 300);
}

export function containsSecret(text: string): boolean {
  return /\b(gsk_[A-Za-z0-9]{16,}|sk-[A-Za-z0-9_-]{16,})\b|\b(?:postgres(?:ql)?):\/\/\S+:\S+@/.test(text);
}
