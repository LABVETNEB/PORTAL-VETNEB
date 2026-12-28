import test from "node:test";
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  CURRENT_COHORTS,
  DOMAINS,
  E2E_COHORT_SPECS,
  E2E_CURRENT_COHORT_SPECS,
  E2E_MANUAL_ONLY_SPECS,
  E2E_SUITE_CATALOG,
  EXECUTION_COHORTS,
  LAYERS,
  PLATFORMS,
  type E2eCatalogEntry,
  type E2eCurrentCohort,
  type E2eExecutionCohort,
  type E2eLayer,
} from "../../frontend/e2e/suites/catalog.ts";
import { readSourceFile, listSourceFiles } from "../helpers/tracked-source-files.ts";

const TEST_FILE = fileURLToPath(import.meta.url);
const REPO_ROOT = resolve(dirname(TEST_FILE), "..", "..");
process.chdir(REPO_ROOT);

// +1: GLOBAL-SEARCH-2 record search (platform/app-shell/dashboard-global-search.spec.ts).
const EXPECTED_WORKSPACE_SPEC_COUNT = 137;
const EXPECTED_CATALOG_SPEC_COUNT = 137;
const EXPECTED_MANUAL_ONLY_SPEC_COUNT = 0;
const EXPECTED_DOMAIN_COUNTS = new Map([
  // +1: C04 Clínicas admin column sort (admin-clinics-column-sort.spec.ts).
  // +1: C17 Informes administrativos pilot.
  // +1: C18 admin batch 1 (Tokens, Clínicas, Auditoría).
  // +1: C19 admin batch 2 (Usuarios, Sesiones, Intentos fallidos).
  // +1: C20 admin batch 3 (Precios, Mantenimiento, Estado, Resumen).
  // +1: SEC-13 second factor and account disable UI (admin/users/admin-mfa-account-lifecycle.spec.ts).
  ["admin", 25],
  // +1: CMP-12 cross-role runtime parity contract
  // (clinic-mobile-admin-parity-contract.spec.ts, RC-017 closure).
  // +1: CLINIC-DT clinic desktop/tablet space contract
  // (dashboard-clinic-desktop-tablet-space.spec.ts).
  // +1: C21 clinic reports batch 1 (clinic/reports/clinic-c21-reports-batch-1.spec.ts).
  // +1: C22 clinic batch 2 (clinic/shell/clinic-c22-batch-2.spec.ts).
  ["clinic", 29],
  // +1: public professional dynamic detail E2E (public-professional-detail.spec.ts).
  // +1: served PWA surface E2E (public-pwa-served-surface.spec.ts), the
  // HTTP/browser half of the LIMPIEZA E2E §6.2 PWA residual.
  // +1: A1-5 served document cache policy (public-document-cache-policy.spec.ts).
  // +1: public page weight (public/performance/public-page-weight.spec.ts).
  ["public", 12],
  ["particular", 3],
  // +1: PR-TRUNC detail text integrity (platform/app-shell), routed to
  // visual-contract like the other app-shell contracts (AGENTS.md §7).
  // +3: E2E-GLOBAL-03 simulated auth boundary specs (platform/auth):
  // dashboard-admin-boundary-cross-role, dashboard-session-boundary-unauthorized,
  // session-boundary-forbidden-role (LIMPIEZA E2E P0-1/R-01/B-3).
  // +1: DASHBOARD_GLOBAL_LIVE_SYNC live module navigation contract
  // (platform/app-shell), routed to visual-contract like its app-shell siblings.
  // +1: DASHBOARD_REAL_POINTER_NAVIGATION real-click module navigation contract
  // (platform/app-shell), routed to visual-contract like its app-shell siblings.
  // +1: PR-NAV-01 NAVIGATION_TRUNCATED_STREAM_RECOVERY error-boundary contract
  // (platform/app-shell), routed to visual-contract like its app-shell siblings.
  // +1: A1-7 failed page request recovery contract (platform/app-shell),
  // routed to visual-contract like its app-shell siblings.
  // +1: PR-NAV-03 DASHBOARD_NAVIGATION_FSM_ADMIN navigation machine contract
  // (platform/app-shell), routed to visual-contract like its app-shell siblings.
  // +1: PR-NAV-04 DASHBOARD_NAVIGATION_FSM_CLINIC navigation machine contract
  // (platform/app-shell), routed to visual-contract like its app-shell siblings.
  // +1: PR-NAV-06 DASHBOARD_NAVIGATION_FSM_FAILURE_MATRIX failure and concurrency
  // matrix (platform/app-shell), routed to visual-contract like its app-shell siblings.
  // +1: G11 axe matrix 21 x 2 x 2 (platform/accessibility/dashboard-g11-axe-matrix.spec.ts).
  // +1: GLOBAL-SEARCH-2 record search (platform/app-shell), routed to
  // visual-contract like its app-shell siblings.
  ["platform", 32],
  // +1: B10 clinic app-shell unification, the runtime half of the shared
  // ClinicDashboardShell contract.
  // +1: B11 canonical WorkspaceHeader, the runtime half of the shared
  // DashboardModuleWorkspace header contract.
  // +1: E2E-GLOBAL-09 P2 follow-up, responsive cold-load sentinel
  // (dashboard-responsive-cold-load-sentinel.spec.ts).
  // -1: E2E-GLOBAL-10 removed regression/evidence/remove-home-unified-workspace-
  // screenshots.spec.ts (LIMPIEZA E2E P2-4/R-16): 10 tests, zero assertions,
  // writing screenshots into the output dir the runner wipes on every start.
  // +1: C11 active filter chips and overflow (dashboard-c11-filter-chips.spec.ts).
  // +1: C12 controlled advanced filter sheet (dashboard-c12-advanced-filter-sheet.spec.ts).
  // +1: C13 details pane primitives (dashboard-c13-details-pane.spec.ts).
  // +1: C23a responsive shell over 13 viewports (dashboard-c23-responsive-integral.spec.ts).
  // +1: C24 list/grid alternation (dashboard-c24-list-grid-toggle.spec.ts).
  // +1: PR-DRV-03 forced-colors overlay focus (dashboard-drv03-forced-colors-overlay-focus.spec.ts).
  // +1: PR-DRV-02 skip to content (dashboard-drv02-skip-to-content.spec.ts).
  // +1: DRV V1 Google Drive fidelity probe (evidence/dashboard-drv-v1-drive-fidelity-probe.spec.ts).
  // +2: DRV V7 menu/tooltip hard contracts and DRV V7 overlay fidelity probe (evidence/).
  // +2: DRV V8 container-columns contract and DRV V8 column probe (evidence/).
  ["regression", 36],
]);
// E2E-GLOBAL-04: what each spec really traverses. No spec reaches Fastify or
// Postgres today, so "integration" has no members; reclassifying any entry
// must move these numbers explicitly.
const EXPECTED_LAYER_COUNTS = new Map<E2eLayer, number>([
  // +1: public professional dynamic detail E2E (route-stubbed detail endpoint).
  // +1: C04 Clínicas admin column sort (route-stubbed server sort contract).
  // +1: CLINIC-DT space contract (route-stubbed profile and particular tokens).
  // +1: PR-NAV-01 truncated stream recovery (route.fulfill of a cut router payload).
  // +1: PR-NAV-03 admin navigation machine (route.fulfill of a cut router payload).
  // +1: PR-NAV-04 clinic navigation machine (route.fulfill of a cut router payload).
  // +1: PR-NAV-06 navigation failure matrix (route.fulfill of 500/524 answers and
  // of a cut router payload, through helpers/router-payload-gates).
  // +1: C19 admin batch 2 fulfills the sessions and failed-login windows.
  // +1: C20 admin batch 3 fulfills the pricing, schema-health and dry-run reads.
  // +1: C22 clinic batch 2 fulfills the clinic particular-tokens window.
  // +1: C24 fulfills GET /api/admin/clinics with the C04 server contract.
  // +1: PR-DRV-03 fulfills GET /api/admin/clinics and the signed viewer URL with synthetic data.
  // +1: G11 fulfills the A02 surface stubs and the clinic particular-tokens window.
  // +1: GLOBAL-SEARCH-2 fulfills GET /api/search and /api/admin/search with a
  // spec-local model of the GLOBAL-SEARCH-1 contract (client component).
  // +1: SEC-13 second factor and account disable UI (admin/users/admin-mfa-account-lifecycle.spec.ts).
  ["mocked", 53],
  // -1: E2E-GLOBAL-10 removed the assertion-free evidence generator (R-16);
  // +1 fixture / -1 mocked: §23 remediation moved dashboard keyboard a11y
  // off browser response stubs and onto the shared populated fixture.
  // +1 fixture / -1 mocked: R-02 remediation moved the admin tokens toolbar
  // off particular-tokens/users-roles response stubs and onto that fixture.
  // +1: served PWA surface E2E. It fabricates nothing: /offline, the manifest
  // and sw.js are served by the real Next.js app under test.
  // +1: DASHBOARD_GLOBAL_LIVE_SYNC. It fabricates nothing: held router payloads
  // are continued to the fixture API.
  // +1: DASHBOARD_REAL_POINTER_NAVIGATION. It fabricates nothing: held router
  // payloads are continued to the fixture API.
  // +1: A1-5 served document cache policy. It fabricates nothing: every header
  // it reads comes from the real Next.js app under test.
  // +1: A1-7 failed page request recovery. It fabricates nothing: the paging
  // request is continued to the application, which rejects it itself.
  // +1: C12 mounts a controlled sheet on the populated dashboard fixture.
  // +1: C13 mounts the details pane primitives on the populated dashboard fixture.
  // +1: C17 pilot uses the populated admin fixture.
  // +1: C18 admin batch 1 uses the populated admin fixture.
  // +1: C21 clinic reports batch 1 uses the populated and default clinic fixture sessions.
  // +1: C23a walks the shell on the populated admin and clinic fixture sessions.
  // +1: PR-DRV-02 walks the skip control on the populated admin and clinic fixture sessions.
  // +1: DRV V1 fidelity probe reads the populated admin and clinic fixture sessions.
  // +2: both DRV V7 specs read the populated admin and clinic fixture sessions.
  // +2: DRV V8 container-columns contract and column probe run on the populated fixture.
  // +1: public page weight (public/performance/public-page-weight.spec.ts).
  ["fixture", 84],
]);
const EXPECTED_CURRENT_COUNTS = new Map([
  // +3: E2E-GLOBAL-03 simulated auth boundary specs, promoted straight to
  // smoke per LIMPIEZA E2E's own acceptance criteria (do not demote).
  // +1: SEC-13 second factor and account disable UI (admin/users/admin-mfa-account-lifecycle.spec.ts).
  ["smoke", 13],
  // +1: C04 Clínicas admin column sort, routed admin-mobile like its clinics siblings.
  ["admin-mobile", 15],
  // +1: B10, routed to visual-contract like B08 and B09 (AGENTS.md §7).
  // +1: B11, routed to visual-contract like B08, B09 and B10 (AGENTS.md §7).
  // +1: E2E-GLOBAL-06 P1 admin-users-roles-pager-reachability (desktop adaptive
  // geometry contract, AGENTS.md §7), promoted from extended.
  // +1: E2E-GLOBAL-09 P2 follow-up, responsive cold-load sentinel, routed
  // visual-contract like A08 (same zero-scroll/visual contract, AGENTS.md §7).
  // +1: CLINIC-DT clinic desktop/tablet space contract (zero-scroll desktop
  // geometry, AGENTS.md §7).
  // +1: DASHBOARD_GLOBAL_LIVE_SYNC live module navigation contract (AGENTS.md §7).
  // +1: DASHBOARD_REAL_POINTER_NAVIGATION real-click contract (AGENTS.md §7).
  // +1: PR-NAV-01 truncated stream recovery contract (AGENTS.md §7).
  // +1: A1-7 failed page request recovery contract (AGENTS.md §7).
  // +1: PR-NAV-03 admin navigation machine contract (AGENTS.md §7).
  // +1: PR-NAV-04 clinic navigation machine contract (AGENTS.md §7).
  // +1: PR-NAV-06 navigation failure and concurrency matrix (AGENTS.md §7).
  // +1: C11 active filter chips and overflow (AGENTS.md §7).
  // +1: C12 mobile dialog, focus, scroll and viewport geometry.
  // +1: C13 details pane, tabs, focus, inner panel scroll and B16 geometry.
  // +1: C17 desktop collection and responsive contract.
  // +1: C18 Tokens/Auditoría collection, filters and details contract.
  // +1: C19 Usuarios/Sesiones/Intentos collection, states and details contract.
  // +1: C20 Precios/Mantenimiento/Estado collection, pager and states contract.
  // +1: C21 clinic Informes module and full route collection, pager and states contract.
  // +1: C22 clinic Tokens/Logística/Operaciones collection, pager and states contract.
  // +1: C23a navigation bands, phone overlays, focus return and role boundary.
  // +1: C24 list/grid alternation on Informes clínica, Informes admin and Clínicas admin.
  // +1: PR-DRV-03 forced-colors focus inside the body-portaled overlays.
  // +1: PR-DRV-02 first tab stop, jump to main and A08 with the skip control focused.
  // +1: DRV V7 menu surface and rail tooltip contracts (regression/dashboard-drv-v7-overlays.spec.ts).
  // +1: DRV V8 container-driven table columns (DRV-01 contract).
  // +1: list font-size parity between normal and dark-gray runs in visual-contract.
  // +1: GLOBAL-SEARCH-2 record search in the top bar (app-shell contract).
  ["visual-contract", 52],
  // +1: CMP-12 cross-role runtime parity contract, routed public-clinic like
  // the other CMP-04..09 parity specs (AGENTS.md §7).
  // +1: E2E-GLOBAL-06 P1 dashboard-logistica-mobile-action-bar-reachability,
  // routed public-clinic like its logistics mobile parity sibling.
  // +1: public professional dynamic detail E2E, routed public-clinic (AGENTS.md §7).
  // +1: served PWA surface E2E, routed public-clinic like the other public
  // contract specs (AGENTS.md §7).
  // +1: A1-5 served document cache policy, routed public-clinic like the
  // served PWA surface (AGENTS.md §7).
  // +1: dashboard-table-visual-coherence, routed public-clinic (AGENTS.md §7).
  // +1: public page weight (public/performance/public-page-weight.spec.ts).
  ["public-clinic", 22],
]);
const EXPECTED_EXECUTION_COUNTS = new Map<E2eExecutionCohort, number>([
  // +3: E2E-GLOBAL-03 (smoke -> ci union grows with it).
  // +2: E2E-GLOBAL-06 promotes the two cheap P1 specs out of extended.
  // +1: E2E-GLOBAL-09 P2 follow-up, responsive cold-load sentinel.
  // +1: public professional dynamic detail E2E (public-clinic -> ci union).
  // +1: served PWA surface E2E (public-clinic -> ci union).
  // +1: C04 Clínicas admin column sort (admin-mobile -> ci union).
  // +1: CLINIC-DT clinic desktop/tablet space contract (visual-contract -> ci union).
  // +1: DASHBOARD_GLOBAL_LIVE_SYNC (visual-contract -> ci union).
  // +1: DASHBOARD_REAL_POINTER_NAVIGATION (visual-contract -> ci union).
  // +1: PR-NAV-01 truncated stream recovery (visual-contract -> ci union).
  // +1: A1-5 served document cache policy (public-clinic -> ci union).
  // +1: A1-7 failed page request recovery (visual-contract -> ci union).
  // +1: PR-NAV-03 admin navigation machine (visual-contract -> ci union).
  // +1: PR-NAV-04 clinic navigation machine (visual-contract -> ci union).
  // +1: PR-NAV-06 navigation failure matrix (visual-contract -> ci union).
  // +1: C11 active filter chips (visual-contract -> ci union).
  // +1: C12 belongs to visual-contract and therefore the CI union.
  // +1: C13 belongs to visual-contract and therefore the CI union.
  // +1: C17 belongs to visual-contract.
  // +1: C18 belongs to visual-contract.
  // +1: C19 belongs to visual-contract.
  // +1: C20 belongs to visual-contract.
  // +1: C21 belongs to visual-contract.
  // +1: C22 belongs to visual-contract.
  // +1: C23a belongs to visual-contract.
  // +1: C24 belongs to visual-contract.
  // +1: PR-DRV-03 belongs to visual-contract.
  // +1: PR-DRV-02 belongs to visual-contract.
  // +1: DRV V7 menu surface and rail tooltip contracts run in ci.
  // +1: DRV V8 container-driven table columns (DRV-01 contract) runs in ci.
  // +1: list font-size theme parity runs in ci.
  // +1: GLOBAL-SEARCH-2 belongs to visual-contract and therefore the CI union.
  // +1: SEC-13 second factor and account disable UI (admin/users/admin-mfa-account-lifecycle.spec.ts).
  // +1: public page weight (public/performance/public-page-weight.spec.ts).
  ["ci", 102],
  // +1: G11 axe matrix, full-only like the A02 baseline whose surfaces it audits.
  ["extended", 28],
  // -1: E2E-GLOBAL-10 (R-16). `evidence` keeps the generator that does assert
  // layout (dashboard-runtime-post-ux1-visual-evidence) and loses the one that
  // asserted nothing.
  // +1: DRV V1 Google Drive fidelity probe, an evidence generator that asserts
  // every reference metric was read and classified.
  // +1: DRV V7 overlay fidelity probe, an evidence generator on the V1 classifier.
  // +1: DRV V8 column and truncation probe, an evidence generator for DRV-01.
  ["evidence", 4],
  ["visual-linux", 3],
  // +1: SEC-13 second factor and account disable UI (admin/users/admin-mfa-account-lifecycle.spec.ts).
  // +1: public page weight (public/performance/public-page-weight.spec.ts).
  ["full", 137],
  ["affected", 0],
]);
const E2E_GLOBAL_06_PROMOTED_P1_SPECS = [
  "e2e/admin/users/admin-users-roles-pager-reachability.spec.ts",
  "e2e/clinic/logistics/dashboard-logistica-mobile-action-bar-reachability.spec.ts",
] as const;
const E2E_FULL_ONLY_P1_SPECS = [
  // G11 formal axe gate: 42 cases over the 21 A02 surfaces, same cost profile.
  "e2e/platform/accessibility/dashboard-g11-axe-matrix.spec.ts",
  "e2e/regression/dashboard-adaptive-limit-baseline.spec.ts",
  "e2e/regression/dashboard-geometry-baseline.spec.ts",
  "e2e/regression/dashboard-limit-invariance.spec.ts",
] as const;
const EXECUTION_PARTITION_COHORTS = [
  "ci",
  "extended",
  "evidence",
  "visual-linux",
] as const satisfies readonly E2eExecutionCohort[];
const REQUIRED_SCRIPTS = [
  "e2e",
  "e2e:ui",
  "e2e:report",
  "e2e:full",
  "e2e:ci",
  "e2e:verify-teardown",
  "e2e:smoke",
  "e2e:admin-mobile",
  "e2e:visual-contract",
  "e2e:public-clinic",
  "e2e:extended",
  "e2e:evidence",
  "e2e:visual-linux",
  "e2e:affected",
  "e2e:verify-catalog",
] as const;

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

function countBy<T extends string>(items: readonly T[]): Map<T, number> {
  const counts = new Map<T, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

function assertCountMap(actual: Map<string, number>, expected: Map<string, number>): void {
  assert.deepEqual([...actual.entries()].sort(), [...expected.entries()].sort());
}

function assertExportedExecutionCohortsMatchCatalog(entries: readonly E2eCatalogEntry[]): void {
  for (const cohort of EXECUTION_COHORTS) {
    const expectedPaths = entries
      .filter((entry) => entry.executionCohorts.includes(cohort))
      .map((entry) => entry.path);

    assert.deepEqual(
      E2E_COHORT_SPECS[cohort],
      expectedPaths,
      `${cohort} exported paths must match catalog declarations`,
    );
  }
}

function assertExecutionCohortPartition(catalogPaths: readonly E2eCatalogEntry["path"][]): void {
  for (const [cohort, expectedCount] of EXPECTED_EXECUTION_COUNTS) {
    assert.equal(E2E_COHORT_SPECS[cohort].length, expectedCount, `${cohort} count drifted`);
  }

  assert.deepEqual(
    E2E_COHORT_SPECS.full,
    catalogPaths,
    "full must match every catalog path in deterministic catalog order",
  );

  const partitionMemberships = new Map<E2eCatalogEntry["path"], E2eExecutionCohort>();
  for (const cohort of EXECUTION_PARTITION_COHORTS) {
    for (const path of E2E_COHORT_SPECS[cohort]) {
      assert.equal(
        partitionMemberships.has(path),
        false,
        `${path} appears in both ${partitionMemberships.get(path)} and ${cohort}`,
      );
      partitionMemberships.set(path, cohort);
    }
  }

  const partitionUnion = [...partitionMemberships.keys()].sort((a, b) => a.localeCompare(b));
  const sortedFull = [...E2E_COHORT_SPECS.full].sort((a, b) => a.localeCompare(b));

  assert.deepEqual(
    partitionUnion,
    sortedFull,
    "ci, extended, evidence and visual-linux must partition full exactly",
  );
  assert.equal(
    E2E_COHORT_SPECS.affected.length,
    0,
    "affected must stay outside the static execution partition because it is resolved dynamically",
  );
}

function readPackageScripts(): Record<string, string> {
  const packageJson = JSON.parse(readSourceFile("frontend/package.json")) as {
    scripts?: Record<string, string>;
  };

  return packageJson.scripts ?? {};
}

const EXCLUDED_E2E_DIRECTORIES = new Set([
  "node_modules",
  "test-results",
  "playwright-report",
  "helpers",
  "fixtures",
  "scripts",
]);

function workspaceE2eSpecs(): string[] {
  const e2eRoot = resolve(REPO_ROOT, "frontend/e2e");

  return listSourceFiles(e2eRoot, {
    extensions: [".spec.ts"],
    excludedDirectories: [...EXCLUDED_E2E_DIRECTORIES],
  })
    .map((file) => `e2e/${file}`)
    .sort((a, b) => a.localeCompare(b));
}

function validateCatalog(
  entries: readonly E2eCatalogEntry[],
  workspaceSpecs: readonly string[],
  manualOnlySpecs: readonly string[],
): void {
  const catalogPaths = entries.map((entry) => entry.path);
  const sortedCatalogPaths = [...catalogPaths].sort((a, b) => a.localeCompare(b));
  const sortedManualOnlySpecs = [...manualOnlySpecs].sort((a, b) => a.localeCompare(b));
  const classifiedPaths = [...catalogPaths, ...manualOnlySpecs].sort((a, b) => a.localeCompare(b));

  assert.equal(workspaceSpecs.length, EXPECTED_WORKSPACE_SPEC_COUNT);
  assert.equal(entries.length, EXPECTED_CATALOG_SPEC_COUNT);
  assert.equal(manualOnlySpecs.length, EXPECTED_MANUAL_ONLY_SPEC_COUNT);
  assert.deepEqual(catalogPaths, sortedCatalogPaths, "catalog paths must stay sorted");
  assert.deepEqual(manualOnlySpecs, sortedManualOnlySpecs, "manual-only paths must stay sorted");
  assert.equal(new Set(catalogPaths).size, catalogPaths.length, "catalog paths must be unique");
  assert.equal(
    new Set(manualOnlySpecs).size,
    manualOnlySpecs.length,
    "manual-only paths must be unique",
  );
  assert.equal(
    catalogPaths.some((path) => manualOnlySpecs.includes(path)),
    false,
    "catalog and manual-only specs must be disjoint",
  );

  assert.deepEqual(
    workspaceSpecs,
    classifiedPaths,
    "every physical frontend/e2e spec must be classified exactly once as cataloged or manual-only",
  );

  for (const path of classifiedPaths) {
    assert.equal(path.includes("\\"), false, `${path} must use forward slashes`);
    assert.equal(path.startsWith("e2e/"), true, `${path} must be relative to frontend/`);
    assert.equal(path.endsWith(".spec.ts"), true, `${path} must be a Playwright spec`);
    assert.equal(path.includes("/helpers/"), false, `${path} must not be a helper`);
    assert.equal(path.includes("/fixtures/"), false, `${path} must not be a fixture`);
    assert.equal(path.includes("/scripts/"), false, `${path} must not be a script`);
    assert.equal(path.endsWith(".png"), false, `${path} must not be a PNG`);
  }

  const allowedDomains = new Set<string>(DOMAINS);
  const allowedPlatforms = new Set<string>(PLATFORMS);
  const allowedExecutionCohorts = new Set<string>(EXECUTION_COHORTS);
  const allowedCurrentCohorts = new Set<string>(CURRENT_COHORTS);
  const allowedLayers = new Set<string>(LAYERS);

  for (const entry of entries) {
    assert.ok(allowedDomains.has(entry.domain), `${entry.path} has invalid domain`);
    assert.ok(entry.owner.trim(), `${entry.path} must have owner`);
    assert.ok(entry.feature.trim(), `${entry.path} must have feature`);
    assert.ok(allowedLayers.has(entry.layer), `${entry.path} has invalid layer`);
    assert.ok(
      typeof entry.proves === "string" && entry.proves.trim(),
      `${entry.path} must state what it proves`,
    );
    assert.ok(allowedPlatforms.has(entry.platform), `${entry.path} has invalid platform`);
    for (const cohort of entry.currentCohorts) {
      assert.ok(allowedCurrentCohorts.has(cohort), `${entry.path} has invalid current cohort`);
    }
    for (const cohort of entry.executionCohorts) {
      assert.ok(allowedExecutionCohorts.has(cohort), `${entry.path} has invalid execution cohort`);
    }
  }

  assertCountMap(countBy(entries.map((entry) => entry.domain)), EXPECTED_DOMAIN_COUNTS);
  assertCountMap(countBy(entries.map((entry) => entry.layer)), EXPECTED_LAYER_COUNTS);
  assertExportedExecutionCohortsMatchCatalog(entries);
  assertExecutionCohortPartition(catalogPaths);

  for (const [cohort, expectedCount] of EXPECTED_CURRENT_COUNTS) {
    const currentCohort = cohort as E2eCurrentCohort;
    const members = entries.filter((entry) => entry.currentCohorts.includes(currentCohort));
    assert.equal(members.length, expectedCount, `${cohort} count drifted`);
    assert.deepEqual(E2E_CURRENT_COHORT_SPECS[currentCohort], members.map((entry) => entry.path));
  }

  const currentMemberships = new Map<string, string>();
  for (const entry of entries) {
    for (const cohort of entry.currentCohorts) {
      assert.equal(
        currentMemberships.has(entry.path),
        false,
        `${entry.path} appears in both ${currentMemberships.get(entry.path)} and ${cohort}`,
      );
      currentMemberships.set(entry.path, cohort);
    }
  }

  const currentUnion = unique([...currentMemberships.keys()]).sort();
  assert.equal(currentUnion.length, 102);
  assert.deepEqual(E2E_COHORT_SPECS.ci, currentUnion, "ci must equal the current four-cohort union");

  for (const cohort of ["extended", "evidence", "visual-linux", "full"] as const) {
    assert.ok(E2E_COHORT_SPECS[cohort].length > 0, `${cohort} must not be empty`);
  }

  const logout = entries.find((entry) => entry.path === "e2e/platform/auth/dashboard-logout-private-cache.spec.ts");
  assert.ok(logout);
  assert.equal(logout.targetGate, "current-ci");
  assert.equal(logout.currentCohorts.includes("smoke"), true);
  assert.equal(logout.executionCohorts.includes("ci"), true);
  assert.equal(E2E_COHORT_SPECS.ci.includes(logout.path), true);

  // E2E-GLOBAL-06 (LIMPIEZA E2E P1-5/R-08): the cheap P1 specs gate every PR via
  // ci; only the costly A02/A03/A05 baselines stay outside it, covered by `full`
  // in E2E Completeness on every pull request to main.
  for (const path of E2E_GLOBAL_06_PROMOTED_P1_SPECS) {
    const promoted = entries.find((entry) => entry.path === path);
    assert.ok(promoted, `${path} must stay cataloged`);
    assert.equal(promoted.criticality, "P1", `${path} must stay P1`);
    assert.equal(promoted.targetGate, "current-ci", `${path} must target the current CI gate`);
    assert.deepEqual(promoted.executionCohorts, ["ci", "full"], `${path} must run in ci`);
  }
  const p1OutsideCi = entries
    .filter((entry) => entry.criticality === "P1" && !entry.executionCohorts.includes("ci"))
    .map((entry) => entry.path);
  assert.deepEqual(p1OutsideCi, [...E2E_FULL_ONLY_P1_SPECS], "P1 specs outside ci drifted");
  for (const path of p1OutsideCi) {
    assert.equal(E2E_COHORT_SPECS.full.includes(path), true, `${path} must stay in full`);
  }
}

test("E2E suite catalog is complete, deterministic and fail-closed", async () => {
  const workspaceSpecs = workspaceE2eSpecs();
  validateCatalog(E2E_SUITE_CATALOG, workspaceSpecs, E2E_MANUAL_ONLY_SPECS);
});

test("frontend package scripts delegate cohorts to the catalog runner", () => {
  const scripts = readPackageScripts();

  for (const script of REQUIRED_SCRIPTS) {
    assert.ok(scripts[script], `missing script ${script}`);
  }

  for (const cohort of ["smoke", "admin-mobile", "visual-contract", "public-clinic", "ci", "extended", "evidence", "visual-linux", "full", "affected"]) {
    const script = cohort === "full" ? "e2e:full" : `e2e:${cohort}`;
    assert.equal(
      scripts[script],
      `node e2e/scripts/run-cohort.mjs ${cohort}`,
      `${script} must delegate to the runner`,
    );
  }

  assert.equal(scripts["e2e"], "node e2e/scripts/run-cohort.mjs full");
  assert.equal(scripts["e2e:verify-catalog"], "node --experimental-strip-types --experimental-specifier-resolution=node --test ../test/architecture/e2e-suite-catalog-completeness.test.ts");
  assert.equal(scripts["e2e:ci"].includes("&&"), false, "e2e:ci must be a single runner invocation");

  for (const [name, command] of Object.entries(scripts)) {
    if (name.startsWith("e2e:") && name !== "e2e:ui" && name !== "e2e:report") {
      assert.equal(command.includes(".spec.ts"), false, `${name} must not contain literal spec lists`);
    }
  }
});

test("catalog validation catches missing and duplicate entries in memory", async () => {
  const workspaceSpecs = workspaceE2eSpecs();
  const missing = E2E_SUITE_CATALOG.slice(1);
  const duplicated = [...E2E_SUITE_CATALOG, E2E_SUITE_CATALOG[0]];

  assert.throws(
    () => validateCatalog(missing, workspaceSpecs, E2E_MANUAL_ONLY_SPECS),
    /136|classified/,
  );
  assert.throws(
    () => validateCatalog(duplicated, workspaceSpecs, E2E_MANUAL_ONLY_SPECS),
    /137|unique/,
  );
});

test("catalog validation rejects an unknown layer and an empty proves in memory", () => {
  const workspaceSpecs = workspaceE2eSpecs();
  const [first, ...rest] = E2E_SUITE_CATALOG;
  const unknownLayer = [{ ...first, layer: "browser" as unknown as E2eLayer }, ...rest];
  const emptyProves = [{ ...first, proves: "   " }, ...rest];

  assert.throws(
    () => validateCatalog(unknownLayer, workspaceSpecs, E2E_MANUAL_ONLY_SPECS),
    /invalid layer/,
  );
  assert.throws(
    () => validateCatalog(emptyProves, workspaceSpecs, E2E_MANUAL_ONLY_SPECS),
    /must state what it proves/,
  );
});

test("runner rejects unknown cohorts and prints valid cohorts", () => {
  const result = spawnSync(process.execPath, ["e2e/scripts/run-cohort.mjs", "unknown-cohort"], {
    cwd: resolve(REPO_ROOT, "frontend"),
    encoding: "utf8",
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /unknown cohort/);
  assert.match(result.stderr, /Valid cohorts:/);
});

test("affected selection fails closed for empty or shared changes", async () => {
  const runnerPath = pathToFileURL(resolve(REPO_ROOT, "frontend/e2e/scripts/run-cohort.mjs")).href;
  const exitCodeBeforeImport = process.exitCode;
  const runner = await import(runnerPath) as {
    classifyAffectedPaths: (changedPaths: string[]) => {
      specs: readonly string[];
      fallback: boolean;
      reason: string;
    };
  };

  assert.equal(
    process.exitCode,
    exitCodeBeforeImport,
    "importing the cohort runner must not execute its CLI entrypoint",
  );

  const noRelevantSelection = runner.classifyAffectedPaths(["docs/audit/readme.md"]);
  assert.deepEqual(noRelevantSelection.specs, []);
  assert.equal(noRelevantSelection.fallback, false);

  const sharedSelection = runner.classifyAffectedPaths(["frontend/e2e/helpers/admin-mobile-contracts.ts"]);
  assert.equal(sharedSelection.fallback, true);
  assert.equal(sharedSelection.specs.length, 102);
  assert.match(sharedSelection.reason, /shared E2E infrastructure/);
});

test("runner platform preflight rejects Linux-only selections off Linux before Playwright", async () => {
  const runnerPath = pathToFileURL(resolve(REPO_ROOT, "frontend/e2e/scripts/run-cohort.mjs")).href;
  const exitCodeBeforeImport = process.exitCode;
  const runner = (await import(runnerPath)) as {
    validatePlatformCompatibility: (
      selectedSpecs: readonly string[],
      platform: string,
    ) => { compatible: boolean; platform: string; incompatibleSpecs: readonly string[] };
  };

  assert.equal(
    process.exitCode,
    exitCodeBeforeImport,
    "importing the cohort runner must not execute its CLI entrypoint",
  );

  const visualSpecs = E2E_COHORT_SPECS["visual-linux"];
  const evidenceSpecs = E2E_COHORT_SPECS.evidence;
  const fullSpecs = E2E_COHORT_SPECS.full;

  const visualOnWindows = runner.validatePlatformCompatibility(visualSpecs, "win32");
  assert.equal(visualOnWindows.compatible, false, "visual-linux must be incompatible on win32");
  assert.deepEqual(
    [...visualOnWindows.incompatibleSpecs].sort(),
    [...visualSpecs].sort(),
    "every visual-linux spec must be reported as incompatible on win32",
  );

  const visualOnLinux = runner.validatePlatformCompatibility(visualSpecs, "linux");
  assert.equal(visualOnLinux.compatible, true, "visual-linux must be compatible on linux");
  assert.equal(visualOnLinux.incompatibleSpecs.length, 0);

  const evidenceOnWindows = runner.validatePlatformCompatibility(evidenceSpecs, "win32");
  assert.equal(evidenceOnWindows.compatible, true, "evidence selection must run on any platform");
  assert.equal(evidenceOnWindows.incompatibleSpecs.length, 0);

  const fullOnWindows = runner.validatePlatformCompatibility(fullSpecs, "win32");
  assert.equal(fullOnWindows.compatible, false, "full must be blocked off Linux while it carries visual specs");
  assert.deepEqual(
    [...fullOnWindows.incompatibleSpecs].sort(),
    [...visualSpecs].sort(),
    "full must surface exactly the Linux-only visual specs on win32",
  );
});
