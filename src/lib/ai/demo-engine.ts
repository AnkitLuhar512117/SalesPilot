/**
 * DeterministicDemoProvider: a rule-based extractor. It is NOT an AI model and is always labelled as such.
 * It only quotes sentences that exist in the transcript, and its output goes through the same
 * schema validation, evidence verification and policy checks as model output.
 */
import { CATEGORY_LABELS, type ExtractedFact, type FactCategory, type Segment } from "../domain/types";
import { parseDate, parseMoney } from "../domain/values";
import { isSignedContractStatement, saysTheyDecide, segmentId } from "../guardrails/evidence";
import type { DebriefOutput } from "./debrief";

const ROLE = String.raw`(CEO|CTO|CFO|CIO|COO|CMO|CISO|CHRO|VP(?: of [A-Z]\w+)?|Managing Director|Director(?: of [A-Z]\w+)?|Head of [A-Z]\w+|board)`;
// "signs off", "signing off", "sign-off", "final call": a role named next to who approves the purchase.
const DECISION = new RegExp(String.raw`\b${ROLE}\b[^.?!]{0,80}\b(approv\w*|sign(?:s|ing|ed)?[- ]?off|decid\w*|decision|final (?:say|call))|\b(approv\w*|sign(?:s|ing|ed)?[- ]?off|decision|final (?:say|call))\b[^.?!]{0,60}\b${ROLE}\b|\b(I am|I'm) the (final )?(decision[- ]maker|approver)\b`, "i");
const COMPETITOR = /\b(?:also (?:evaluating|considering|talking to|talking with|looking at|speaking (?:to|with))|evaluating|comparing you (?:with|to|against)|(?:proposal|quote|demo) from)\s+([A-Z][\w&]*(?:\s[A-Z][\w&]*){0,2})/;
const COMMIT = /\b(we|i)(?:'ll| will| can| shall)\s+(?:also\s+)?(send|share|provide|schedule|set up|review|confirm|introduce|arrange|get|prepare|deliver|bring|loop|follow up|come back)/i;

const PAIN = /\b(struggl\w+|pain|problem|frustrat\w+|too slow|slow \w+|taking too long|takes too long|outages?|(?<!zero[- ])downtime|manual(ly)?|by hand|sold out|stock-?outs?|costing us|bottleneck|breaking)\b/i;
/** A request for a proposal. A date in it is when the proposal is due, not when the deal closes or goes live. */
const PROPOSAL_REQUEST = /\b(send|share|prepare|put together|like to see|need|expect)\b[^.?!]{0,50}\bproposal\b/i;

interface Rule {
  category: FactCategory;
  side: "customer" | "vendor" | "any";
  test: (sentence: string, date: Date) => boolean | string;
}

const re = (pattern: RegExp) => (s: string) => pattern.test(s);

const RULES: Rule[] = [
  { category: "signed_contract", side: "customer", test: (s) => isSignedContractStatement(s) },
  { category: "budget", side: "customer", test: (s) => parseMoney(s).length > 0 && /\b(budget\w*|allocat\w+|set aside|spend\w*|afford|funding|approved)\b/i.test(s) },
  { category: "timeline", side: "customer", test: (s, d) => parseDate(s, d) !== null && !PROPOSAL_REQUEST.test(s) && /\b(by|before|until|deadline|go[- ]?live|implement\w*|complet\w+|sign\w*|decision|decide|launch\w*|migrat\w+|need)\b/i.test(s) },
  { category: "decision_maker", side: "any", test: re(DECISION) },
  // A customer saying they decide, with no title in the sentence ("I'll be the one approving this"). Skipped when the
  // rule above already matched the sentence, so it isn't counted twice.
  { category: "decision_maker", side: "customer", test: (s) => saysTheyDecide(s) && !DECISION.test(s) },
  { category: "competitor", side: "any", test: (s) => COMPETITOR.exec(s)?.[1] ?? false },
  { category: "proposal_request", side: "customer", test: re(PROPOSAL_REQUEST) },
  { category: "negotiation", side: "customer", test: re(/\b(discount|payment terms|contract terms|redlines?|negotiat\w+|pricing terms|reduce the price|liability clause)\b/i) },
  { category: "procurement", side: "customer", test: re(/\b(procurement|purchase order|vendor (onboarding|registration)|legal review|security review|RFP|tender)\b/i) },
  { category: "requirement", side: "customer", test: (s) => !/\b(budget|discount|payment terms)\b/i.test(s) && /\b(we|it|the (solution|system|platform))\s+(also\s+)?(would\s+)?(need|needs|require|requires|must|has to|have to)\b|\brequirement\b/i.test(s) },
  // "No problem" and "not a problem" are politeness, not pain.
  { category: "pain_point", side: "customer", test: (s) => !/\b(no|not an?|without any) problems?\b/i.test(s) && PAIN.test(s) },
  { category: "objection", side: "customer", test: re(/\b(concern\w*|worried|worry|too expensive|not convinced|hesitant|push ?back)\b/i) },
  { category: "buying_intent", side: "customer", test: re(/\b(we(?:'re| are) (keen|ready|interested|committed|excited)|want to (move forward|proceed|go ahead)|let's (move forward|proceed))\b/i) },
  { category: "customer_commitment", side: "customer", test: re(COMMIT) },
  { category: "vendor_commitment", side: "vendor", test: re(COMMIT) },
  { category: "next_step", side: "any", test: re(/\b(next step|let's (schedule|meet|set up|reconvene)|follow[- ]up (call|meeting|session)|schedule (a|an|the) [\w -]{0,30}(workshop|demo|call|meeting|session))\b/i) },
  { category: "risk", side: "customer", test: re(/\b(delay\w*|budget (freeze|cut)|reorg\w*|might not|at risk|put on hold|postpone\w*)\b/i) },
];

export const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=["'“(]?[A-Z0-9])/).map((s) => s.trim()).filter(Boolean);

export function demoDebrief(segments: Segment[], meetingDate: Date): DebriefOutput {
  const facts: ExtractedFact[] = [];
  const questions: string[] = [];
  for (const segment of segments) {
    if (segment.injectionFlagged) continue;
    for (const sentence of sentences(segment.text)) {
      if (sentence.length > 600) continue;
      if (sentence.endsWith("?")) {
        if (segment.side === "customer" && questions.length < 10) questions.push(sentence.slice(0, 400));
        continue;
      }
      for (const rule of RULES) {
        if (rule.side === "customer" && segment.side === "vendor") continue;
        if (rule.side === "vendor" && segment.side !== "vendor") continue;
        const hit = rule.test(sentence, meetingDate);
        if (!hit || facts.length >= 60) continue;
        facts.push({
          category: rule.category,
          statement: `${CATEGORY_LABELS[rule.category]} mentioned in the conversation.`,
          value: typeof hit === "string" ? hit : null,
          quote: sentence,
          segment_id: segmentId(segment.seq),
          certainty: "explicit",
        });
      }
    }
  }

  const speakers = new Set(segments.map((s) => s.speaker).filter(Boolean));
  const found = [...new Set(facts.map((f) => CATEGORY_LABELS[f.category].toLowerCase()))];
  const missing = (["budget", "decision_maker", "timeline", "requirement"] as const)
    .filter((c) => !facts.some((f) => f.category === c))
    .map((c) => `${CATEGORY_LABELS[c]} was not identified in this conversation.`);

  return {
    executive_summary: `Rule-based digest of a conversation with ${speakers.size} identified speaker${speakers.size === 1 ? "" : "s"}. ${
      found.length ? `Signals matched: ${found.join(", ")}.` : "No known sales signals were matched."
    }`,
    meeting_objectives: [],
    discussion_points: [...new Set(facts.filter((f) => ["requirement", "pain_point", "objection"].includes(f.category)).map((f) => f.quote.slice(0, 400)))].slice(0, 8),
    facts,
    open_questions: [...questions, ...missing].slice(0, 15),
    follow_up_email: { subject: "", body: "" },
  };
}
