import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readSourceFile } from "../../helpers/tracked-source-files.ts";

const require = createRequire(import.meta.url);
const { load: loadYaml } = require("js-yaml") as {
  load: (source: string) => unknown;
};

type WorkflowStep = {
  name?: string;
  run?: string;
  if?: unknown;
  "continue-on-error"?: unknown;
};

type WorkflowJob = {
  name?: string;
  needs?: string | string[];
  steps?: WorkflowStep[];
  services?: Record<string, { image?: string; env?: Record<string, string> }>;
  env?: Record<string, string>;
};

type Workflow = {
  jobs: Record<string, WorkflowJob>;
};

const workflowPath = resolve(
  process.cwd(),
  ".github",
  "workflows",
  "backend-ci.yml",
);

function readWorkflow(): string {
  return readSourceFile(relative(process.cwd(), workflowPath));
}

function runGit(repository: string, args: readonly string[]): string {
  return execFileSync("git", [...args], {
    cwd: repository,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function initializeFixtureRepository(repository: string): void {
  runGit(repository, ["init", "-b", "main"]);

  const disabledHooksPath = resolve(repository, ".git", "disabled-hooks");
  mkdirSync(disabledHooksPath, { recursive: true });

  runGit(repository, ["config", "--local", "commit.gpgSign", "false"]);
  runGit(repository, [
    "config",
    "--local",
    "core.hooksPath",
    ".git/disabled-hooks",
  ]);
  runGit(repository, ["config", "--local", "user.name", "VETNEB CI Test"]);
  runGit(repository, [
    "config",
    "--local",
    "user.email",
    "ci-test@invalid.local",
  ]);

  assert.equal(
    runGit(repository, ["config", "--local", "--get", "commit.gpgSign"]),
    "false",
  );
  assert.equal(
    runGit(repository, ["config", "--local", "--get", "core.hooksPath"]),
    ".git/disabled-hooks",
  );
}

function commitFile(
  repository: string,
  relativePath: string,
  content: string,
  message: string,
): string {
  const absolutePath = resolve(repository, relativePath);

  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content, "utf8");
  runGit(repository, ["add", "--", relativePath]);
  runGit(repository, ["commit", "-m", message]);

  return runGit(repository, ["rev-parse", "HEAD"]);
}

// Both halves of the detector are taken from the workflow itself, so these
// tests exercise the options and patterns CI runs, not a parallel copy.
function detectorDiffArguments(): string[] {
  const command = /^[ \t]*git diff (.+) "\$MERGE_BASE" "\$HEAD_SHA" > "\$changed_file_list"$/m.exec(
    getJobBlock(readWorkflow(), "detect-backend-impact"),
  );

  assert.ok(command, "detect-backend-impact debe listar los cambios con git diff");

  return command[1]!.split(" ");
}

function detectorIgnoredPatterns(): RegExp[] {
  const ignored = /case "\$changed_path" in\n[ \t]+([^\n)]+)\)\n[ \t]+;;\n[ \t]+\*\)\n[ \t]+should_run=true\n/.exec(
    getJobBlock(readWorkflow(), "detect-backend-impact"),
  );

  assert.ok(ignored, "detect-backend-impact debe declarar las rutas sin impacto");

  // A shell `case` star matches any character, `/` included.
  return ignored[1]!.split("|").map(
    (pattern) =>
      new RegExp(
        `^${pattern
          .split("*")
          .map((literal) => literal.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
          .join(".*")}$`,
      ),
  );
}

function changedFiles(
  repository: string,
  fromCommit: string,
  toCommit: string,
): string[] {
  return execFileSync(
    "git",
    ["diff", ...detectorDiffArguments(), fromCommit, toCommit],
    { cwd: repository, encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
}

function shouldRunBackend(changedPaths: readonly string[]): boolean {
  const ignored = detectorIgnoredPatterns();

  return changedPaths.some(
    (changedPath) => !ignored.some((pattern) => pattern.test(changedPath)),
  );
}

function assertContains(source: string, expected: string): void {
  assert.ok(
    source.includes(expected),
    `backend-ci.yml debe contener: ${expected}`,
  );
}

function assertNotContains(source: string, unexpected: string): void {
  assert.ok(
    !source.includes(unexpected),
    `backend-ci.yml no debe contener: ${unexpected}`,
  );
}

function assertOrdered(source: string, expectedItems: readonly string[]): void {
  let lastIndex = -1;

  for (const item of expectedItems) {
    const index = source.indexOf(item);

    assert.notEqual(index, -1, `backend-ci.yml debe contener: ${item}`);
    assert.ok(
      index > lastIndex,
      `backend-ci.yml debe mantener el orden esperado para: ${item}`,
    );

    lastIndex = index;
  }
}

function getTopLevelBlock(
  source: string,
  header: string,
  nextHeaderPattern: RegExp,
): string {
  const start = source.indexOf(header);

  assert.notEqual(start, -1, `backend-ci.yml debe contener: ${header.trim()}`);

  const afterHeader = start + header.length;
  const nextMatch = source.slice(afterHeader).match(nextHeaderPattern);
  const nextIndex =
    nextMatch && typeof nextMatch.index === "number" ? nextMatch.index : -1;
  const end = nextIndex >= 0 ? afterHeader + nextIndex + 1 : source.length;

  return source.slice(start, end);
}

function getEventBlock(source: string, eventName: string): string {
  return getTopLevelBlock(
    source,
    `  ${eventName}:\n`,
    /\n  [a-z_]+:\n/,
  );
}

function getJobBlock(source: string, jobName: string): string {
  return getTopLevelBlock(
    source,
    `  ${jobName}:\n`,
    /\n  [a-z0-9-]+:\n/,
  );
}

test("Backend CI dispara para todo pull request a main y conserva los pushes", () => {
  const source = readWorkflow();
  const pullRequest = getEventBlock(source, "pull_request");
  const push = getEventBlock(source, "push");

  assertContains(pullRequest, "    branches:\n      - main");
  assertNotContains(pullRequest, "paths:");
  assertNotContains(pullRequest, "paths-ignore:");

  for (const branchPattern of [
    "main",
    "chore/**",
    "feat/**",
    "fix/**",
    "refactor/**",
    "ci/**",
    "test/**",
    "codex/**",
  ]) {
    assertContains(push, `      - ${branchPattern}`);
  }
});

test("Backend CI detecta impacto con rango PR seguro, push pesado y fallo cerrado", () => {
  const detector = getJobBlock(readWorkflow(), "detect-backend-impact");

  assertContains(
    detector,
    "outputs:\n      should_run: ${{ steps.detect.outputs.should_run }}",
  );
  assertContains(
    detector,
    "uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7\n        with:\n          fetch-depth: 0",
  );
  assertContains(detector, "EVENT_NAME: ${{ github.event_name }}");
  assertContains(detector, "BASE_SHA: ${{ github.event.pull_request.base.sha }}");
  assertContains(detector, "HEAD_SHA: ${{ github.event.pull_request.head.sha }}");
  assertContains(
    detector,
    'if [[ "$EVENT_NAME" == "push" ]]; then\n            echo "should_run=true" >> "$GITHUB_OUTPUT"',
  );
  assertContains(detector, 'if [[ "$EVENT_NAME" != "pull_request" ]]');
  assertContains(detector, 'if [[ ! "$BASE_SHA" =~ ^[0-9a-f]{40}$ || ! "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]]');
  assertContains(detector, 'git cat-file -e "${BASE_SHA}^{commit}"');
  assertContains(detector, 'git cat-file -e "${HEAD_SHA}^{commit}"');
  assertContains(
    detector,
    'if ! MERGE_BASE="$(git merge-base "$BASE_SHA" "$HEAD_SHA")"; then',
  );
  assertContains(
    detector,
    'if [[ ! "$MERGE_BASE" =~ ^[0-9a-f]{40}$ ]]; then',
  );
  assertContains(detector, 'git cat-file -e "${MERGE_BASE}^{commit}"');
  assertContains(
    detector,
    'git diff --no-renames --name-only -z --diff-filter=ACDMRTUXB "$MERGE_BASE" "$HEAD_SHA" > "$changed_file_list"',
  );
  // Rename detection would list only the destination of a moved file, hiding
  // the impact path it left behind.
  assertNotContains(detector, "git diff --name-only");
  assertNotContains(detector, '"$BASE_SHA" "$HEAD_SHA" >');
  assert.deepEqual(detectorDiffArguments(), [
    "--no-renames",
    "--name-only",
    "-z",
    "--diff-filter=ACDMRTUXB",
  ]);
  assertNotContains(detector, "continue-on-error");
});

test("Backend CI excluye cambios exclusivos de una base que avanzó", () => {
  const repository = mkdtempSync(join(tmpdir(), "vetneb-backend-ci-"));

  try {
    initializeFixtureRepository(repository);

    const commonCommit = commitFile(
      repository,
      "README.md",
      "common\n",
      "common commit",
    );

    runGit(repository, ["switch", "-c", "docs-only"]);
    runGit(repository, ["switch", "main"]);
    const baseSha = commitFile(
      repository,
      "server/base-only.ts",
      "export const baseOnly = true;\n",
      "advance main",
    );

    runGit(repository, ["switch", "docs-only"]);
    const docsHeadSha = commitFile(
      repository,
      "docs/pull-request.md",
      "# Pull request\n",
      "docs-only change",
    );

    const directRangeFiles = changedFiles(repository, baseSha, docsHeadSha);
    assert.ok(directRangeFiles.includes("server/base-only.ts"));

    const mergeBase = runGit(repository, [
      "merge-base",
      baseSha,
      docsHeadSha,
    ]);
    assert.equal(mergeBase, commonCommit);

    const pullRequestFiles = changedFiles(
      repository,
      mergeBase,
      docsHeadSha,
    );
    assert.deepEqual(pullRequestFiles, ["docs/pull-request.md"]);
    assert.equal(shouldRunBackend(pullRequestFiles), false);

    const backendHeadSha = commitFile(
      repository,
      "server/pull-request.ts",
      "export const pullRequestChange = true;\n",
      "backend change",
    );
    const backendFiles = changedFiles(repository, mergeBase, backendHeadSha);
    assert.equal(shouldRunBackend(backendFiles), true);
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
});

test("Backend CI omite docs y Markdown pero solicita heavy para cualquier otro archivo", () => {
  const detector = getJobBlock(readWorkflow(), "detect-backend-impact");

  assertContains(
    detector,
    `          should_run=false
          while IFS= read -r -d '' changed_path; do
            case "$changed_path" in
              docs/*|*.md)
                ;;
              *)
                should_run=true
                break
                ;;
            esac
          done < "$changed_file_list"

          echo "should_run=$should_run" >> "$GITHUB_OUTPUT"`,
  );
});

test("Backend CI deriva de su propio detector las rutas sin impacto", () => {
  assert.equal(detectorIgnoredPatterns().length, 2);

  assert.equal(shouldRunBackend(["docs/audit/example.md"]), false);
  assert.equal(shouldRunBackend(["docs/archive/env.ts"]), false);
  assert.equal(shouldRunBackend(["README.md", "test/README.md"]), false);
  assert.equal(shouldRunBackend(["server/lib/env.ts"]), true);
  assert.equal(shouldRunBackend(["frontend/src/page.ts"]), true);
  assert.equal(shouldRunBackend(["docs/guide.md", "drizzle/0001_rows.sql"]), true);
});

test("Backend CI pide heavy cuando una ruta con impacto se renombra hacia docs o Markdown, o se elimina", () => {
  const repository = mkdtempSync(join(tmpdir(), "vetneb-backend-ci-renames-"));

  try {
    initializeFixtureRepository(repository);
    commitFile(repository, "server/lib/env.ts", "export const env = 'backend';\nexport const mode = 'runtime';\n", "backend");
    commitFile(repository, ".github/workflows/backend-ci.yml", "name: Backend CI\non: push\njobs: {}\n", "workflow");
    commitFile(repository, "drizzle/0001_rows.sql", "CREATE TABLE sample_rows (id integer primary key);\n", "migration");
    commitFile(repository, "frontend/src/page.ts", "export const page = 'frontend';\n", "frontend");
    const baseSha = commitFile(repository, "docs/guide.md", "# Guide\n\nOperational notes.\n", "docs");

    const change = (operations: readonly (readonly string[])[]): string => {
      runGit(repository, ["switch", "--detach", baseSha]);
      mkdirSync(resolve(repository, "docs", "archive"), { recursive: true });

      for (const operation of operations) {
        runGit(repository, operation);
      }

      runGit(repository, ["commit", "-m", "change"]);

      return runGit(repository, ["rev-parse", "HEAD"]);
    };

    // What the detector saw before: with rename detection, a moved file is
    // reported by its destination only.
    const renameAwareFiles = (headSha: string): string[] =>
      runGit(repository, ["diff", "--find-renames", "--name-only", baseSha, headSha])
        .split("\n")
        .filter(Boolean);

    for (const [source, destination] of [
      ["server/lib/env.ts", "docs/archive/env.ts"],
      ["server/lib/env.ts", "ENV_NOTES.md"],
      [".github/workflows/backend-ci.yml", "docs/archive/backend-ci.yml"],
      ["drizzle/0001_rows.sql", "docs/archive/rows.sql"],
    ] as const) {
      const headSha = change([["mv", source, destination]]);
      const detected = changedFiles(repository, baseSha, headSha);

      assert.deepEqual(renameAwareFiles(headSha), [destination]);
      assert.equal(
        shouldRunBackend(renameAwareFiles(headSha)),
        false,
        `${source} -> ${destination} es el falso negativo que oculta la detección de renombres`,
      );
      assert.deepEqual([...detected].sort(), [source, destination].sort());
      assert.equal(shouldRunBackend(detected), true);
    }

    for (const operations of [
      [["rm", "server/lib/env.ts"]],
      [["mv", "server/lib/env.ts", "server/lib/environment.ts"]],
    ]) {
      const detected = changedFiles(repository, baseSha, change(operations));

      assert.ok(detected.includes("server/lib/env.ts"));
      assert.equal(shouldRunBackend(detected), true);
    }

    // A documentation-only rename stays out: listing its source adds another
    // ignored path, never impact.
    const docsRename = changedFiles(
      repository,
      baseSha,
      change([["mv", "docs/guide.md", "docs/archive/manual.md"]]),
    );

    assert.deepEqual([...docsRename].sort(), ["docs/archive/manual.md", "docs/guide.md"]);
    assert.equal(shouldRunBackend(docsRename), false);
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
});

test("Backend CI mantiene Postgres efímero y migraciones antes de validaciones", () => {
  const source = readWorkflow();
  const heavy = getJobBlock(source, "validate-backend");

  assertContains(heavy, "name: backend-heavy-validation");
  assertContains(heavy, "needs: detect-backend-impact");
  assertContains(
    heavy,
    "if: ${{ needs.detect-backend-impact.outputs.should_run == 'true' }}",
  );
  assertContains(heavy, "postgres:");
  assertContains(heavy, "image: postgres:16");
  assertContains(heavy, "POSTGRES_DB: portal_vetneb_ci");
  assertContains(
    heavy,
    "DATABASE_URL: postgresql://postgres:postgres@localhost:5432/portal_vetneb_ci",
  );
  assertContains(
    heavy,
    "SUPABASE_DB_URL: postgresql://postgres:postgres@localhost:5432/portal_vetneb_ci",
  );
  assert.equal(source.match(/\n      postgres:\n/g)?.length, 2);
  assertNotContains(getJobBlock(source, "detect-backend-impact"), "postgres:");
  assertNotContains(getJobBlock(source, "backend-check"), "postgres:");
});

test("Backend CI ejecuta todos los gates obligatorios en orden", () => {
  const heavy = getJobBlock(readWorkflow(), "validate-backend");

  assertOrdered(heavy, [
    "      - name: Install dependencies\n        run: pnpm install --frozen-lockfile",
    "      - name: Lint backend\n        run: pnpm lint:backend",
    "      - name: Dependency security audit\n        run: |\n          pnpm audit --prod\n          node scripts/supply-chain/dependency-audit-gate.mjs",
    "      - name: Run database migrations\n        run: pnpm db:migrate",
    "      - name: Typecheck\n        run: pnpm typecheck",
    "      - name: Typecheck tests\n        run: pnpm typecheck:test",
    "      - name: Test\n        run: pnpm test",
    "      - name: Build\n        run: pnpm build",
  ]);
});

test("Backend CI publica un check final siempre presente con propagación estricta", () => {
  const finalCheck = getJobBlock(readWorkflow(), "backend-check");

  assertContains(finalCheck, "name: validate-backend");
  assertContains(
    finalCheck,
    "needs:\n      - detect-backend-impact\n      - validate-backend",
  );
  assertContains(finalCheck, "if: ${{ always() }}");
  assertContains(
    finalCheck,
    "DETECTOR_RESULT: ${{ needs.detect-backend-impact.result }}",
  );
  assertContains(
    finalCheck,
    "SHOULD_RUN: ${{ needs.detect-backend-impact.outputs.should_run }}",
  );
  assertContains(
    finalCheck,
    "HEAVY_RESULT: ${{ needs.validate-backend.result }}",
  );
  assertContains(
    finalCheck,
    'if [[ "$DETECTOR_RESULT" != "success" ]]; then',
  );
  assertContains(
    finalCheck,
    'if [[ "$SHOULD_RUN" == "false" && "$HEAVY_RESULT" == "skipped" ]]; then',
  );
  assertContains(
    finalCheck,
    'if [[ "$SHOULD_RUN" == "true" && "$HEAVY_RESULT" == "success" ]]; then',
  );
  assertContains(finalCheck, "Unexpected backend validation state:");
  assert.equal(finalCheck.match(/exit 0/g)?.length, 2);
  assert.equal(finalCheck.match(/exit 1/g)?.length, 2);
  assertNotContains(finalCheck, '"$HEAVY_RESULT" == "failure"');
  assertNotContains(finalCheck, '"$HEAVY_RESULT" == "cancelled"');
  assertNotContains(finalCheck, "continue-on-error");
});

const COVERAGE_JOB_ID = "test-coverage-diagnostic";
const COVERAGE_STEP_NAME = "Test coverage diagnostic";
const COVERAGE_COMMAND = "pnpm test:coverage";
const COVERAGE_POSTGRES_IMAGE =
  "postgres@sha256:a3b7f434b2dc57ce85a67e171163eb8ab1a1ebcb39d27484661f26b1dfbe30d6";

function validateCoverageDiagnostic(workflow: Workflow): string[] {
  const issues: string[] = [];
  const coverageJob = workflow.jobs[COVERAGE_JOB_ID];
  const requiredCheckJob = workflow.jobs[REQUIRED_CHECK_JOB_ID];
  const coverageStep = coverageJob?.steps?.find(
    (step) => step.name === COVERAGE_STEP_NAME,
  );

  if (!coverageStep) {
    issues.push("coverage diagnostic step missing");
    return issues;
  }

  if (coverageStep.run !== COVERAGE_COMMAND) {
    issues.push("coverage diagnostic does not run test:coverage");
  }
  if (coverageStep["continue-on-error"] !== true) {
    issues.push("coverage diagnostic failure is blocking");
  }
  if ("if" in coverageStep) {
    issues.push("coverage diagnostic is conditionally skipped");
  }

  const postgres = coverageJob?.services?.postgres;
  if (postgres?.image !== COVERAGE_POSTGRES_IMAGE) {
    issues.push("coverage diagnostic does not provision its pinned PostgreSQL image");
  }
  if (postgres?.env?.POSTGRES_DB !== "portal_vetneb_ci") {
    issues.push("coverage diagnostic database name is not isolated");
  }
  if (
    coverageJob?.env?.DATABASE_URL !==
      "postgresql://postgres:postgres@localhost:5432/portal_vetneb_ci" ||
    coverageJob?.env?.SUPABASE_DB_URL !==
      "postgresql://postgres:postgres@localhost:5432/portal_vetneb_ci"
  ) {
    issues.push("coverage diagnostic database URLs are not isolated");
  }
  if (!coverageJob?.steps?.some((step) => step.run === "pnpm db:migrate")) {
    issues.push("coverage diagnostic does not run database migrations");
  }

  const requiredNeeds = requiredCheckJob?.needs;
  const needsCoverageJob = Array.isArray(requiredNeeds)
    ? requiredNeeds.includes(COVERAGE_JOB_ID)
    : requiredNeeds === COVERAGE_JOB_ID;

  if (needsCoverageJob) {
    issues.push("required check job depends on coverage diagnostic");
  }

  return issues;
}

test("Backend CI executes coverage as an independent nonblocking diagnostic", () => {
  const workflow = loadYaml(readWorkflow()) as Workflow;

  assert.deepEqual(validateCoverageDiagnostic(workflow), []);
});

test("Backend CI coverage diagnostic rejects contract mutations", () => {
  const workflow = loadYaml(readWorkflow()) as Workflow;

  assert.ok(
    validateCoverageDiagnostic(
      mutateWorkflow(workflow, (candidate) => {
        const step = candidate.jobs[COVERAGE_JOB_ID].steps!.find(
          (item) => item.name === COVERAGE_STEP_NAME,
        )!;
        step["continue-on-error"] = false;
      }),
    ).includes("coverage diagnostic failure is blocking"),
  );

  assert.ok(
    validateCoverageDiagnostic(
      mutateWorkflow(workflow, (candidate) => {
        const steps = candidate.jobs[COVERAGE_JOB_ID].steps!;
        candidate.jobs[COVERAGE_JOB_ID].steps = steps.filter(
          (step) => step.name !== COVERAGE_STEP_NAME,
        );
      }),
    ).includes("coverage diagnostic step missing"),
  );

  assert.ok(
    validateCoverageDiagnostic(
      mutateWorkflow(workflow, (candidate) => {
        const step = candidate.jobs[COVERAGE_JOB_ID].steps!.find(
          (item) => item.name === COVERAGE_STEP_NAME,
        )!;
        step.run = "pnpm test";
      }),
    ).includes("coverage diagnostic does not run test:coverage"),
  );

  assert.ok(
    validateCoverageDiagnostic(
      mutateWorkflow(workflow, (candidate) => {
        const requiredNeeds = candidate.jobs[REQUIRED_CHECK_JOB_ID].needs!;
        candidate.jobs[REQUIRED_CHECK_JOB_ID].needs = [
          ...(Array.isArray(requiredNeeds) ? requiredNeeds : [requiredNeeds]),
          COVERAGE_JOB_ID,
        ];
      }),
    ).includes("required check job depends on coverage diagnostic"),
  );

  assert.ok(
    validateCoverageDiagnostic(
      mutateWorkflow(workflow, (candidate) => {
        delete candidate.jobs[COVERAGE_JOB_ID].services;
      }),
    ).includes("coverage diagnostic does not provision its pinned PostgreSQL image"),
  );

  assert.ok(
    validateCoverageDiagnostic(
      mutateWorkflow(workflow, (candidate) => {
        candidate.jobs[COVERAGE_JOB_ID].steps = candidate.jobs[COVERAGE_JOB_ID].steps!.filter(
          (step) => step.run !== "pnpm db:migrate",
        );
      }),
    ).includes("coverage diagnostic does not run database migrations"),
  );
});

// WBR-04b (VET-10): structural (real YAML parse, not string matching) proof
// that the lint step is inside the SAME job the required "validate-backend"
// check aggregates, that it actually invokes lint:backend, and that nothing
// makes it tolerate a failure or skip in a normal run.
const HEAVY_JOB_ID = "validate-backend";
const REQUIRED_CHECK_JOB_ID = "backend-check";
const LINT_STEP_NAME = "Lint backend";
const LINT_COMMAND = "pnpm lint:backend";

function validateLintGate(workflow: Workflow): string[] {
  const issues: string[] = [];
  const heavyJob = workflow.jobs[HEAVY_JOB_ID];
  const requiredCheckJob = workflow.jobs[REQUIRED_CHECK_JOB_ID];
  const lintStep = heavyJob?.steps?.find(
    (step) => step.name === LINT_STEP_NAME,
  );

  if (!lintStep) {
    issues.push("lint step missing from the required heavy job");
    return issues;
  }

  if (lintStep.run !== LINT_COMMAND) {
    issues.push("lint step does not run lint:backend");
  }
  if ("continue-on-error" in lintStep) {
    issues.push("lint step tolerates failure");
  }
  if ("if" in lintStep) {
    issues.push("lint step is conditionally skipped");
  }

  const requiredNeeds = requiredCheckJob?.needs;
  const needsHeavyJob = Array.isArray(requiredNeeds)
    ? requiredNeeds.includes(HEAVY_JOB_ID)
    : requiredNeeds === HEAVY_JOB_ID;

  if (!needsHeavyJob) {
    issues.push("required check job no longer depends on the heavy job");
  }

  return issues;
}

function mutateWorkflow(
  workflow: Workflow,
  apply: (candidate: Workflow) => void,
): Workflow {
  const candidate = structuredClone(workflow);
  apply(candidate);
  return candidate;
}

test("Backend CI lint step is a real, unconditional, blocking step inside the required heavy job", () => {
  const workflow = loadYaml(readWorkflow()) as Workflow;

  assert.deepEqual(validateLintGate(workflow), []);
});

test("Backend CI lint gate rejects removal, tolerance, wrong command, wrong job and conditional skip", () => {
  const workflow = loadYaml(readWorkflow()) as Workflow;

  assert.ok(
    validateLintGate(
      mutateWorkflow(workflow, (candidate) => {
        const steps = candidate.jobs[HEAVY_JOB_ID].steps!;
        candidate.jobs[HEAVY_JOB_ID].steps = steps.filter(
          (step) => step.name !== LINT_STEP_NAME,
        );
      }),
    ).includes("lint step missing from the required heavy job"),
  );

  assert.ok(
    validateLintGate(
      mutateWorkflow(workflow, (candidate) => {
        const step = candidate.jobs[HEAVY_JOB_ID].steps!.find(
          (item) => item.name === LINT_STEP_NAME,
        )!;
        step["continue-on-error"] = true;
      }),
    ).includes("lint step tolerates failure"),
  );

  assert.ok(
    validateLintGate(
      mutateWorkflow(workflow, (candidate) => {
        const step = candidate.jobs[HEAVY_JOB_ID].steps!.find(
          (item) => item.name === LINT_STEP_NAME,
        )!;
        step.run = "pnpm typecheck";
      }),
    ).includes("lint step does not run lint:backend"),
  );

  assert.ok(
    validateLintGate(
      mutateWorkflow(workflow, (candidate) => {
        const heavySteps = candidate.jobs[HEAVY_JOB_ID].steps!;
        const lintIndex = heavySteps.findIndex(
          (item) => item.name === LINT_STEP_NAME,
        );
        const [moved] = heavySteps.splice(lintIndex, 1);
        candidate.jobs["generate-sbom"].steps!.push(moved);
      }),
    ).includes("lint step missing from the required heavy job"),
  );

  assert.ok(
    validateLintGate(
      mutateWorkflow(workflow, (candidate) => {
        const step = candidate.jobs[HEAVY_JOB_ID].steps!.find(
          (item) => item.name === LINT_STEP_NAME,
        )!;
        step.if = "${{ false }}";
      }),
    ).includes("lint step is conditionally skipped"),
  );
});

test("the local test Postgres targets the same database and major version as Backend CI", async () => {
  const launcher = pathToFileURL(resolve(process.cwd(), "scripts", "dev", "test-with-local-postgres.mjs")).href;
  const { POSTGRES_PACKAGE, localDatabaseUrl } = (await import(launcher)) as {
    POSTGRES_PACKAGE: { version: string; url: string; sha512: string };
    localDatabaseUrl: (port?: number) => string;
  };
  const { jobs } = loadYaml(readWorkflow()) as Workflow;
  const job = jobs["validate-backend"];

  assert.equal(localDatabaseUrl(), job?.env?.DATABASE_URL);
  // A machine with its own PostgreSQL on 5432 gets another port, never another host or database.
  assert.equal(localDatabaseUrl(55432), localDatabaseUrl().replace(":5432/", ":55432/"));
  assert.equal(new URL(localDatabaseUrl(55432)).hostname, "localhost");
  assert.equal(job?.services?.postgres?.image, `postgres:${POSTGRES_PACKAGE.version.split(".")[0]}`);
  assert.ok(POSTGRES_PACKAGE.url.endsWith(`-${POSTGRES_PACKAGE.version}.tgz`));
  assert.match(POSTGRES_PACKAGE.sha512, /^[A-Za-z0-9+/]{86}==$/);
});
