/** Deterministic parsers. Money and dates written to the CRM are parsed from quotes here, never taken from a model. */

export interface Money {
  amount: number;
  currency: string;
}

const CURRENCY: Record<string, string> = {
  $: "USD", "us$": "USD", usd: "USD", dollars: "USD", dollar: "USD",
  "₹": "INR", inr: "INR", rs: "INR", "rs.": "INR", rupees: "INR", rupee: "INR",
  "€": "EUR", eur: "EUR", euros: "EUR", euro: "EUR",
  "£": "GBP", gbp: "GBP", pounds: "GBP", pound: "GBP",
  aed: "AED", dirhams: "AED", dirham: "AED",
  "s$": "SGD", sgd: "SGD", "a$": "AUD", aud: "AUD", "c$": "CAD", cad: "CAD",
  "¥": "JPY", jpy: "JPY", yen: "JPY", chf: "CHF", cny: "CNY", rmb: "CNY", yuan: "CNY", zar: "ZAR", rand: "ZAR",
};

const SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, bn: 1e9, billion: 1e9, lakh: 1e5, lakhs: 1e5, crore: 1e7, crores: 1e7,
};

// "US$", "S$", "A$" and "C$" before "$", so a Singapore dollar is not read as a US dollar.
const MONEY_PREFIX = /(US\$|\bS\$|\bA\$|\bC\$|\$|₹|€|£|¥|\b(?:USD|INR|EUR|GBP|AED|SGD|AUD|CAD|JPY|CHF|CNY|RMB|ZAR)\b|\bRs\.?)\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(k|thousand|million|mn|m|bn|billion|lakhs?|crores?)\b)?/gi;
const MONEY_SUFFIX = /\b(\d[\d,]*(?:\.\d+)?)(?:\s?(k|thousand|million|mn|m|bn|billion|lakhs?|crores?))?\s?(dollars?|USD|rupees?|INR|euros?|EUR|pounds?|GBP|dirhams?|AED|SGD|AUD|CAD|yen|JPY|CHF|yuan|RMB|CNY|rand|ZAR)\b/gi;

function toMoney(currencyRaw: string, numberRaw: string, scaleRaw?: string): Money | null {
  const currency = CURRENCY[currencyRaw.toLowerCase()];
  const base = Number(numberRaw.replace(/,/g, ""));
  const amount = Math.round(base * (scaleRaw ? (SCALE[scaleRaw.toLowerCase()] ?? 1) : 1) * 100) / 100;
  return currency && Number.isFinite(amount) && amount > 0 && amount < 1e12 ? { amount, currency } : null;
}

export function parseMoney(text: string): Money[] {
  const found: Array<Money & { at: number }> = [];
  for (const m of text.matchAll(MONEY_PREFIX)) {
    const money = toMoney(m[1]!, m[2]!, m[3]);
    if (money) found.push({ ...money, at: m.index });
  }
  for (const m of text.matchAll(MONEY_SUFFIX)) {
    const money = toMoney(m[3]!, m[1]!, m[2]);
    if (money && !found.some((f) => Math.abs(f.at - m.index) <= 5)) found.push({ ...money, at: m.index });
  }
  return found.sort((a, b) => a.at - b.at).map(({ amount, currency }) => ({ amount, currency }));
}

export const formatMoney = (m: Money) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: m.currency, maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(m.amount);

const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];
const MONTH_PATTERN = "(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)";

export interface ParsedDate {
  iso: string;
  dayStated: boolean;
  yearStated: boolean;
  text: string;
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

export function isValidIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  return mo >= 0 && mo < 12 && d >= 1 && d <= lastDay(y, mo) && y >= 2000 && y <= 2100;
}

/** Finds the first date. Dates without a year resolve to the next occurrence after the meeting date. */
export function parseDate(text: string, reference: Date): ParsedDate | null {
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch && isValidIsoDate(isoMatch[1]!)) return { iso: isoMatch[1]!, dayStated: true, yearStated: true, text: isoMatch[0] };

  const patterns = [
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_PATTERN}\\b(?:,?\\s+(\\d{4}))?`, "gi"),
    new RegExp(`\\b${MONTH_PATTERN}\\b\\.?(?:\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b)?(?:,?\\s+(\\d{4}))?`, "gi"),
  ];
  // Every match, not just the first: in "procurement may push it to February" the verb "may" is skipped and February is still found.
  for (let i = 0; i < patterns.length; i++) for (const m of text.matchAll(patterns[i]!)) {
    const monthText = i === 0 ? m[2]! : m[1]!;
    const dayText = i === 0 ? m[1] : m[2];
    const yearText = m[3];
    // "may" and "march" are also verbs: require a capital letter or a date preposition.
    if (/^(may|march)$/i.test(monthText) && !dayText && !yearText) {
      const before = text.slice(0, m.index).toLowerCase();
      if (!/^M/.test(monthText) || !/\b(by|in|before|until|during|of|end|early|late|mid|from|to|next|this)[\s-]*$/.test(before)) continue;
    }
    const month = MONTHS.findIndex((name) => name.startsWith(monthText.toLowerCase().slice(0, 3)));
    let year = yearText ? Number(yearText) : reference.getUTCFullYear();
    const day = dayText ? Number(dayText) : 0;
    if (!yearText) {
      const candidate = Date.UTC(year, month, day || lastDay(year, month));
      if (candidate < Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth(), reference.getUTCDate())) year += 1;
    }
    const finalDay = day || lastDay(year, month);
    const value = iso(year, month, finalDay);
    if (!isValidIsoDate(value)) continue;
    return { iso: value, dayStated: Boolean(dayText), yearStated: Boolean(yearText), text: m[0] };
  }

  const quarter = /\bQ([1-4])\b(?:\s+(\d{4}))?/i.exec(text);
  if (quarter) {
    const month = Number(quarter[1]) * 3 - 1;
    let year = quarter[2] ? Number(quarter[2]) : reference.getUTCFullYear();
    if (!quarter[2] && Date.UTC(year, month, lastDay(year, month)) < reference.getTime()) year += 1;
    return { iso: iso(year, month, lastDay(year, month)), dayStated: false, yearStated: Boolean(quarter[2]), text: quarter[0] };
  }
  return null;
}

export const formatDate = (value: string) =>
  isValidIsoDate(value)
    ? new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : value;

/** All numeric quantities in a text, normalised (so "50k" and "50,000" compare equal). */
export function numbersIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)(?:\s?(k|thousand|million|mn|m|lakhs?|crores?)\b)?/gi)) {
    const base = Number(m[1]!.replace(/,/g, ""));
    if (!Number.isFinite(base)) continue;
    out.add(String(base * (m[2] ? (SCALE[m[2].toLowerCase()] ?? 1) : 1)));
  }
  return out;
}

/** Numbers present in `claim` that no source text supports. */
export function unsupportedNumbers(claim: string, sources: string[]): string[] {
  const allowed = new Set<string>();
  for (const source of sources) for (const n of numbersIn(source)) allowed.add(n);
  return [...numbersIn(claim)].filter((n) => !allowed.has(n));
}
