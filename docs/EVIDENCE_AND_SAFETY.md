# Evidence and safety

## Verification

```mermaid
flowchart TD
  F[Extracted fact] --> S{Cited segment exists?}
  S -->|no| R[Rejected]
  S -->|yes| Q{Quote is an exact substring of that segment?}
  Q -->|no| R
  Q -->|yes| L{At least two words and segment not flagged?}
  L -->|no| R
  L -->|yes| O{Speaker side allowed for this category?}
  O -->|vendor for a customer-only fact| R
  O -->|unknown or unconfirmed| N[Needs review]
  O -->|yes| H{Numbers in statement and value are in the quote?}
  H -->|no| R
  H -->|yes| G{Hedged, negated or marked ambiguous?}
  G -->|yes| N
  G -->|no| V[Verified]
```

A fact keeps its worst status. Exact matching tolerates only whitespace and typographic quote differences, preserves case and wording, and will not match inside a word. Speaker, side and timestamp always come from the stored segment, never from the model.

## Category rules
| Rule | Categories |
|---|---|
| Customer only (vendor speaker rejected, unknown speaker needs review) | budget, requirement, pain_point, objection, customer_commitment, buying_intent, proposal_request, signed_contract |
| Customer preferred (otherwise needs review) | timeline, procurement, decision_maker, negotiation, competitor, stakeholder |
| Customer speaker rejected | vendor_commitment |

`signed_contract` additionally needs wording that states a signature has happened; "we will sign" or a question does not count.

## Narrative text
Summaries, discussion points and emails are not evidence and never feed the CRM. They are removed or replaced if they contain a credential, instruction-like content or numbers absent from the transcript; emails also if they claim a system update, make a guarantee or apply pressure. **Their meaning is not otherwise verified.** A summary can be wrong in words, so review it before relying on it.

## Sensitive numbers in CRM values
Text-based fields (next step, procurement notes, implementation timeline, requirements, pain points) store the customer's quote. Before a proposal is built, a card number, API key, database address or ID number in it is cut to its last 4 characters (`Bill it to card •••• 1111`), the change is marked **needs review**, and a warning says what was shortened. Amounts, dates, order numbers, email addresses and phone numbers are left as they are. The quote shown as evidence is not shortened, so the reviewer can still check it against the transcript.

## Prompt injection
Seven heuristic rules (PI01–PI07) cover instruction overrides, secret probing, chat-template spoofing, role reassignment, approval bypass, instructions addressed to an AI, and code or database commands. A flagged segment is shown to the user, withheld from the model, and cannot support any fact.

Detection is not a guarantee. The structural protections hold even when it misses: the model cannot write, output must match the schema, quotes must exist, policy is deterministic, and a person must approve.

## What can still go wrong
| Failure | Mitigation |
|---|---|
| A real quote is classified in the wrong category | Reviewer sees the quote beside the change |
| Sarcasm or context reverses the meaning of a quote | Human review |
| A speaker side is set wrongly by the user | Overrides are counted in the audit event; the evidence shows the side |
| The deterministic engine misses or mislabels sentences | It is labelled; it is a keyword matcher |
| An approver confirms without reading | Confirmation code and explicit checkbox add friction only |
