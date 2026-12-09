/** CRM adapter contract. Only the simulated adapter is implemented; nothing here talks to a real CRM. */
import { withTenant } from "../db/client";
import type { WritableField } from "../policy/engine";
import { validateFieldValue } from "../policy/engine";
import { findDeal, listAccounts, listActivities, listContacts, listDeals, listHistory, type Account, type Activity, type Contact, type Deal, type HistoryEntry } from "./repository";

export interface CrmChange {
  field: WritableField;
  expectedValue: string | null;
  newValue: string;
}

export interface ApplyRequest {
  dealId: string;
  proposalId: string;
  idempotencyKey: string;
  changedBy: string;
  changes: CrmChange[];
}

export interface FieldConflict {
  field: string;
  expected: string | null;
  actual: string | null;
}

export class CrmConflictError extends Error {
  constructor(readonly conflicts: FieldConflict[]) {
    super("The CRM record changed since this proposal was created.");
  }
}

export class CrmProviderError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export interface CrmAdapter {
  readonly provider: "simulated" | "salesforce" | "hubspot" | "dynamics";
  readAccounts(): Promise<Account[]>;
  readContacts(): Promise<Contact[]>;
  readDeals(): Promise<Deal[]>;
  readDeal(dealId: string): Promise<Deal | null>;
  readActivities(dealId: string): Promise<Activity[]>;
  readDealHistory(dealId: string): Promise<HistoryEntry[]>;
  validateFields(changes: CrmChange[]): string[];
  applyChanges(request: ApplyRequest): Promise<{ reference: string }>;
}

export abstract class BaseAdapter {
  validateFields(changes: CrmChange[]): string[] {
    return changes.flatMap((c) => validateFieldValue(c.field, c.newValue));
  }
}

export interface TenantReads {
  readAccounts(): Promise<Account[]>;
}

export function tenantReads(organizationId: string) {
  return {
    readAccounts: () => withTenant(organizationId, (q) => listAccounts(q)),
    readContacts: () => withTenant(organizationId, (q) => listContacts(q)),
    readDeals: () => withTenant(organizationId, (q) => listDeals(q)),
    readDeal: (id: string) => withTenant(organizationId, (q) => findDeal(q, id)),
    readActivities: (id: string) => withTenant(organizationId, (q) => listActivities(q, id)),
    readDealHistory: (id: string) => withTenant(organizationId, (q) => listHistory(q, id)),
  };
}
