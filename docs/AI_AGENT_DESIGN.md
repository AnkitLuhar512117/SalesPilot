# AI agent design

## Principle
Zero trust in model output, least privilege, evidence before belief. The model analyses text. The application authorizes, validates, enforces and executes.

## Agents
| Task | Input | Output | Can write? |
|---|---|---|---|
| Meeting debrief (`debrief-2026-12-04`) | Redacted transcript segments | Summary, objectives, discussion points, facts with quotes, open questions, email draft | No |
| Sales prep (`prep-2026-12-04`) | Redacted CRM facts, notes, documents, each with a source id | Ten cited sections | No |

Both are single, bounded, schema-constrained calls. There is no tool calling, no autonomous loop and no model-to-model delegation. The model has no database handle, no CRM adapter and no route to approval. The approval service is imported only by the human-facing API route, never by the AI or tool modules.

## Control components
| Responsibility | Implementation |
|---|---|
| InputSanitizationService | `guardrails/input-sanitizer.ts` |
| PromptInjectionDetector | `guardrails/injection-detector.ts` |
| SensitiveDataRedactionService | `guardrails/redaction.ts` |
| LLMGateway | `ai/gateway.ts` |
| StructuredOutputValidator | `ai/output-validator.ts` |
| EvidenceVerificationService and ConfidenceAssessmentService | `guardrails/evidence.ts` |
| PolicyEngine | `policy/engine.ts` |
| ToolPermissionRegistry | `tools/registry.ts` |
| HumanApprovalService | `approvals/service.ts` |
| AuditService | `audit/service.ts` |
| RateLimitService | `ratelimit/service.ts` |
| AI governance records | `agent_runs` rows written by `services/workflow.ts` and `intelligence/prep.ts` (no separate service module) |

## Status instead of a confidence score
Each fact and change carries `verified`, `needs_review`, `unknown`, `rejected` or `not_applicable`, with reasons. There is deliberately no overall model confidence number.

## Governance record
Per run: provider, model, prompt version, timestamp, correlation id, input and output tokens, duration, validation outcome, guardrail violations, retries, fallback reason, and the human review outcome. No prompt or transcript text is stored in it. Organization-wide reporting over these rows has no screen yet.

## Changing a prompt or model
1. Edit the prompt and bump its version string.
2. Run `npm test`.
3. With your own key, run each synthetic sample with Groq analysis and compare evidence statuses. No automated evaluation against the live model exists.

## Red-team coverage
Automated: injection phrases in transcripts, flagged segments withheld from the model, fabricated and misattributed quotes, invented numbers, extra fields, invalid JSON, unsafe emails, uncited prep statements. Not covered: adversarial testing against the real model.
