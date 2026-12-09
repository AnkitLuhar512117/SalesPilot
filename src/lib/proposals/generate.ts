/** Builds CRM update proposals from verified evidence. Deterministic: same evidence and record, same proposal. */
import { canonicalJson, sha256 } from "../crypto";
import type { DealSnapshot, FactCategory, VerifiedFact } from "../domain/types";
import { formatDate, formatMoney, parseDate, parseMoney } from "../domain/values";
import { saysTheyDecide, usable } from "../guardrails/evidence";
import { maskForCrm } from "../guardrails/redaction";
import { displayValue } from "./display";
import { evaluateStageChange, exitCriteria, nextStage, stageLabel, WRITABLE_FIELDS, type WritableField } from "../policy/engine";

export { displayValue };

export const CONFLICT = "Conflicting evidence:";

export interface ProposedChange {
  field: WritableField;
  currentValue: string | null;
  proposedValue: string;
  evidenceRef: string | null;
  reason: string;
  status: "verified" | "needs_review";
  warnings: string[];
}

export function currentValue(deal: DealSnapshot, field: WritableField): string | null {
  switch (field) {
    case "budget_amount":
      return deal.budgetAmount === null ? null : `${deal.budgetCurrency ?? "USD"} ${deal.budgetAmount}`;
    case "expected_close_date": return deal.expectedCloseDate;
    case "implementation_timeline": return deal.implementationTimeline;
    case "decision_maker": return deal.decisionMaker;
    case "next_step": return deal.nextStep;
    case "competitor": return deal.competitor;
    case "customer_requirements": return deal.customerRequirements;
    case "pain_points": return deal.painPoints;
    case "procurement_notes": return deal.procurementNotes;
    case "stage_key": return deal.stage;
  }
}

interface Candidate {
  value: string;
  fact: VerifiedFact;
  warnings: string[];
}

/** Picks the strongest, most recent candidate and flags disagreement between candidates. */
function choose(candidates: Candidate[], describe: (v: string) => string) {
  if (!candidates.length) return null;
  const verified = candidates.filter((c) => c.fact.status === "verified");
  const pool = verified.length ? verified : candidates;
  const chosen = pool[pool.length - 1]!;
  const distinct = [...new Set(pool.map((c) => c.value))];
  const warnings = [...chosen.warnings, ...chosen.fact.reasons];
  if (distinct.length > 1) warnings.unshift(`${CONFLICT} the transcript supports different values (${distinct.map(describe).join(" vs ")}).`);
  return { chosen, warnings, needsReview: chosen.fact.status !== "verified" || chosen.warnings.length > 0 || distinct.length > 1 };
}

const SIGNING_LANGUAGE = /\b(sign|signature|contract|purchase order|PO|decision|decide|close|award|select a (vendor|partner))\b/i;
const IMPLEMENTATION_LANGUAGE = /\b(implement\w*|go[- ]?live|launch\w*|deploy\w*|migrat\w*|roll[- ]?out|completed?|deliver\w*|live)\b/i;
const ROLE = /\b(CEO|CTO|CFO|CIO|COO|CMO|CISO|CHRO|VP(?: of [A-Z][A-Za-z]+)?|Vice President(?: of [A-Z][A-Za-z]+)?|Managing Director|Director(?: of [A-Z][A-Za-z]+)?|Head of [A-Z][A-Za-z]+|President|founder|board)\b/;

export function decisionMakerFrom(fact: VerifiedFact): { value: string; warnings: string[] } | null {
  const role = ROLE.exec(fact.quote)?.[0];
  if (fact.value && fact.quote.includes(fact.value) && fact.value.length <= 80 && fact.value !== role) {
    return { value: fact.value, warnings: [] };
  }
  // The customer speaking says they decide: the decision-maker is the speaker, not their title.
  if (saysTheyDecide(fact.quote) && fact.speaker && fact.speakerSide !== "vendor") {
    return { value: fact.speaker, warnings: [] };
  }
  if (role) {
    // "Rhea Malhotra, our VP Finance, signs off", "Our CFO, Suresh Iyer, gives the final sign-off", "CFO Suresh Iyer approves".
    const r = role.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const name = String.raw`([A-Z][a-z]+(?: [A-Z][a-z'-]+){1,2})`;
    const named = new RegExp(String.raw`${name},? (?:is )?(?:[Oo]ur|[Tt]he) ${r}\b|\b(?:[Oo]ur|[Tt]he) ${r},? ${name}\b|\b${r} ${name}\b`).exec(fact.quote);
    const person = named?.[1] ?? named?.[2] ?? named?.[3];
    if (person) return { value: person, warnings: [] };
    return { value: `${role} (individual not named)`, warnings: ["Only a role is mentioned; the individual and their involvement are unconfirmed."] };
  }
  return null;
}

const maskedWarning = (masked: string[]) =>
  `The quote contains ${masked.join(" and ")}; only the last 4 characters are kept for the CRM. Check the value before approving.`;

/** Card numbers, keys and ID numbers never go to the CRM whole: they are cut to their last 4 characters, and flagged. */
function masked(candidate: Candidate): Candidate {
  const m = maskForCrm(candidate.value);
  return m.masked.length ? { ...candidate, value: m.text, warnings: [...candidate.warnings, maskedWarning(m.masked)] } : candidate;
}

const bullet = (existing: string | null, additions: string[]) => {
  const lines = existing ? existing.split("\n") : [];
  for (const a of additions) if (!lines.some((l) => l.toLowerCase() === a.toLowerCase())) lines.push(a);
  return lines.join("\n");
};

export function buildChanges(deal: DealSnapshot, facts: VerifiedFact[], meetingDate: Date): ProposedChange[] {
  const changes: ProposedChange[] = [];
  const of = (...categories: FactCategory[]) => facts.filter((f) => categories.includes(f.category) && usable(f));
  const add = (field: WritableField, candidates: Candidate[], reason: string) => {
    const picked = choose(candidates.map(masked), (v) => displayValue(field, v));
    if (!picked) return;
    const current = currentValue(deal, field);
    if (current === picked.chosen.value) return;
    changes.push({
      field,
      currentValue: current,
      proposedValue: picked.chosen.value.slice(0, WRITABLE_FIELDS[field].maxLength),
      evidenceRef: picked.chosen.fact.ref,
      reason,
      status: picked.needsReview ? "needs_review" : "verified",
      warnings: picked.warnings,
    });
  };

  add(
    "budget_amount",
    of("budget").flatMap((fact) => {
      const amounts = parseMoney(fact.quote);
      const money = amounts[amounts.length - 1];
      if (!money) return [];
      const warnings = new Set(amounts.map((a) => `${a.currency} ${a.amount}`)).size > 1 ? [`${CONFLICT} the quote mentions several amounts.`] : [];
      return [{ value: `${money.currency} ${money.amount}`, fact, warnings }];
    }),
    "The customer stated a budget figure.",
  );

  // A date that is only about delivery ("we want it live by June") is when the customer wants the work done, not when
  // they sign: it goes into the implementation timeline below and is never offered as the close date. A date said with
  // signing or decision words is; a date with neither is offered for a person to check.
  const dated = of("timeline").flatMap((fact) => {
    if (IMPLEMENTATION_LANGUAGE.test(fact.quote) && !SIGNING_LANGUAGE.test(fact.quote)) return [];
    const date = parseDate(fact.quote, meetingDate);
    return date ? [{ fact, date }] : [];
  });
  add(
    "expected_close_date",
    dated.map(({ fact, date }) => {
      const warnings: string[] = [];
      if (!date.dayStated) warnings.push(`No day was stated; the end of the period is assumed (${formatDate(date.iso)}).`);
      if (!date.yearStated) warnings.push("No year was stated; the next occurrence after the meeting is assumed.");
      if (!SIGNING_LANGUAGE.test(fact.quote)) warnings.push("The quote does not say this is a signature or decision date.");
      return { value: date.iso, fact, warnings };
    }),
    "The customer mentioned a timeline that affects when this deal needs to close.",
  );

  add(
    "implementation_timeline",
    of("timeline")
      .filter((f) => IMPLEMENTATION_LANGUAGE.test(f.quote))
      .map((fact) => ({ value: fact.quote, fact, warnings: [] })),
    "The customer described the delivery timeline.",
  );

  add(
    "decision_maker",
    of("decision_maker").flatMap((fact) => {
      const found = decisionMakerFrom(fact);
      return found ? [{ ...found, fact }] : [];
    }),
    "The conversation identified who approves the purchase.",
  );

  add(
    "competitor",
    of("competitor").flatMap((fact) =>
      fact.value && fact.quote.includes(fact.value) ? [{ value: fact.value, fact, warnings: [] }] : [],
    ),
    "A competing option was named.",
  );

  add("next_step", of("next_step").map((fact) => ({ value: fact.quote, fact, warnings: [] })).slice(-1), "A next step was agreed.");
  add("procurement_notes", of("procurement").map((fact) => ({ value: fact.quote, fact, warnings: [] })).slice(-1), "Procurement process details were shared.");

  for (const [field, category, reason] of [
    ["customer_requirements", "requirement", "The customer stated requirements."],
    ["pain_points", "pain_point", "The customer described problems to solve."],
  ] as const) {
    const items = of(category).filter((f) => f.status === "verified");
    if (!items.length) continue;
    const current = currentValue(deal, field);
    const lines = items.map((f) => maskForCrm(f.quote));
    const hidden = [...new Set(lines.flatMap((l) => l.masked))];
    const merged = bullet(current, lines.map((l) => l.text)).slice(0, WRITABLE_FIELDS[field].maxLength);
    if (merged !== (current ?? "")) {
      changes.push({
        field, currentValue: current, proposedValue: merged, evidenceRef: items[0]!.ref, reason,
        status: hidden.length ? "needs_review" : "verified",
        warnings: [
          ...(hidden.length ? [maskedWarning(hidden)] : []),
          ...(items.length > 1 ? [`Supported by ${items.map((i) => i.ref).join(", ")}.`] : []),
        ],
      });
    }
  }

  const target = nextStage(deal.stage);
  if (target) {
    const pendingValues = Object.fromEntries(changes.map((c) => [c.field, c.proposedValue]));
    const ctx = { deal, facts, pendingValues };
    if (evaluateStageChange(target, ctx).allowed) {
      const anchor = facts.find((f) => f.status === "verified" && ["signed_contract", "negotiation", "proposal_request", "requirement", "pain_point"].includes(f.category));
      changes.push({
        field: "stage_key",
        currentValue: deal.stage,
        proposedValue: target,
        evidenceRef: anchor?.ref ?? null,
        reason: `All exit criteria for ${stageLabel(deal.stage)} are met: ${exitCriteria(deal.stage, ctx).map((c) => c.label).join("; ")}.`,
        status: "verified",
        warnings: [],
      });
    }
  }
  return changes;
}

export function proposalContentHash(
  changes: Array<{ field: string; currentValue: string | null; proposedValue: string; included: boolean; evidenceRef: string | null }>,
): string {
  return sha256(
    canonicalJson(
      [...changes]
        .sort((a, b) => a.field.localeCompare(b.field))
        .map((c) => ({ f: c.field, c: c.currentValue, p: c.proposedValue, i: c.included, e: c.evidenceRef })),
    ),
  );
}
