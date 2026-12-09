/**
 * How email addresses and phone numbers are recognised in free text. One definition, used both to mask them before a
 * model reads the text and to read them back out of a transcript, so the two can never disagree about what counts.
 */

export const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

// A run of digits with the separators phones are written with. What it may not follow keeps amounts ($85,000),
// decimals and parts of longer tokens out; each candidate is then checked by isPhone.
const PHONE_CANDIDATE = /(?<![\w$₹€£¥.,/:@+-])(?:\+|00)?\(?\d[\d \t().-]{5,22}\d(?![\w%@])/g;
const PHONE_WORDS = /\b(phone|mobile|cell|cellphone|number|call|whatsapp|dial|dial-in|reach|tel|telephone|landline|line|ring|text|sms|extension|ext)\b/i;
const NOT_A_PHONE = /\b(order|invoice|po|account|acct|ref|reference|ticket|case|id|gst|gstin|pan|tax|vat|serial|tracking|iban|ifsc|policy)\s*(number|no\.?|#)?\s*(is|:)?\s*$/i;

export function isPhone(value: string, before: string): boolean {
  const n = value.replace(/\D/g, "").length;
  if (NOT_A_PHONE.test(before.slice(-40))) return false;
  if (/^(\+|00)/.test(value)) return n >= 8 && n <= 15;
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$|^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(value)) return false; // a date
  if (/^\(\d{2,5}\)[ \t]?\d{3,4}[ \t.-]?\d{3,4}$/.test(value)) return true; // (415) 555-0132
  if (/^\d{3}[-.]\d{3}[-.]\d{4}$/.test(value)) return true; // 415-555-0132
  // A bare 10- or 11-digit number counts only where the sentence talks about phoning.
  return n >= 10 && n <= 11 && PHONE_WORDS.test(before.slice(-60));
}

/** Phone numbers in a text, with where each starts. */
export function findPhones(text: string): Array<{ index: number; value: string }> {
  const out: Array<{ index: number; value: string }> = [];
  for (const m of text.matchAll(PHONE_CANDIDATE)) {
    if (isPhone(m[0], text.slice(0, m.index))) out.push({ index: m.index!, value: m[0] });
  }
  return out;
}

/** Replaces each phone number in a text. */
export function replacePhones(text: string, replace: (value: string) => string): string {
  return text.replace(PHONE_CANDIDATE, (match: string, offset: number, whole: string) => (isPhone(match, whole.slice(0, offset)) ? replace(match) : match));
}

/** Digits only, with a leading + kept, so "+91 98765 43210" and "+919876543210" are the same number. */
export const phoneKey = (value: string) => `${value.trim().startsWith("+") ? "+" : ""}${value.replace(/\D/g, "")}`;
