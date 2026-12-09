# Transcript-to-CRM workflow

```mermaid
sequenceDiagram
  actor U as User
  participant A as API
  participant W as Workflow
  participant M as Groq or rules-only reader
  participant V as Evidence and policy
  participant DB as Database
  U->>A: POST /debrief
  A->>W: validated input
  W->>W: parse, sanitise, assign speaker sides, scan for injection
  W->>DB: same transcript already processed?
  alt replay
    W-->>U: existing meeting and proposal
  else new
    W->>M: redacted segments
    M-->>W: facts with quotes
    W->>V: verify quotes, attribution, numbers
    V-->>W: statuses and reasons
    W->>V: build proposal
    W->>DB: store everything in one transaction, with audit events
    W-->>U: meeting and pending proposal
  end
```

## Approval and write-back

```mermaid
stateDiagram-v2
  [*] --> pending: proposal created
  pending --> pending: edit (new revision, old codes useless)
  pending --> rejected: manager rejects
  pending --> conflict: CRM value changed underneath
  pending --> applying: code and confirmation accepted, revalidated
  applying --> applied: written and read back
  applying --> failed: not confirmed
  applying --> conflict: adapter reports conflict
  failed --> applying: new code, retry
  applied --> [*]
  rejected --> [*]
  conflict --> [*]
```

| Step | Checks |
|---|---|
| Request code | Authenticated, member, `proposal.approve`, proposal actionable and unexpired, no policy violations |
| Approve | Explicit `confirm: true`, code correct, under 30 minutes, at most 5 attempts, bound to this user, revision and content hash, single use |
| Before writing | Current CRM values still match; evidence re-verified from stored segments; policy re-evaluated |
| Write | Idempotency key `proposalId:rN`; allow-listed columns only |
| After writing | Record read back; success is reported only if values match |

A proposal expires after 14 days. An `applying` proposal left over from a crash becomes actionable again after 2 minutes.

## How proposals are built
| Field | Source category | Note |
|---|---|---|
| Budget | budget | Amount parsed from the quote |
| Expected close date | timeline | Date parsed from the quote; warns when it is a delivery date or day or year is assumed |
| Implementation timeline | timeline | Quote with delivery language |
| Decision-maker | decision_maker | Name, self-identification, or role marked "individual not named" |
| Competitor | competitor | Name must appear in the quote |
| Next step, procurement | next_step, procurement | Latest usable quote |
| Requirements, pain points | requirement, pain_point | Verified quotes appended to existing text |
| Stage | exit criteria | Only the next stage |

Conflicting candidates are flagged and block approval until a person edits or excludes the field.

## Stage exit criteria
| From | Needs |
|---|---|
| Discovery | Verified pain point and requirement |
| Qualification | Budget confirmed, decision-maker identified, customer proposal request |
| Proposal | Customer negotiating terms |
| Negotiation | Customer-originated signed-contract statement, or a verified signed-contract artifact |

Closing as lost is not supported through proposals.

## Human edits
An edited value is marked `needs_review`, attributed to the editor, format-validated, and is a human decision: it does not need to match the transcript. Stage rules still apply to edited stages.
