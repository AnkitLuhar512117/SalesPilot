/** Deterministic deal-risk rules. No model produces or adjusts these scores. */
import type { Activity, HistoryEntry } from "../crm/repository";
import type { DealSnapshot } from "../domain/types";
import { STAGES, stageLabel } from "../policy/engine";

export type Severity = "high" | "medium" | "low";
export const SEVERITY_WEIGHT: Record<Severity, number> = { high: 25, medium: 12, low: 5 };

export interface RiskSignal {
  ruleId: string;
  title: string;
  severity: Severity;
  explanation: string;
  supportingData: Record<string, string | number | null>;
  recommendedAction: string;
}

export const THRESHOLDS = { inactivityDays: 14, stalledDays: 30, closeDateChanges: 2 };

const DAY = 86_400_000;
const days = (from: string, now: Date) => Math.floor((now.getTime() - new Date(from).getTime()) / DAY);

export function lastInteraction(deal: DealSnapshot, activities: Activity[]): string | null {
  const times = [deal.lastCustomerActivityAt, ...activities.filter((a) => ["call", "email", "meeting"].includes(a.kind)).map((a) => a.occurredAt)]
    .filter((t): t is string => Boolean(t))
    .sort();
  return times[times.length - 1] ?? null;
}

export function assessRisks(deal: DealSnapshot, activities: Activity[], history: HistoryEntry[], now = new Date()): RiskSignal[] {
  if (deal.stage.startsWith("closed")) return [];
  const position = STAGES.find((s) => s.key === deal.stage)?.position ?? 1;
  const today = now.toISOString().slice(0, 10);
  const risks: RiskSignal[] = [];
  const add = (ruleId: string, title: string, severity: Severity, explanation: string, supportingData: RiskSignal["supportingData"], recommendedAction: string) =>
    risks.push({ ruleId, title, severity, explanation, supportingData, recommendedAction });

  const last = lastInteraction(deal, activities);
  if (!last || days(last, now) >= THRESHOLDS.inactivityDays) {
    add("R01", "No recent customer interaction", "high",
      last ? `The last recorded interaction was ${days(last, now)} days ago.` : "No customer interaction is recorded.",
      { lastInteraction: last, thresholdDays: THRESHOLDS.inactivityDays }, "Contact the customer and re-confirm priorities.");
  }
  if (!deal.nextMeetingAt || new Date(deal.nextMeetingAt) < now) {
    add("R02", "No next meeting scheduled", "medium", "There is no future meeting on this deal.", { nextMeetingAt: deal.nextMeetingAt }, "Schedule the next meeting.");
  }
  if (deal.nextStepDue && deal.nextStepDue < today) {
    add("R03", "Next action overdue", "high", `“${deal.nextStep ?? "Next step"}” was due on ${deal.nextStepDue}.`, { due: deal.nextStepDue }, "Complete or re-plan the overdue action.");
  }
  if (!deal.decisionMaker) {
    add("R04", "Decision-maker unknown", position >= 2 ? "high" : "medium", "No decision-maker is recorded for this deal.", { stage: stageLabel(deal.stage) }, "Identify who approves the purchase.");
  }
  if (deal.budgetAmount === null) {
    add("R05", "Budget not evidenced", position >= 3 ? "high" : "medium", "No customer-confirmed budget is recorded.", { stage: stageLabel(deal.stage) }, "Ask the customer to confirm the budget.");
  }
  if (!deal.customerRequirements) {
    add("R06", "Requirements not captured", position >= 2 ? "high" : "medium", "No customer requirements are recorded.", {}, "Run a discovery or technical session.");
  }
  const slips = history.filter((h) => h.dealId === deal.id && h.field === "expected_close_date" && h.oldValue).length;
  if (slips >= THRESHOLDS.closeDateChanges) {
    add("R07", "Close date keeps moving", "medium", `The expected close date has changed ${slips} times.`, { changes: slips }, "Agree a dated mutual close plan with the customer.");
  }
  if (days(deal.stageEnteredAt, now) >= THRESHOLDS.stalledDays) {
    add("R08", "Deal stage stalled", "medium", `The deal has been in ${stageLabel(deal.stage)} for ${days(deal.stageEnteredAt, now)} days.`,
      { daysInStage: days(deal.stageEnteredAt, now) }, "Review exit criteria and agree what unblocks the next stage.");
  }
  const overdue = activities.filter((a) => a.dealId === deal.id && a.kind === "commitment" && a.dueDate && a.dueDate < today && !a.completedAt);
  if (overdue.length) {
    add("R09", "Unfulfilled commitment", "high", `${overdue.length} commitment${overdue.length > 1 ? "s are" : " is"} past due: “${overdue[0]!.summary}”.`,
      { overdue: overdue.length, oldestDue: overdue.map((a) => a.dueDate!).sort()[0]! }, "Fulfil or renegotiate the commitment.");
  }
  if (!deal.expectedCloseDate && !deal.implementationTimeline) {
    add("R10", "No buying timeline", "medium", "Neither a close date nor an implementation timeline is recorded.", {}, "Ask when the customer needs a decision and delivery.");
  } else if (deal.expectedCloseDate && deal.expectedCloseDate < today) {
    add("R11", "Close date in the past", "high", `The expected close date ${deal.expectedCloseDate} has passed.`, { expectedCloseDate: deal.expectedCloseDate }, "Confirm a realistic close date with the customer.");
  }
  return risks;
}

export const riskScore = (risks: Array<{ severity: Severity }>) => Math.min(100, risks.reduce((n, r) => n + SEVERITY_WEIGHT[r.severity], 0));
export const riskBand = (score: number): Severity | "healthy" => (score >= 60 ? "high" : score >= 30 ? "medium" : score > 0 ? "low" : "healthy");
