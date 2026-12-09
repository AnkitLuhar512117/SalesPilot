/** Simulated CRM: records live in this application's database. Writes never leave SalesPilot. */
import { sha256 } from "../crypto";
import { withTenant } from "../db/client";
import { currentValue } from "../proposals/generate";
import { parseBudgetValue, WRITABLE_FIELDS } from "../policy/engine";
import { BaseAdapter, CrmConflictError, CrmProviderError, tenantReads, type ApplyRequest, type CrmAdapter } from "./adapter";
import { findDeal } from "./repository";

export class SimulatedCrmAdapter extends BaseAdapter implements CrmAdapter {
  readonly provider = "simulated" as const;
  readAccounts;
  readContacts;
  readDeals;
  readDeal;
  readActivities;
  readDealHistory;

  constructor(private readonly organizationId: string) {
    super();
    const reads = tenantReads(organizationId);
    this.readAccounts = reads.readAccounts;
    this.readContacts = reads.readContacts;
    this.readDeals = reads.readDeals;
    this.readDeal = reads.readDeal;
    this.readActivities = reads.readActivities;
    this.readDealHistory = reads.readDealHistory;
  }

  async applyChanges(request: ApplyRequest): Promise<{ reference: string }> {
    const invalid = this.validateFields(request.changes);
    if (invalid.length) throw new CrmProviderError("invalid_field", invalid.join(" "));
    const reference = `SIM-${sha256(request.idempotencyKey).slice(0, 12).toUpperCase()}`;
    const source = `simulated-crm:${reference}`;

    return withTenant(this.organizationId, async (q) => {
      const deal = await findDeal(q, request.dealId, true);
      if (!deal) throw new CrmProviderError("deal_not_found", "The deal no longer exists in the CRM.");
      // Idempotency: the same operation is acknowledged again without writing twice.
      if ((await q.query("SELECT 1 FROM deal_history WHERE source = $1 LIMIT 1", [source])).length) return { reference };

      const conflicts = request.changes
        .filter((c) => currentValue(deal, c.field) !== c.expectedValue)
        .map((c) => ({ field: c.field, expected: c.expectedValue, actual: currentValue(deal, c.field) }));
      if (conflicts.length) throw new CrmConflictError(conflicts);

      const sets: string[] = [];
      const params: unknown[] = [request.dealId];
      const set = (column: string, value: unknown) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      for (const change of request.changes) {
        if (change.field === "budget_amount") {
          const budget = parseBudgetValue(change.newValue)!;
          set("budget_amount", budget.amount);
          set("budget_currency", budget.currency);
        } else {
          // Column names come from the fixed allow-list, never from input.
          set(WRITABLE_FIELDS[change.field].column, change.newValue);
          if (change.field === "stage_key") sets.push("stage_entered_at = now()");
        }
        await q.query(
          `INSERT INTO deal_history (organization_id, deal_id, field, old_value, new_value, source, proposal_id, changed_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [this.organizationId, request.dealId, change.field, change.expectedValue, change.newValue, source, request.proposalId, request.changedBy],
        );
      }
      await q.query(`UPDATE deals SET ${sets.join(", ")}, version = version + 1, updated_at = now() WHERE id = $1`, params);
      return { reference };
    });
  }
}
