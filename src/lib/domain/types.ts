export type SpeakerSide = "customer" | "vendor" | "unknown";

export interface Segment {
  seq: number;
  speaker: string | null;
  /** The label written after the name, e.g. "CFO" in "Suresh Iyer (CFO):". */
  role?: string | null;
  side: SpeakerSide;
  timestamp: string | null;
  text: string;
  injectionFlagged?: boolean;
}

export type EvidenceStatus = "verified" | "needs_review" | "unknown" | "rejected" | "not_applicable";

export const FACT_CATEGORIES = [
  "budget",
  "timeline",
  "decision_maker",
  "stakeholder",
  "requirement",
  "pain_point",
  "objection",
  "competitor",
  "customer_commitment",
  "vendor_commitment",
  "buying_intent",
  "procurement",
  "risk",
  "opportunity",
  "next_step",
  "proposal_request",
  "negotiation",
  "signed_contract",
] as const;
export type FactCategory = (typeof FACT_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<FactCategory, string> = {
  budget: "Budget",
  timeline: "Timeline",
  decision_maker: "Decision-maker",
  stakeholder: "Stakeholder",
  requirement: "Requirement",
  pain_point: "Pain point",
  objection: "Objection",
  competitor: "Competitor",
  customer_commitment: "Customer commitment",
  vendor_commitment: "Our commitment",
  buying_intent: "Buying intent",
  procurement: "Procurement",
  risk: "Risk",
  opportunity: "Opportunity",
  next_step: "Next step",
  proposal_request: "Proposal request",
  negotiation: "Negotiation",
  signed_contract: "Signed contract",
};

export interface ExtractedFact {
  category: FactCategory;
  statement: string;
  value: string | null;
  quote: string;
  segment_id: string;
  certainty: "explicit" | "ambiguous";
}

export interface VerifiedFact {
  ref: string;
  category: FactCategory;
  statement: string;
  value: string | null;
  quote: string;
  segmentSeq: number | null;
  speaker: string | null;
  speakerSide: SpeakerSide;
  timestamp: string | null;
  status: EvidenceStatus;
  reasons: string[];
}

export type Role = "rep" | "manager" | "leadership" | "admin";
export type Engine = "groq" | "demo";

export const ENGINE_LABEL: Record<Engine, string> = {
  groq: "SalesPilot AI",
  demo: "Rules engine",
};

export interface DealSnapshot {
  id: string;
  accountId: string;
  name: string;
  stage: string;
  amount: number | null;
  /** The currency of `amount`. Optional so hand-built snapshots in tests need not set it. */
  amountCurrency?: string | null;
  budgetAmount: number | null;
  budgetCurrency: string | null;
  expectedCloseDate: string | null;
  implementationTimeline: string | null;
  decisionMaker: string | null;
  nextStep: string | null;
  nextStepDue: string | null;
  nextMeetingAt: string | null;
  competitor: string | null;
  customerRequirements: string | null;
  painPoints: string | null;
  procurementNotes: string | null;
  proposalSentAt: string | null;
  stageEnteredAt: string;
  lastCustomerActivityAt: string | null;
  version: number;
}
