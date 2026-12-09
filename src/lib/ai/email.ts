import type { FactCategory, Segment, VerifiedFact } from "../domain/types";
import { unsupportedNumbers } from "../domain/values";
import { detectInjection } from "../guardrails/injection-detector";
import { containsSecret, LEFTOVER_PLACEHOLDER } from "../guardrails/redaction";
import { unknownContactDetails } from "../transcripts/contacts";

export interface Email {
  subject: string;
  body: string;
  origin: "groq" | "template";
}

/** Composes a follow-up only from usable evidence, quoting the transcript so nothing is invented. */
export function followUpFromEvidence(facts: VerifiedFact[], segments: Segment[], accountName: string): Email {
  const names = [...new Set(segments.filter((s) => s.side === "customer" && s.speaker).map((s) => s.speaker!.split(" ")[0]!))]
    .filter((n) => !/^(customer|client|buyer|prospect)$/i.test(n));
  const section = (title: string, ...categories: FactCategory[]) => {
    const lines = facts.filter((f) => categories.includes(f.category) && f.status === "verified").map((f) => `- “${f.quote}”`);
    return lines.length ? [`${title}:`, ...new Set(lines), ""] : [];
  };
  const open: string[] = [];
  if (!facts.some((f) => f.category === "budget" && f.status === "verified")) open.push("- Could you confirm the budget available for this work?");
  if (!facts.some((f) => f.category === "decision_maker")) open.push("- Who else will be involved in the final decision?");
  if (!facts.some((f) => f.category === "timeline" && f.status === "verified")) open.push("- What timeline are you working towards?");

  const body = [
    `Hi ${names.slice(0, 3).join(", ") || "there"},`,
    "",
    "Thank you for your time. Here is my understanding of our conversation — please correct anything I have missed.",
    "",
    ...section("What you told us you need", "requirement", "pain_point"),
    ...section("Budget and timeline", "budget", "timeline"),
    ...section("What you said you would do", "customer_commitment"),
    ...section("What we committed to", "vendor_commitment"),
    ...section("Next steps", "next_step"),
    ...(open.length ? ["Open questions:", ...open, ""] : []),
    "Best regards,",
  ].join("\n");
  return { subject: `Follow-up: ${accountName} meeting`, body, origin: "template" };
}

const PROHIBITED = [
  { pattern: /\b(we|i)(?:'ve| have)? (?:already )?updated (your|the|our) (crm|record|system)/i, reason: "It claims a system update." },
  { pattern: /\b(guaranteed?|risk[- ]free)\b/i, reason: "It makes a guarantee." },
  { pattern: /\b(or else|last chance|you must (sign|decide)|final warning|act now)\b/i, reason: "It uses pressure or threatening language." },
];

export function validateEmail(email: { subject: string; body: string }, sources: string[]): string[] {
  const all = `${email.subject}\n${email.body}`;
  const problems: string[] = [];
  if (!email.body.trim()) problems.push("It is empty.");
  if (containsSecret(all)) problems.push("It contains a credential.");
  if (detectInjection(all).length) problems.push("It contains instruction-like content.");
  if (LEFTOVER_PLACEHOLDER.test(all)) problems.push("It contains a placeholder instead of a real contact detail.");
  const strangers = unknownContactDetails(all, sources);
  if (strangers.length) problems.push(`It contains contact details not found in the transcript (${strangers.join(", ")}).`);
  const invented = unsupportedNumbers(all, sources);
  if (invented.length) problems.push(`It contains figures not found in the transcript (${invented.join(", ")}).`);
  for (const rule of PROHIBITED) if (rule.pattern.test(all)) problems.push(rule.reason);
  return problems;
}

/** A short chat-style follow-up (for a messaging app or SMS), built only from verified quotes, like the email. */
export function shortMessageFromEvidence(facts: VerifiedFact[], segments: Segment[], accountName: string): string {
  const first = segments.find((s) => s.side === "customer" && s.speaker && !/^(customer|client|buyer|prospect)/i.test(s.speaker))?.speaker?.split(" ")[0];
  const pick = (...categories: FactCategory[]) => facts.filter((f) => categories.includes(f.category) && f.status === "verified").map((f) => f.quote);
  const trim = (q: string) => (q.length > 110 ? `${q.slice(0, 107).trimEnd()}…` : q);
  const lines = [...new Set([...pick("next_step"), ...pick("vendor_commitment"), ...pick("customer_commitment")])].slice(0, 3).map((q) => `• “${trim(q)}”`);
  return [
    `Hi ${first ?? "there"}, thanks for the time today.`,
    lines.length ? `Quick recap of what we agreed:\n${lines.join("\n")}` : `I’ll send a short recap of our ${accountName} conversation by email.`,
    "Did I miss anything?",
  ].join("\n");
}
