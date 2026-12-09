/**
 * Integration foundation for real CRMs. Field mappings are design drafts that have NOT been tested against
 * any live account. No network calls are made and no adapter here can be selected for write-back.
 */
import type { WritableField } from "../policy/engine";

export interface IntegrationDescriptor {
  provider: "salesforce" | "hubspot" | "dynamics";
  name: string;
  status: "not_implemented";
  authentication: string;
  object: string;
  /** null means the provider has no standard field and a custom property would be required. */
  fieldMap: Record<WritableField, string | null>;
}

export const EXTERNAL_INTEGRATIONS: IntegrationDescriptor[] = [
  {
    provider: "hubspot", name: "HubSpot", status: "not_implemented", authentication: "Private app token or OAuth 2.0", object: "deals",
    fieldMap: { budget_amount: null, expected_close_date: "closedate", implementation_timeline: null, decision_maker: null, next_step: "hs_next_step", competitor: null, customer_requirements: null, pain_points: null, procurement_notes: null, stage_key: "dealstage" },
  },
  {
    provider: "salesforce", name: "Salesforce", status: "not_implemented", authentication: "OAuth 2.0 connected app", object: "Opportunity",
    fieldMap: { budget_amount: null, expected_close_date: "CloseDate", implementation_timeline: null, decision_maker: null, next_step: "NextStep", competitor: null, customer_requirements: null, pain_points: null, procurement_notes: null, stage_key: "StageName" },
  },
  {
    provider: "dynamics", name: "Microsoft Dynamics 365", status: "not_implemented", authentication: "Microsoft Entra ID OAuth 2.0", object: "opportunity",
    fieldMap: { budget_amount: "budgetamount", expected_close_date: "estimatedclosedate", implementation_timeline: null, decision_maker: null, next_step: null, competitor: null, customer_requirements: "customerneed", pain_points: "customerpainpoints", procurement_notes: null, stage_key: "stepname" },
  },
];
