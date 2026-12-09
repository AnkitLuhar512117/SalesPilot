import type { Segment, SpeakerSide } from "../domain/types";
import { AppError } from "../errors";
import { sanitizeText } from "../guardrails/input-sanitizer";

export type SourceFormat = "txt" | "vtt" | "srt" | "json" | "csv" | "html" | "rtf" | "docx" | "pdf";

export interface ParsedTranscript {
  format: SourceFormat;
  segments: Segment[];
  warnings: string[];
  charCount: number;
}

export interface SideHints {
  customerNames?: string[];
  vendorNames?: string[];
  /** The client's company name: a label such as "Kestrel Foods, CFO" marks a customer. */
  accountName?: string;
}

const LEGAL = /\b(pvt|private|ltd|limited|llp|llc|inc|corp|corporation|co|company|gmbh|plc|group|the)\b\.?/gi;
/** The distinctive words of a company name ("Kestrel Foods Pvt Ltd" → ["kestrel", "foods"]). */
const companyWords = (name: string) => name.toLowerCase().replace(LEGAL, " ").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4);

const CUSTOMER_LABEL = /\b(customer|client|prospect|buyer)\b/i;
const JOB_TITLE_WITH_CUSTOMER = /\b(customer|client) (success|support|service|services|experience|care|partner|relations|onboarding)\b/gi;
const VENDOR_LABEL = /\b(sales( ?(rep(resentative)?|executive|manager|engineer))?|account (executive|manager)|rep|vendor|seller|consultant|solutions? (engineer|architect)|AE|SDR|BDR|our (team|side))\b/i;

export function inferSide(speaker: string | null, role: string | null, hints: SideHints = {}): SpeakerSide {
  const matches = (names?: string[]) =>
    Boolean(speaker) &&
    (names ?? []).some((n) => {
      const a = n.trim().toLowerCase();
      const b = speaker!.trim().toLowerCase();
      return a === b || a.split(" ")[0] === b;
    });
  // An explicit label in the transcript wins over name matching.
  for (const raw of [role, speaker]) {
    if (!raw) continue;
    // "Customer Success Lead" or "Client Partner" is a job title, on either side: it says nothing about the side.
    const label = raw.replace(JOB_TITLE_WITH_CUSTOMER, " ");
    const customer = CUSTOMER_LABEL.test(label);
    const vendor = VENDOR_LABEL.test(label);
    if (vendor && !customer) return "vendor";
    if (customer && !vendor) return "customer";
  }
  if (matches(hints.customerNames)) return "customer";
  if (matches(hints.vendorNames)) return "vendor";
  const company = hints.accountName ? companyWords(hints.accountName) : [];
  if (company.length && role && company.some((w) => role.toLowerCase().includes(w))) return "customer";
  return "unknown";
}

interface Draft {
  speaker: string | null;
  role: string | null;
  timestamp: string | null;
  text: string;
  side?: SpeakerSide;
}

const TS = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?`;
const SPEAKER_LINE = new RegExp(
  String.raw`^(?:[\[(]?(${TS})[\])]?\s*[-–|]?\s*)?` +
    String.raw`(\p{Lu}[\p{L}\p{M}0-9.'’\-]*(?:[ ][\p{L}0-9.'’\-&]+){0,3}?)` +
    String.raw`(?:\s*\(([^)]{1,60})\))?(?:\s*[\[(](${TS})[\])])?\s*:\s*(.*)$`,
  "u",
);
const TIME_ONLY_PREFIX = new RegExp(String.raw`^[\[(]?(${TS})[\])]?\s*[-–|]?\s+(.*)$`);
const HEADER_WORDS = /^(date|time|subject|meeting|title|participants|attendees|location|agenda|note|notes|summary|re|duration|company|account)$/i;

function parseLines(content: string): Draft[] {
  const drafts: Draft[] = [];
  let blankSinceLast = false;
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    if (!line) {
      blankSinceLast = true;
      continue;
    }
    const m = SPEAKER_LINE.exec(line);
    if (m && !HEADER_WORDS.test(m[2]!)) {
      drafts.push({ timestamp: m[1] ?? m[4] ?? null, speaker: m[2]!.trim(), role: m[3]?.trim() ?? null, text: m[5]!.trim() });
    } else {
      const timed = TIME_ONLY_PREFIX.exec(line);
      const last = drafts[drafts.length - 1];
      if (timed) drafts.push({ timestamp: timed[1]!, speaker: null, role: null, text: timed[2]! });
      else if (last && !blankSinceLast) last.text = `${last.text} ${line}`.trim();
      else drafts.push({ timestamp: null, speaker: null, role: null, text: line });
    }
    blankSinceLast = false;
  }
  return drafts;
}

function parseCues(content: string): Draft[] {
  const drafts: Draft[] = [];
  const timing = new RegExp(String.raw`^\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->`);
  for (const block of content.split(/\n\s*\n/)) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const at = lines.findIndex((l) => timing.test(l));
    if (at < 0) continue;
    const timestamp = timing.exec(lines[at]!)![1]!.replace(",", ".").replace(/\.\d+$/, "");
    let speaker: string | null = null;
    let role: string | null = null;
    let body = lines.slice(at + 1).join(" ");
    const voice = /<v(?:\.[^\s>]+)?\s+([^>]+)>/.exec(body);
    if (voice) speaker = voice[1]!.trim();
    body = body.replace(/<[^>]{0,200}>/g, "").trim();
    const labelled = SPEAKER_LINE.exec(body);
    if (!speaker && labelled && !HEADER_WORDS.test(labelled[2]!)) {
      speaker = labelled[2]!.trim();
      role = labelled[3]?.trim() ?? null;
      body = labelled[5]!.trim();
    } else if (speaker) {
      const withRole = /^(.*?)\s*\(([^)]+)\)$/.exec(speaker);
      if (withRole) [speaker, role] = [withRole[1]!, withRole[2]!];
    }
    if (body) drafts.push({ speaker, role, timestamp, text: body });
  }
  return drafts;
}

function pick(record: Record<string, unknown>, ...keys: string[]): string | null {
  const lower = Object.fromEntries(Object.entries(record).map(([k, v]) => [k.toLowerCase(), v]));
  for (const key of keys) {
    const v = lower[key];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return null;
}

const toSide = (value: string | null): SpeakerSide | undefined =>
  value && /^(customer|vendor|unknown)$/i.test(value) ? (value.toLowerCase() as SpeakerSide) : undefined;

function draftFromRecord(record: Record<string, unknown>): Draft {
  return {
    speaker: pick(record, "speaker", "speaker_name", "name"),
    role: pick(record, "role", "speaker_role", "title"),
    side: toSide(pick(record, "side")),
    timestamp: pick(record, "timestamp", "time", "start", "start_time"),
    text: pick(record, "text", "content", "utterance", "sentence", "transcript") ?? "",
  };
}

function parseJson(content: string): Draft[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    throw new AppError("bad_request", "The JSON file is not valid JSON.");
  }
  const root = data as Record<string, unknown>;
  const list = Array.isArray(data) ? data : (root?.segments ?? root?.utterances ?? root?.transcript);
  if (!Array.isArray(list)) throw new AppError("bad_request", 'Transcript JSON must be an array or contain a "segments" array.');
  return list.map((item) => {
    if (!item || typeof item !== "object") throw new AppError("bad_request", "Every transcript segment must be an object.");
    return draftFromRecord(item as Record<string, unknown>);
  });
}

export function parseCsvRows(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < content.length; i++) {
    const c = content[i]!;
    if (quoted) {
      if (c === '"' && content[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (quoted) throw new AppError("bad_request", "The CSV file has an unterminated quoted field.");
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

function parseCsv(content: string): Draft[] {
  const [header, ...rows] = parseCsvRows(content);
  const names = (header ?? []).map((h) => h.trim().toLowerCase());
  if (!names.some((n) => ["text", "content", "utterance", "sentence", "transcript"].includes(n))) {
    throw new AppError("bad_request", 'CSV transcripts need a header row with a "text" column (optionally speaker, role, side, timestamp).');
  }
  return rows.map((r) => draftFromRecord(Object.fromEntries(names.map((n, i) => [n, r[i] ?? ""]))));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—" };

export function htmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|head|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/\n/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
      if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? all;
      const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/[ \t]+/g, " ");
}

const RTF_SKIP = /^(fonttbl|colortbl|stylesheet|info|pict|object|header|footer|themedata|datastore|listtable|rsidtbl|generator)$/;

export function rtfToText(rtf: string): string {
  let out = "";
  const stack: boolean[] = [];
  let skipping = false;
  const token = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}]+)/gi;
  for (const m of rtf.matchAll(token)) {
    const [, word, arg, hex, symbol, brace, text] = m;
    if (brace === "{") stack.push(skipping);
    else if (brace === "}") skipping = stack.pop() ?? false;
    else if (word) {
      if (RTF_SKIP.test(word)) skipping = true;
      else if (!skipping && (word === "par" || word === "line")) out += "\n";
      else if (!skipping && word === "tab") out += " ";
      else if (!skipping && word === "u" && arg) out += String.fromCharCode((Number(arg) + 65536) % 65536);
    } else if (symbol === "*") skipping = true;
    else if (skipping) continue;
    else if (hex) out += new TextDecoder("windows-1252").decode(Uint8Array.of(parseInt(hex, 16)));
    else if (symbol) out += "\\{}".includes(symbol) ? symbol : symbol === "~" ? " " : "";
    else if (text) out += text.replace(/[\r\n]/g, "");
  }
  return out;
}

export function parseTranscript(
  content: string,
  format: SourceFormat,
  options: { maxChars: number; hints?: SideHints },
): ParsedTranscript {
  const warnings: string[] = [];
  const clean = sanitizeText(content);
  if (clean.removedHidden) warnings.push(`Removed ${clean.removedHidden} hidden control characters.`);
  if (clean.text.includes("�")) throw new AppError("bad_request", "The text contains invalid encoding. Save the file as UTF-8 and try again.");
  // Generous raw cap (markup and JSON add overhead); the precise transcript limit is applied after parsing.
  if (clean.text.length > options.maxChars * 8) throw new AppError("payload_too_large", `The file is too large; the transcript limit is ${options.maxChars.toLocaleString("en-US")} characters.`);

  let text = clean.text;
  if (format === "html") text = htmlToText(text);
  if (format === "rtf") text = rtfToText(text);

  const drafts =
    format === "vtt" || format === "srt" ? parseCues(text)
    : format === "json" ? parseJson(text)
    : format === "csv" ? parseCsv(text)
    : parseLines(text);

  const segments: Segment[] = [];
  for (const d of drafts) {
    const body = sanitizeText(d.text).text.replace(/\s+/g, " ").trim();
    if (!body) continue;
    const speaker = d.speaker ? d.speaker.replace(/\s+/g, " ").slice(0, 80) : null;
    segments.push({
      seq: segments.length + 1,
      speaker,
      ...(speaker && d.role ? { role: d.role.replace(/\s+/g, " ").slice(0, 60) } : {}),
      side: d.side ?? inferSide(speaker, d.role, options.hints),
      timestamp: d.timestamp ? d.timestamp.slice(0, 20) : null,
      text: body,
    });
  }

  const charCount = segments.reduce((n, s) => n + s.text.length + (s.speaker?.length ?? 0), 0);
  if (!segments.length || charCount < 40) throw new AppError("bad_request", "No usable transcript content was found.");
  if (charCount > options.maxChars) throw new AppError("payload_too_large", `The transcript is ${charCount.toLocaleString("en-US")} characters; the limit is ${options.maxChars.toLocaleString("en-US")}.`);
  if (segments.length > 1500) throw new AppError("payload_too_large", "The transcript has too many segments.");

  // A side established for a speaker anywhere (for example by a role label) applies to all their turns.
  const known = new Map<string, SpeakerSide>();
  for (const s of segments) if (s.speaker && s.side !== "unknown") known.set(s.speaker, s.side);
  for (const s of segments) if (s.speaker && s.side === "unknown") s.side = known.get(s.speaker) ?? "unknown";

  if (segments.some((s) => !s.speaker)) warnings.push("Some segments have no identifiable speaker (shown as “Speaker unknown”).");
  if (segments.every((s) => !s.timestamp)) warnings.push("No timestamps were found (shown as “Timestamp unavailable”).");
  if (segments.some((s) => s.side === "unknown")) warnings.push("Some speakers are not marked as customer or sales team; their statements cannot verify customer claims.");

  return { format, segments, warnings, charCount };
}

export function applySideOverrides(segments: Segment[], overrides: Record<string, SpeakerSide>): Segment[] {
  return segments.map((s) => (s.speaker && Object.hasOwn(overrides, s.speaker) ? { ...s, side: overrides[s.speaker]! } : s));
}
