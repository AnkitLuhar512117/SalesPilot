/**
 * Contact details said in a meeting: every email address and phone number in the transcript, whose it is, and what was
 * asked about it (use it from now on, invite this person, or only shared). Read by code from the stored text, exactly as
 * written and never by a model, so every value here is one somebody said. Lines flagged as suspected prompt injection
 * are skipped. Nothing here writes to the CRM: the follow-up and the draft of the next meeting use the details, and the
 * person sees them on the meeting page.
 */
import type { Segment, SpeakerSide } from "../domain/types";
import { EMAIL_PATTERN, findPhones, phoneKey } from "../guardrails/contact-patterns";

export type ContactIntent = "change" | "invite" | "share";

export interface ContactDetail {
  kind: "email" | "phone";
  /** Exactly as written in the transcript. */
  value: string;
  /** Whose it is, when the line makes that clear; null for a shared mailbox or when it is unclear. */
  person: string | null;
  role: string | null;
  intent: ContactIntent;
  /** The value this one replaces: "use b@… instead of a@…", or an earlier one of the same person. */
  replaces: string | null;
  /** A later line replaced this value. */
  outdated: boolean;
  seq: number;
  speaker: string | null;
  speakerSide: SpeakerSide;
  /** The sentence it was said in. */
  quote: string;
}

export interface KnownPerson { name: string; side?: SpeakerSide; role?: string | null }

const ROLE = String.raw`(CEO|CTO|CFO|CIO|COO|CMO|CISO|CHRO|VP(?: of [A-Z][A-Za-z]+)?|Vice President(?: of [A-Z][A-Za-z]+)?|Managing Director|Director(?: of [A-Z][A-Za-z]+)?|Head of [A-Z][A-Za-z]+|President|[Ff]ounder|[Mm]anager|[Ll]ead)`;
const SHARED_MAILBOX = /^(info|sales|procurement|purchasing|support|help|helpdesk|admin|hello|contact|team|billing|accounts|accounting|finance|hr|legal|it|office|noreply|no-reply|security|ops|operations|enquiries|inquiries|invoices|ap|ar)$/i;
const NOT_NAMES = /^(Google|Microsoft|Zoom|Teams|Meet|Slack|WhatsApp|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|Please|Thanks|Thank|Hi|Hello|Dear|And|But|Also|Our|The|This|That|Invite|Add|Include|Loop|Send|Email|Mail|Call|Ask|Cc|Copy|Use|Change|Update|Reach|Contact|Meet|Ping|Text|With|From|For|To)$/;

const CHANGE = /\b(chang\w*|updat\w*|replac\w*|switch\w*|correct\w*|instead|no longer|stops? working|(?:is not|isn't|not) working|from now on|going forward|moved to|has changed|have changed)\b|\bnew (?:e-?mail|address|number|mobile|phone|id|contact)\b|\bold (?:one|e-?mail|address|number)\b/i;
const INVITE = /\b(invite|invites|invited|inviting|invitation|add|adding|include|including|cc|loop (?:in|them in|him in|her in)|bring in|join|joining|attend|attending)\b/i;
const FIRST_PERSON = /\b(my|me|mine|I'm|I am)\b/gi;
const NOT_ME = /^\s*(colleague|boss|manager|assistant|team|teammate|deputy|partner|cfo|ceo|cto|cio|coo|head|director|vp|lead)\b/i;
const OLD_MARK = /\b(from|instead of|rather than|not|old|previous|no longer)\s*(?:the\s+)?$/i;

const rank: Record<ContactIntent, number> = { share: 0, invite: 1, change: 2 };
const lower = (s: string) => s.toLowerCase();
const keyOf = (kind: ContactDetail["kind"], value: string) => (kind === "email" ? lower(value) : phoneKey(value));

/** The sentence around a position: from the previous ". " (or the start) to the next one (or the end). */
function sentenceAround(text: string, from: number, to: number): { start: number; text: string } {
  let start = 0;
  for (const m of text.slice(0, from).matchAll(/[.!?]\s+/g)) start = m.index! + m[0].length;
  const rest = /[.!?](\s|$)/.exec(text.slice(to));
  const end = rest ? to + rest.index + 1 : text.length;
  return { start, text: text.slice(start, end).trim() };
}

/** "maria.chen", "mchen", "maria", "chen.m" all belong to Maria Chen. Returns how strongly, 0 for not at all. */
function localPartScore(local: string, name: string): number {
  const tokens = lower(local).split(/[._+-]+/).map((t) => t.replace(/\d+/g, "")).filter(Boolean);
  const compact = tokens.join("");
  const parts = lower(name).split(/\s+/).filter(Boolean);
  const first = parts[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]! : "";
  if (!first) return 0;
  if (last && tokens.includes(first) && tokens.includes(last)) return 3;
  if (last && [first + last, last + first, first[0] + last, first + last[0], last + first[0]].includes(compact)) return 3;
  if (tokens.length === 1 && compact === first) return 2;
  if (last && tokens.length === 1 && compact === last) return 1;
  return 0;
}

/** Names written in the sentence: two or three capitalised words ("Suresh Iyer"), or a known person's first name. */
function namesIn(sentence: string, people: KnownPerson[]): Array<{ name: string; index: number; end: number }> {
  const found: Array<{ name: string; index: number; end: number }> = [];
  for (const m of sentence.matchAll(/\b[A-Z][a-z]+(?: [A-Z][a-z'’-]+){1,3}\b/g)) {
    // "Invite Meena Iyer" is Meena Iyer; "Ravi Kumar's" is Ravi Kumar.
    const words = m[0].replace(/['’]s$/, "").split(" ");
    let index = m.index!;
    while (words.length && NOT_NAMES.test(words[0]!)) index += words.shift()!.length + 1;
    while (words.length && NOT_NAMES.test(words[words.length - 1]!)) words.pop();
    if (words.length < 2 || words.length > 3 || words.some((w) => NOT_NAMES.test(w))) continue;
    const name = words.join(" ");
    const known = people.find((p) => lower(p.name) === lower(name));
    found.push({ name: known?.name ?? name, index, end: index + name.length });
  }
  const firsts = new Map<string, KnownPerson[]>();
  for (const p of people) {
    const f = lower(p.name.split(/\s+/)[0] ?? "");
    if (f) firsts.set(f, [...(firsts.get(f) ?? []), p]);
  }
  for (const m of sentence.matchAll(/\b[A-Z][a-z]+\b/g)) {
    const owners = firsts.get(lower(m[0]));
    if (owners?.length !== 1 || found.some((f) => m.index! >= f.index && m.index! < f.end)) continue;
    found.push({ name: owners[0]!.name, index: m.index!, end: m.index! + m[0].length });
  }
  return found.sort((a, b) => a.index - b.index);
}

function roleOf(sentence: string, person: string): string | null {
  const p = person.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(String.raw`\b${ROLE},?\s+(?:is\s+)?${p}\b|\b${p},?\s+(?:is\s+)?(?:our|the|their|my)?\s*${ROLE}\b`).exec(sentence);
  return m ? (m[1] ?? m[2] ?? null) : null;
}

interface Found { kind: ContactDetail["kind"]; value: string; index: number }

export function findContactDetails(segments: Segment[], people: KnownPerson[] = []): ContactDetail[] {
  const speakers: KnownPerson[] = segments.filter((s) => s.speaker).map((s) => ({ name: s.speaker!, side: s.side, role: s.role ?? null }));
  const everyone = [...people, ...speakers].filter((p, i, all) => all.findIndex((q) => lower(q.name) === lower(p.name)) === i);
  const details: ContactDetail[] = [];

  for (const seg of segments) {
    if (seg.injectionFlagged) continue;
    const text = seg.text;
    const values: Found[] = [
      ...[...text.matchAll(EMAIL_PATTERN)].map((m) => ({ kind: "email" as const, value: m[0], index: m.index! })),
      ...findPhones(text).map((p) => ({ kind: "phone" as const, ...p })),
    ].sort((a, b) => a.index - b.index);

    for (const v of values) {
      const s = sentenceAround(text, v.index, v.index + v.value.length);
      const at = v.index - s.start - (text.slice(s.start).length - text.slice(s.start).trimStart().length);
      const before = s.text.slice(0, Math.max(0, at));
      const names = namesIn(s.text, everyone);
      const sameKind = values.filter((x) => x.kind === v.kind && sentenceAround(text, x.index, x.index + x.value.length).start === s.start);

      let person: string | null = null;
      const local = v.kind === "email" ? v.value.split("@")[0]! : "";
      if (v.kind === "email" && SHARED_MAILBOX.test(local.replace(/\d+$/, ""))) {
        person = null;
      } else {
        // 1. The address itself names its owner: maria.chen@ is Maria Chen.
        if (local) {
          const candidates = [...names.map((n) => n.name), ...everyone.map((p) => p.name)];
          const scored = [...new Set(candidates)].map((name) => ({ name, score: localPartScore(local, name) })).filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
          if (scored.length && (scored.length === 1 || scored[0]!.score > scored[1]!.score)) person = scored[0]!.name;
        }
        // 2. "my email", "reach me": the speaker, unless "my colleague Ravi" names someone else.
        if (!person && seg.speaker) {
          const mine = [...before.matchAll(FIRST_PERSON)].pop();
          if (mine) {
            const after = before.slice(mine.index! + mine[0].length);
            if (!NOT_ME.test(after) && !names.some((n) => n.index > mine.index! && n.end <= before.length)) person = seg.speaker;
          }
        }
        // 3. "Maria and Arjun: m1@…, a2@…": as many names as addresses, in the same order.
        if (!person && sameKind.length > 1) {
          const firstAt = sameKind[0]!.index - s.start;
          const listed = names.filter((n) => n.end <= firstAt);
          if (listed.length === sameKind.length) person = listed[sameKind.indexOf(v)]!.name;
        }
        // 4. The nearest name just before it: "our CFO, Suresh Iyer, suresh@…, phone +1 …".
        if (!person) {
          const near = names.filter((n) => n.end <= before.length && before.length - n.end <= 80).pop();
          if (near) person = near.name;
        }
      }

      const window = before.slice(-40);
      // A number is changed or shared; only an address can be invited to a meeting.
      const invite = v.kind === "email" && INVITE.test(window) && !CHANGE.test(window);
      const intent: ContactIntent = invite ? "invite" : CHANGE.test(s.text) ? "change" : v.kind === "email" && INVITE.test(s.text) ? "invite" : "share";
      const known = person ? everyone.find((p) => lower(p.name) === lower(person!)) : undefined;
      details.push({
        kind: v.kind, value: v.value, person, role: person ? roleOf(s.text, person) ?? known?.role ?? null : null,
        intent, replaces: null, outdated: false, seq: seg.seq, speaker: seg.speaker, speakerSide: seg.side, quote: s.text.slice(0, 400),
      });
      // "use b@… instead of a@…", "change it from a@… to b@…": the marked one is the old value.
      if (intent === "change" && OLD_MARK.test(before)) {
        const mine = details[details.length - 1]!;
        mine.intent = "share";
        mine.outdated = true;
      }
    }
  }

  // A changed value replaces the one said before it for the same person, or the old one in the same sentence.
  for (const [i, d] of details.entries()) {
    if (d.intent !== "change") continue;
    const other = (e: ContactDetail) => e !== d && e.kind === d.kind && keyOf(e.kind, e.value) !== keyOf(d.kind, d.value);
    const old = details.find((e) => other(e) && e.outdated && e.seq === d.seq && e.quote === d.quote)
      ?? details.slice(0, i).filter((e) => other(e) && d.person && e.person && lower(e.person) === lower(d.person)).pop();
    if (old) { d.replaces = old.value; old.outdated = true; }
  }

  // One entry per value: the strongest thing asked about it, with its owner from whichever line named one.
  const merged = new Map<string, ContactDetail>();
  for (const d of details) {
    const k = `${d.kind}:${keyOf(d.kind, d.value)}`;
    const prev = merged.get(k);
    if (!prev) { merged.set(k, d); continue; }
    const keep = rank[d.intent] >= rank[prev.intent] ? { ...d } : { ...prev };
    keep.person ??= prev.person ?? d.person;
    keep.role ??= prev.role ?? d.role;
    keep.replaces ??= prev.replaces ?? d.replaces;
    keep.outdated = prev.outdated || d.outdated;
    merged.set(k, keep);
  }
  return [...merged.values()];
}

const samePerson = (a: string, b: string) => {
  const x = lower(a.trim());
  const y = lower(b.trim());
  return x === y || (!x.includes(" ") && y.split(/\s+/)[0] === x) || (!y.includes(" ") && x.split(/\s+/)[0] === y);
};

/** The email to use for someone after this call: the one they asked to switch to, otherwise the newest they gave. */
export function emailFor(details: ContactDetail[], name: string): { email: string; changed: boolean } | null {
  const theirs = details.filter((d) => d.kind === "email" && !d.outdated && d.person && samePerson(d.person, name));
  const pick = theirs.find((d) => d.intent === "change") ?? theirs[theirs.length - 1];
  return pick ? { email: pick.value, changed: pick.intent === "change" } : null;
}

export interface Attendee { name: string; role: string | null; side: "customer" | "vendor"; email: string | null }

/**
 * A meeting's attendees brought up to date with the call: a new or newly given address replaces a missing or old one,
 * and people someone asked to invite, with an address, are added. The person reviews the list before anything is sent.
 */
export function withCallDetails(attendees: Attendee[], details: ContactDetail[], vendorNames: string[] = []): Attendee[] {
  const out = attendees.map((a) => {
    const found = emailFor(details, a.name);
    return found && (found.changed || !a.email) ? { ...a, email: found.email } : a;
  });
  for (const d of details) {
    if (d.kind !== "email" || d.intent !== "invite" || d.outdated) continue;
    if (out.some((a) => (a.email && lower(a.email) === lower(d.value)) || (d.person && samePerson(a.name, d.person)))) {
      const i = out.findIndex((a) => d.person && samePerson(a.name, d.person) && !a.email);
      if (i >= 0) out[i] = { ...out[i]!, email: d.value };
      continue;
    }
    const vendor = d.person ? vendorNames.some((n) => samePerson(n, d.person!)) : false;
    out.push({ name: d.person ?? d.value, role: d.role, side: vendor ? "vendor" : "customer", email: d.value });
  }
  return out;
}

/** Email addresses and phone numbers in a text that none of the sources contain: ones a model made up. */
export function unknownContactDetails(text: string, sources: string[]): string[] {
  const all = sources.join("\n");
  const emails = new Set([...all.matchAll(EMAIL_PATTERN)].map((m) => lower(m[0])));
  // Every number in the sources as bare digits, so "+91 98765 43210" and "9876543210" are recognised as the same phone.
  const numbers = (all.match(/\d[\d \t().-]*\d/g) ?? []).map((n) => n.replace(/\D/g, "")).filter((n) => n.length >= 7);
  const out = [...text.matchAll(EMAIL_PATTERN)].map((m) => m[0]).filter((e) => !emails.has(lower(e)));
  for (const p of findPhones(text)) {
    const tail = p.value.replace(/\D/g, "").slice(-10);
    if (!numbers.some((n) => n.endsWith(tail) || tail.endsWith(n))) out.push(p.value);
  }
  return [...new Set(out)];
}
