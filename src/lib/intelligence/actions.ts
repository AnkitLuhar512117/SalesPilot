/** Deterministic next-best-action rules. Every recommendation carries the reason it exists. */
import type { DealSnapshot } from "../domain/types";
import type { RiskSignal } from "./risk";

export interface NextAction {
  ruleId: string;
  title: string;
  rationale: string;
  priority: number;
}

const PROPOSAL_SILENCE_DAYS = 7;

export function nextBestActions(deal: DealSnapshot, risks: RiskSignal[], now = new Date()): NextAction[] {
  if (deal.stage.startsWith("closed")) return [];
  const has = (id: string) => risks.find((r) => r.ruleId === id);
  const actions: NextAction[] = [];
  const add = (ruleId: string, priority: number, title: string, rationale: string) => actions.push({ ruleId, priority, title, rationale });

  const overdue = has("R09") ?? has("R03");
  if (overdue) add("A01", 1, "Contact the customer about the overdue item", overdue.explanation);
  if (deal.proposalSentAt) {
    const silent = new Date(deal.proposalSentAt);
    const responded = deal.lastCustomerActivityAt && new Date(deal.lastCustomerActivityAt) > silent;
    const age = Math.floor((now.getTime() - silent.getTime()) / 86_400_000);
    if (!responded && age >= PROPOSAL_SILENCE_DAYS) add("A02", 1, "Schedule a proposal follow-up", `A proposal was sent ${age} days ago with no recorded customer response.`);
  }
  if (!deal.decisionMaker) add("A03", 2, "Identify stakeholders and the decision-maker", "No decision-maker is recorded, so approval risk cannot be assessed.");
  if (deal.budgetAmount === null) add("A04", 2, "Confirm the budget", "There is no customer-verified budget on the record.");
  if (deal.stage === "discovery" && (!deal.painPoints || !deal.customerRequirements))
    add("A05", 3, "Arrange a discovery session", "Discovery exit criteria need verified pain points and requirements.");
  if (deal.stage !== "discovery" && !deal.customerRequirements)
    add("A06", 3, "Schedule a technical workshop", "The deal has advanced without recorded technical requirements.");
  const idle = has("R01");
  if (idle) add("A07", 2, "Re-engage the customer", idle.explanation);
  if (has("R02")) add("A08", 4, "Book the next meeting", "Deals without a scheduled next step tend to lose momentum.");
  return actions.sort((a, b) => a.priority - b.priority || a.ruleId.localeCompare(b.ruleId));
}
