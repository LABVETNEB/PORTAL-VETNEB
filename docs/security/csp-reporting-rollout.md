# CSP reporting rollout — Portal VETNEB

## 1. Scope

This document is documentation-only. It does not add schema, routes,
migrations, dependencies, middleware, layout changes or runtime behavior.
It records the operative state of CSP reporting as of PRs #748–#756 and
the conditions required before any future promotion to enforcement.

## 2. Current state

PR-SEC-15c enforces the policy. Sections that describe `Content-Security-Policy-Report-Only`
record the earlier observation phase; section 9 keeps the pre-enforcement checklist as it was.

| Attribute | Value |
|---|---|
| CSP mode | `Content-Security-Policy` (enforced, PR-SEC-15c) |
| Report sink | `/api/security/csp-report` |
| `report-uri` | always present (same-origin fallback, browser-compatible) |
| `report-to` | only when `NEXT_PUBLIC_SITE_URL` resolves to a trusted canonical HTTPS origin |
| `Reporting-Endpoints` | only when `NEXT_PUBLIC_SITE_URL` resolves to a trusted canonical HTTPS origin |
| HSTS preload | **absent — intentional** |
| Nonce por solicitud | en `script-src` de cada documento, desde `frontend/src/proxy.ts` (PR-SEC-15b) |
| `'unsafe-inline'` | retenido: estilos, y scripts de documentos con la política estática sin nonce |
| `'unsafe-eval'` | sólo en desarrollo |

Production telemetry (PR-SEC-15a): the sink emits aggregate single-line JSON events via `console.warn` (`event`, `directive`, `disposition`, `blockedOrigin`). Each distinct `csp-violation` is logged once per 10-minute window and process, up to 32 lines. If anything was left out, the window ends with one `csp-violations-suppressed` event: `repeated` counts copies of a violation already shown; `dropped` counts reports that were not shown because the window was full, so `dropped > 0` means the log is incomplete for that window. A request body over 16 KB is still rejected with 413 and logs nothing. It never includes the document URL or path, query, fragment, source file, script sample or raw body. Development keeps the sanitized detailed warning.

A violation now blocks the resource in the browser and is still reported to the sink.

## 3. Headers emitted per environment

### Without `NEXT_PUBLIC_SITE_URL` (or with an unsafe value)

```
Content-Security-Policy-Report-Only: default-src 'self'; ...; report-uri /api/security/csp-report
```

`report-to` and `Reporting-Endpoints` are **not emitted**.

### With a trusted canonical `NEXT_PUBLIC_SITE_URL` (e.g. `https://portal.vetneb.com`)

```
Reporting-Endpoints: csp-endpoint="https://portal.vetneb.com/api/security/csp-report"
Content-Security-Policy-Report-Only: default-src 'self'; ...; report-uri /api/security/csp-report; report-to csp-endpoint
```

Both `report-uri` and `report-to` are emitted so older browsers (report-uri)
and modern browsers (Reporting API v1 via report-to) are covered.

## 4. What makes a canonical trusted origin

`NEXT_PUBLIC_SITE_URL` is accepted only if all of the following hold:

- Protocol is `https:`.
- Hostname is non-empty and not a loopback address (`localhost`, `127.*`, `0.0.0.0`, `::1`).
- No credentials (`user:pass@`).
- Path is `/` or empty (no path, query, or fragment beyond the root).

Any value that fails validation silently falls back to report-uri-only mode.
No error is thrown. No Reporting-Endpoints header is emitted.

Source: `frontend/src/lib/security/csp-policy.ts` → `resolveCanonicalReportingOrigin()`.

## 5. Relevant env variable

| Variable | Required | Effect |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | No | When set to a canonical HTTPS root origin, enables `report-to` and `Reporting-Endpoints`. Omitting or setting an unsafe value keeps report-uri-only mode. |

Do not set `NEXT_PUBLIC_SITE_URL` to a local or development URL. The guard
will reject it and the behavior is identical to the unset case.

## 6. Intentional absences

### No enforcing `Content-Security-Policy`

The `Content-Security-Policy` (enforcing) header is not emitted.
Report-Only mode is the deliberate first step: collect data, validate
no legitimate resources are blocked, then promote to enforcement in a
dedicated PR with evidence.

### No HSTS preload

`Strict-Transport-Security` uses `max-age=63072000; includeSubDomains`
(production-only). The `preload` directive is absent. HSTS preload
submission requires a separate explicit decision with domain-level commitment.

### No nonce runtime global

The CSP builder supports nonce injection (`buildReportOnlyCsp({ nonce })`)
but no runtime nonce is generated globally. Activating a nonce requires a
dedicated middleware change, per-request nonce generation, and propagation
to all inline scripts and styles — a separate PR.

## 7. Source of truth

| Concern | File |
|---|---|
| CSP policy builder | `frontend/src/lib/security/csp-policy.ts` |
| Security header assembly | `frontend/next.config.ts` → `buildSecurityHeaders()` |
| CSP report endpoint | `frontend/src/app/api/security/csp-report/route.ts` |
| Smoke contract | `test/frontend-csp-report-uri-contract.test.ts` (tests 13–15) |
| Builder contract | `test/frontend-csp-policy-builder-contract.test.ts` |
| Payload contract | `test/frontend-csp-report-endpoint-contract.test.ts` |
| Production path invariants | `test/architecture/security/security-production-invariants.test.ts` |

## 8. Local validation

Run from `C:\PORTAL-VETNEB` (Terminal 1):

```powershell
pnpm security:public-surface   # must output: PASS security/public-surface
pnpm test                      # must not introduce new failures
pnpm build
pnpm -C frontend typecheck
```

The smoke contract tests (`smoke(no siteUrl)`, `smoke(secure siteUrl)`,
`smoke(insecure siteUrl)`) in `test/frontend-csp-report-uri-contract.test.ts`
cover the three `NEXT_PUBLIC_SITE_URL` scenarios without booting Next.js.

## 9. Pre-enforcement readiness — expected signals before promoting to enforcement

**This PR does not activate enforcement.** `Content-Security-Policy-Report-Only` remains
the only CSP mode active. Promoting to enforcement requires a dedicated PR with evidence
from violation analysis — it must not be done unilaterally. All items in this
pre-enforcement checklist must be satisfied before that PR is opened.

Do not open a `Content-Security-Policy` enforcement PR until all of the
following conditions are met:

- [ ] Report-Only has been active in production for a minimum observed period (recommended: ≥ 2 weeks).
- [ ] CSP violation reports collected at `/api/security/csp-report` show no violations from legitimate first-party resources and zero unexplained violations remain.
- [ ] Decision on `unsafe-inline` and `unsafe-eval` is explicit and documented in the enforcement PR: either eliminated (preferred) or retained with a justified nonce/hash strategy. Currently both are present in `script-src` and `style-src` as a temporary measure (see `#747`).
- [ ] All legitimate inline scripts and styles are either removed or covered by a nonce or hash (requires nonce PR first).
- [ ] `frame-src` and `connect-src` allowlists are confirmed accurate for all production integrations. Google Maps iframes (Footer and public pages) are covered by `frame-src https://www.google.com https://maps.google.com` — confirm no new iframe sources were added.
- [ ] External navigation via `PublicExternalControl` has been validated: no bare `<a>` tags reintroduced (covered by `Footer uses PublicExternalControl for external navigation` in `test/frontend-next-config-security-headers.test.ts`).
- [ ] SSG public pages (static-export paths such as `/sitemap.ts`, `/robots.ts`, and service landing pages) have been validated: all external resources referenced in statically generated HTML comply with CSP directives.
- [ ] A rollback plan for the enforcement PR is documented and tested (see Section 10).
- [ ] `pnpm security:public-surface` passes.
- [ ] All CSP contract tests pass.
- [ ] Explicit approval to activate `Content-Security-Policy` (enforcing) is documented in the enforcement PR description — do not open the enforcement PR without this sign-off.

Promoting to enforcement while violations from legitimate resources exist
will break the application for real users. Report-Only + violation analysis
is the mandatory gate.

## 10. Rollback

### Disable `report-to` / `Reporting-Endpoints` without losing `report-uri`

Unset or clear `NEXT_PUBLIC_SITE_URL` in the production environment.
The guard will reject the empty/unsafe value and fall back to report-uri-only
mode automatically. No code change is required.

### Return to Report-Only

Revert the PR-SEC-15c commit and redeploy. The header name goes back to
`Content-Security-Policy-Report-Only`; reporting stays the same. There is no data to migrate.

### Disable the report endpoint

Remove or guard `frontend/src/app/api/security/csp-report/route.ts`.
Reports sent by browsers will receive 404 (browsers ignore report delivery
failures). No user-facing impact.

## 11. Out of scope for this document

- Enabling `Content-Security-Policy` enforcement (separate PR, after evidence).
- Activating nonce runtime global (separate PR).
- Adding HSTS preload (separate explicit decision).
- Configuring CSP violation alert thresholds or per-client rate limits on the report endpoint.
- Defining report retention policy.
- Any migration, schema, dependency, UI, or auth change.

## 12. Inline/eval blocker audit

Before opening a `Content-Security-Policy` enforcement PR, run the inline blocker audit
to confirm the frontend source is free of patterns that require `'unsafe-inline'` or
`'unsafe-eval'`.

### How to run

```powershell
node --experimental-strip-types --experimental-specifier-resolution=node `
     --test test/frontend-csp-inline-blockers-contract.test.ts
```

Or as part of the full test suite:

```powershell
pnpm test
```

### What is audited

| Pattern | CSP impact | Current status |
|---|---|---|
| `eval()` | Requires `'unsafe-eval'` in `script-src` | **0 occurrences** ✓ |
| `new Function()` | Requires `'unsafe-eval'` in `script-src` | **0 occurrences** ✓ |
| Inline event handler strings (`onclick="..."`) | Requires `'unsafe-inline'` | **0 occurrences** ✓ |
| Bare `<script>` (no `type="application/ld+json"`) | Requires `'unsafe-inline'` or nonce | **0 occurrences** ✓ (all 7 `<script>` tags are JSON-LD) |
| `dangerouslySetInnerHTML` without JSON-LD guard | Requires `'unsafe-inline'` or nonce | **0 violations** ✓ (7 uses, all JSON-LD guarded) |

### Interpreting results

A **PASS** means the frontend source is free of the audited blockers.

A **FAIL** means the failing pattern must be resolved before enforcement:
- `eval()` / `new Function()` → refactor to avoid dynamic code evaluation.
- Inline event handler string → migrate to React synthetic event prop.
- Bare `<script>` → add `type="application/ld+json"` or move to `next/script` with strategy.
- `dangerouslySetInnerHTML` without JSON-LD guard → refactor or add a nonce PR first.

Note: `'unsafe-inline'` and `'unsafe-eval'` remain in the current Report-Only CSP (see `#747`).
Removing them requires resolving the above patterns AND a nonce strategy PR. See Section 9.
