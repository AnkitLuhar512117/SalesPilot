/**
 * EvidenceVerificationService + ConfidenceAssessmentService.
 * Speaker, side and timestamp are always derived from the stored source segment, never from the model.
 */
import type { EvidenceStatus, ExtractedFact, FactCategory, Segment, VerifiedFact } from "../domain/types";
import { unsupportedNumbers } from "../domain/values";

const fold = (c: string) =>
  c === "‘" || c === "’" ? "'" : c === "“" || c === "”" ? '"' : c;

/** Normalises whitespace and typographic quotes only, keeping a map back to original offsets. */
function normaliseWithMap(text: string): { out: string; map: number[] } {
  let out = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      if (out.endsWith(" ") || out === "") continue;
      out += " ";
    } else out += fold(c);
    map.push(i);
  }
  return { out, map };
}

/** Returns the exact original substring matching the quote, or null. Case and wording must match. */
export function findExactQuote(source: string, quote: string): string | null {
  const needle = normaliseWithMap(quote.trim()).out.trim();
  if (!needle) return null;
  const hay = normaliseWithMap(source);
  let from = 0;
  for (;;) {
    const at = hay.out.indexOf(needle, from);
    if (at < 0) return null;
    const end = at + needle.length;
    const wordChar = /[\p{L}\p{N}]/u;
    const cutsStart = at > 0 && wordChar.test(hay.out[at - 1]!) && wordChar.test(needle[0]!);
    const cutsEnd = end < hay.out.length && wordChar.test(hay.out[end]!) && wordChar.test(needle[needle.length - 1]!);
    if (!cutsStart && !cutsEnd) return source.slice(hay.map[at]!, hay.map[end - 1]! + 1);
    from = at + 1;
  }
}

const CUSTOMER_ONLY: FactCategory[] = [
  "budget", "requirement", "pain_point", "objection", "customer_commitment", "buying_intent", "proposal_request", "signed_contract",
];
const CUSTOMER_PREFERRED: FactCategory[] = ["timeline", "procurement", "decision_maker", "negotiation", "competitor", "stakeholder"];

const HEDGES = /\b(maybe|might|possibly|perhaps|not sure|not confirmed|not yet confirmed|tentative(ly)?|could be|i think|i guess|depends|ballpark|if we get approval|subject to)\b/i;
const NEGATED_BUDGET = /\b(no|don't have|do not have|haven't|have not|without)\b[^.]{0,30}\bbudget\b|\bbudget\b[^.]{0,30}\b(not (been )?(approved|set|decided|confirmed)|unknown|undecided)\b/i;
const SIGNED = /\b(we(?:'ve| have)? (?:just |now |already )?signed|i(?:'ve| have)? (?:just |now |already )?signed|(?:contract|agreement|order form|msa|sow) (?:is|has been|was) (?:now |fully )?(?:signed|executed|countersigned)|signed (?:the |your )?(?:contract|agreement|order form|msa|sow)|(?:contract|agreement) signed)\b/i;
const NOT_YET_SIGNED = /\b(not|n't|never|will|'ll|once|when|if|before|after we|going to|plan(ning)? to|hope to|expect(ing)? to|ready to|yet to|need to|needs to|unsigned)\b|\?\s*$/i;

export function isSignedContractStatement(quote: string): boolean {
  return SIGNED.test(quote) && !NOT_YET_SIGNED.test(quote);
}

/**
 * The speaker says they make the buying decision: "I'll be the one signing off on this", "I approve the budget",
 * "I make the final call", "it's my decision", "the final sign-off is mine". Only meaningful from a customer speaker.
 */
const SELF_DECIDES = new RegExp([
  String.raw`\b(?:I am|I'm) (?:the )?(?:final )?(?:decision[- ]?maker|approver|signatory|budget holder)\b`,
  String.raw`\bI(?:'ll| will|'m going to| am going to)? (?:be )?(?:the one )?(?:who |that )?(?:sign(?:s|ing)?(?:[- ]off| it off| this off| the (?:contract|deal|order))|approv(?:e|es|ing)\b|mak(?:e|es|ing) the (?:final (?:call|decision)|decision)|ha(?:ve|s|ving) the (?:final|last) (?:say|word|call))`,
  String.raw`\b(?:it's|it is|that's|that is) (?:ultimately )?my (?:call|decision)\b`,
  String.raw`\bthe (?:final )?(?:decision|call|say|sign[- ]?off|approval) (?:is|rests|sits|lies|comes down to) (?:with )?(?:me|mine)\b`,
].join("|"), "i");
/** "I'm not the one who signs off", "I can't approve this", "I don't make the final call", "it's not my decision". */
const SELF_DOES_NOT_DECIDE = /(?:\b(?:not|never|no longer)\b|n't\b)[^.?!]{0,30}\b(?:sign|approv|decision|decide|call|say|final)/i;

export function saysTheyDecide(sentence: string): boolean {
  return SELF_DECIDES.test(sentence) && !SELF_DOES_NOT_DECIDE.test(sentence);
}

const worst = (a: EvidenceStatus, b: EvidenceStatus): EvidenceStatus => {
  const rank = { rejected: 3, unknown: 2, needs_review: 1, verified: 0, not_applicable: 0 } as const;
  return rank[b] > rank[a] ? b : a;
};

export const segmentId = (seq: number) => `S${seq}`;

export function verifyFact(fact: ExtractedFact, segments: Segment[], index: number): VerifiedFact {
  const reasons: string[] = [];
  let status: EvidenceStatus = "verified";
  const flag = (next: EvidenceStatus, reason: string) => {
    status = worst(status, next);
    reasons.push(reason);
  };

  const segment = segments.find((s) => segmentId(s.seq) === fact.segment_id);
  const exact = segment ? findExactQuote(segment.text, fact.quote) : null;

  if (!segment) flag("rejected", "The cited transcript segment does not exist.");
  else if (!exact) {
    const elsewhere = segments.some((s) => findExactQuote(s.text, fact.quote));
    flag("rejected", elsewhere ? "The quote belongs to a different segment than the one cited (incorrect attribution)." : "The quote does not appear in the transcript.");
  } else {
    if (exact.split(/\s+/).length < 2) flag("rejected", "The quote is too short to support a claim.");
    if (segment.injectionFlagged) flag("rejected", "The source segment contains suspected prompt-injection content.");
    if (CUSTOMER_ONLY.includes(fact.category)) {
      if (segment.side === "vendor") flag("rejected", "Only a customer statement can support this; the speaker is on our side.");
      else if (segment.side === "unknown") flag("needs_review", "Speaker side is unknown, so customer origin is not proven.");
    } else if (CUSTOMER_PREFERRED.includes(fact.category) && segment.side !== "customer") {
      flag("needs_review", segment.side === "vendor" ? "Stated by our side, not confirmed by the customer." : "Speaker side is unknown.");
    }
    if (fact.category === "vendor_commitment" && segment.side === "customer") flag("rejected", "A customer statement cannot be recorded as our commitment.");
    if (fact.category === "signed_contract" && !isSignedContractStatement(exact)) flag("rejected", "The quote does not state that a contract has been signed.");
    if (fact.category === "budget" && NEGATED_BUDGET.test(exact)) flag("needs_review", "The quote suggests the budget is not set.");
    if (HEDGES.test(exact)) flag("needs_review", "The statement is hedged or conditional.");
    if (fact.certainty === "ambiguous") flag("needs_review", "Marked ambiguous during extraction.");
    const invented = unsupportedNumbers(fact.statement, [exact]);
    if (invented.length) flag("rejected", `The summary contains numbers not present in the quote (${invented.join(", ")}).`);
    if (fact.value && unsupportedNumbers(fact.value, [exact]).length) flag("rejected", "The extracted value contains numbers not present in the quote.");
  }

  return {
    ref: `E${index + 1}`,
    category: fact.category,
    statement: fact.statement,
    value: fact.value,
    // Preserve the original source text; for rejected evidence keep what was claimed so reviewers can see it.
    quote: exact ?? fact.quote,
    segmentSeq: segment && exact ? segment.seq : null,
    speaker: segment && exact ? segment.speaker : null,
    speakerSide: segment && exact ? segment.side : "unknown",
    timestamp: segment && exact ? segment.timestamp : null,
    status,
    reasons,
  };
}

export function verifyFacts(facts: ExtractedFact[], segments: Segment[]): VerifiedFact[] {
  const seen = new Set<string>();
  const unique = facts.filter((f) => {
    const key = `${f.category}|${f.segment_id}|${f.quote.trim()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.map((f, i) => verifyFact(f, segments, i));
}

export const usable = (f: VerifiedFact) => f.status === "verified" || f.status === "needs_review";
