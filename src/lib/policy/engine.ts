/** PolicyEngine: the final authority on whether a CRM change is allowed. Pure and deterministic. */
import type { DealSnapshot, FactCategory, VerifiedFact } from "../domain/types";
import { isValidIsoDate } from "../domain/values";
import { isSignedContractStatement } from "../guardrails/evidence";

export const STAGES = [
  { key: "discovery", label: "Discovery", position: 1 },
  { key: "qualification", label: "Qualification", position: 2 },
  { key: "proposal", label: "Proposal", position: 3 },
  { key: "negotiation", label: "Negotiation", position: 4 },
  { key: "closed_won", label: "Closed Won", position: 5 },
  { key: "closed_lost", label: "Closed Lost", position: 6 },
] as const;

export const stageLabel = (key: string) => STAGES.find((s) => s.key === key)?.label ?? key;

export function nextStage(from: string): string | null {
  const current = STAGES.find((s) => s.key === from);
  if (!current || current.position >= 5) return null;
  return STAGES.find((s) => s.position === current.position + 1)?.key ?? null;
}

/** Allow-list of CRM fields that an approved proposal may write. Everything else is immutable here. */
export const WRITABLE_FIELDS = {
  budget_amount: { label: "Budget", column: "budget_amount", maxLength: 40 },
  expected_close_date: { label: "Expected close date", column: "expected_close_date", maxLength: 10 },
  implementation_timeline: { label: "Implementation timeline", column: "implementation_timeline", maxLength: 300 },
  decision_maker: { label: "Decision-maker", column: "decision_maker", maxLength: 160 },
  next_step: { label: "Next step", column: "next_step", maxLength: 300 },
  competitor: { label: "Competitor", column: "competitor", maxLength: 160 },
  customer_requirements: { label: "Customer requirements", column: "customer_requirements", maxLength: 2000 },
  pain_points: { label: "Pain points", column: "pain_points", maxLength: 2000 },
  procurement_notes: { label: "Procurement", column: "procurement_notes", maxLength: 600 },
  stage_key: { label: "Deal stage", column: "stage_key", maxLength: 20 },
} as const;

export type WritableField = keyof typeof WRITABLE_FIELDS;
export const isWritableField = (f: string): f is WritableField => Object.hasOwn(WRITABLE_FIELDS, f);

// Any ISO currency code: a budget is kept in the currency the customer said it in.
const BUDGET = /^([A-Z]{3}) (\d{1,12}(\.\d{1,2})?)$/;

export function parseBudgetValue(value: string): { currency: string; amount: number } | null {
  const m = BUDGET.exec(value);
  return m && Number(m[2]) > 0 ? { currency: m[1]!, amount: Number(m[2]) } : null;
}

export function validateFieldValue(field: string, value: string): string[] {
  if (!isWritableField(field)) return [`"${field}" is not a field that proposals may change.`];
  const spec = WRITABLE_FIELDS[field];
  if (!value.trim()) return [`${spec.label} cannot be empty.`];
  if (value.length > spec.maxLength) return [`${spec.label} is longer than ${spec.maxLength} characters.`];
  if (field === "budget_amount" && !parseBudgetValue(value)) return ['Budget must look like "USD 50000" or "INR 9500000": a three-letter currency code, then the amount.'];
  if (field === "expected_close_date" && !isValidIsoDate(value)) return ["Expected close date must be a valid YYYY-MM-DD date."];
  if (field === "stage_key" && !STAGES.some((s) => s.key === value)) return ["Unknown deal stage."];
  return [];
}

export interface PolicyContext {
  deal: DealSnapshot;
  /** Evidence from this meeting, already re-verified. */
  facts: VerifiedFact[];
  /** A signed contract document verified by an authorised person. */
  verifiedContractArtifact?: boolean;
  /** Values that the same approval would write alongside a stage change. */
  pendingValues?: Partial<Record<WritableField, string>>;
}

export interface Criterion {
  label: string;
  met: boolean;
}

export function exitCriteria(from: string, ctx: PolicyContext): Criterion[] {
  const has = (...categories: FactCategory[]) =>
    ctx.facts.some((f) => categories.includes(f.category) && f.status === "verified" && f.speakerSide === "customer");
  const pending = ctx.pendingValues ?? {};
  const { deal } = ctx;
  switch (from) {
    case "discovery":
      return [
        { label: "Customer pain point verified", met: Boolean(deal.painPoints) || has("pain_point") },
        { label: "Customer requirement verified", met: Boolean(deal.customerRequirements) || has("requirement") },
      ];
    case "qualification":
      return [
        { label: "Budget confirmed by the customer", met: deal.budgetAmount !== null || (Boolean(pending.budget_amount) && has("budget")) },
        { label: "Decision-maker identified", met: Boolean(deal.decisionMaker || pending.decision_maker) },
        { label: "Customer requested a proposal", met: has("proposal_request") },
      ];
    case "proposal":
      return [{ label: "Customer is negotiating terms", met: has("negotiation") }];
    case "negotiation": {
      const signed = ctx.facts.some(
        (f) => f.category === "signed_contract" && f.status === "verified" && f.speakerSide === "customer" && isSignedContractStatement(f.quote),
      );
      return [{ label: "Customer-originated signed-contract evidence or verified signed contract", met: signed || Boolean(ctx.verifiedContractArtifact) }];
    }
    default:
      return [{ label: "No further advancement from this stage", met: false }];
  }
}

export function evaluateStageChange(to: string, ctx: PolicyContext): { allowed: boolean; reasons: string[] } {
  const from = ctx.deal.stage;
  const a = STAGES.find((s) => s.key === from);
  const b = STAGES.find((s) => s.key === to);
  if (!a || !b) return { allowed: false, reasons: ["Unknown deal stage."] };
  if (from.startsWith("closed")) return { allowed: false, reasons: ["Closed deals cannot change stage through a proposal."] };
  if (to === "closed_lost") return { allowed: false, reasons: ["Closing a deal as lost is not supported through transcript proposals."] };
  if (b.position !== a.position + 1) return { allowed: false, reasons: [`A deal can advance only one stage at a time (${a.label} → ${stageLabel(nextStage(from) ?? from)}).`] };
  const unmet = exitCriteria(from, ctx).filter((c) => !c.met);
  return unmet.length
    ? { allowed: false, reasons: unmet.map((c) => `Exit criterion not met: ${c.label}.`) }
    : { allowed: true, reasons: [] };
}

export interface ChangeForPolicy {
  field: string;
  proposedValue: string;
  status: "verified" | "needs_review" | "rejected";
  humanEdited: boolean;
  included: boolean;
  conflicting: boolean;
  evidence: VerifiedFact | null;
}

/** Evaluates every included change. An empty result means the approval may execute. */
export function evaluateProposal(changes: ChangeForPolicy[], ctx: PolicyContext): string[] {
  const included = changes.filter((c) => c.included);
  if (!included.length) return ["No changes are selected."];
  const violations: string[] = [];
  const pendingValues: Partial<Record<WritableField, string>> = {};
  for (const c of included) if (isWritableField(c.field)) pendingValues[c.field] = c.proposedValue;

  for (const change of included) {
    const label = isWritableField(change.field) ? WRITABLE_FIELDS[change.field].label : change.field;
    violations.push(...validateFieldValue(change.field, change.proposedValue));
    if (change.status === "rejected") violations.push(`${label} was rejected by validation and cannot be applied.`);
    if (change.conflicting && !change.humanEdited) violations.push(`${label} has conflicting evidence. Edit the value to resolve it, or exclude it.`);
    if (change.field !== "stage_key" && !change.humanEdited) {
      if (!change.evidence) violations.push(`${label} has no supporting evidence.`);
      else if (change.evidence.status === "rejected" || change.evidence.status === "unknown")
        violations.push(`${label}: evidence failed revalidation (${change.evidence.reasons.join(" ")})`);
    }
    if (change.field === "stage_key") {
      violations.push(...evaluateStageChange(change.proposedValue, { ...ctx, pendingValues }).reasons);
    }
  }
  return [...new Set(violations)];
}
