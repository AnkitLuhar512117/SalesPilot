# Testing strategy

| Layer | Tool | Covers |
|---|---|---|
| Unit | Vitest | Quote verification, parsers, policy, injection, redaction, output validation, risk rules |
| Integration | Vitest with embedded PGlite | Workflow, replay, approval lifecycle, conflicts, tenant isolation, audit, migrations as a non-superuser |
| AI gateway | Vitest with a fake `fetch` | Strict schema, retries, 429 cooldown, timeouts, truncation, fallback labelling |
| API | Vitest calling the dispatcher | Cookies, CSRF, authorization, cross-tenant access, validation, uploads, rate limits |
| Files | Vitest | All nine formats, including generated DOCX and PDF; zip bomb and mislabelled files |
| Browser | Playwright | Demo journey to audited write, role denial, conflict block, adversarial transcript, replay, upload rejection, 375 px layout |

## Principles
- Safety rules are tested as rejections: show that the wrong thing cannot happen.
- No test calls a real provider; `vitest.config.ts` blanks `GROQ_API_KEY`.
- Report only results that were actually produced; see [TEST_REPORT.md](TEST_REPORT.md).

## Running
```powershell
npm run verify
```
```powershell
npm run test:e2e
```

Set `E2E_SCREENSHOTS=1` to refresh `docs/screenshots`.

## Not covered
Live Groq calls and model quality; a real server database; a deployed environment; load and performance; formal accessibility checks; browsers other than Edge (Chromium); coverage measurement; real CRM adapters; security testing by a third party. There is no CI workflow yet.
