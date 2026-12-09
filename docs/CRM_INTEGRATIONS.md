# CRM integrations

| Provider | Status |
|---|---|
| Simulated CRM (records in SalesPilot's database) | Implemented and tested |
| HubSpot, Salesforce, Microsoft Dynamics 365 | **Not implemented.** Draft field mappings only; never run against any account |

A "write" in this release never leaves SalesPilot.

## Adapter architecture

```mermaid
flowchart LR
  H[Human approval service] --> I{{CrmAdapter interface}}
  I --> S[SimulatedCrmAdapter]
  S --> DB[(PostgreSQL)]
  I -. not implemented .-> HS[HubSpot]
  I -. not implemented .-> SF[Salesforce]
  I -. not implemented .-> D[Dynamics 365]
```

## Contract
[`src/lib/crm/adapter.ts`](../src/lib/crm/adapter.ts): read accounts, contacts, deals, activities and history; `validateFields`; `applyChanges({ dealId, proposalId, idempotencyKey, changedBy, changes })`.

A conforming adapter must:
1. Apply an idempotency key at most once.
2. Refuse the whole write if any current value differs from `expectedValue` (`CrmConflictError`).
3. Throw `CrmProviderError` when unsure. The service then reads the record back and reports success only if the values match.
4. Write only the allow-listed fields.

## Field mapping drafts
| SalesPilot field | HubSpot | Salesforce | Dynamics |
|---|---|---|---|
| Budget | custom | custom | `budgetamount` |
| Expected close date | `closedate` | `CloseDate` | `estimatedclosedate` |
| Implementation timeline | custom | custom | custom |
| Decision-maker | custom | custom | custom |
| Next step | `hs_next_step` | `NextStep` | custom |
| Competitor | custom | custom | custom |
| Customer requirements | custom | custom | `customerneed` |
| Pain points | custom | custom | `customerpainpoints` |
| Procurement | custom | custom | custom |
| Deal stage | `dealstage` | `StageName` | `stepname` |

These names are unverified drafts; check them against current vendor documentation.

## Adding a real connector
- Use a free developer or sandbox account, never a paid plan or a production CRM.
- Store OAuth tokens encrypted, server side; request minimum scopes.
- Map stages explicitly, handle provider rate limits, and use the provider's concurrency controls.
- Because there is no shared transaction with an external system, add reconciliation for writes that succeed remotely but are not acknowledged.
- Add contract tests, then test against a sandbox before changing the status shown in the UI.
