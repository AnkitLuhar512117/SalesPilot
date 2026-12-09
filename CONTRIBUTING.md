# Contributing

## Setup
`npm install`, then `npm run dev`. Before proposing a change run `npm run verify`; for UI or workflow changes also run `npm run test:e2e`.

## Rules that must not be weakened
- Analysis code never writes deal records.
- Only the human approval service executes a proposal; AI and tool modules must not import it.
- Every tenant query goes through `withTenant`. Every new tenant table needs `organization_id`, forced row-level security, a policy and composite foreign keys.
- Model output is validated strictly and verified against evidence.
- Demo output stays labelled.
- Never log or commit secrets or transcript content.
- No paid service, and no AI provider other than Groq.

## Changes
- Add or update tests, especially a test showing the unsafe case is refused.
- Add database changes as a new numbered file in `db/migrations`; do not edit applied ones.
- Bump the prompt version when a prompt changes.
- Update the documents your change affects, including [known limitations](docs/KNOWN_LIMITATIONS.md). Claim only what you verified.

## Security issues
Report privately to the repository owner.
