import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import test from "node:test";
import ts from "typescript";
import { readSourceFile, listSourceFiles } from "../helpers/tracked-source-files.ts";

const root = process.cwd();
const feature = "server/features/reports";
const domain = `${feature}/domain`;
const application = `${feature}/application`;
const ports = `${application}/ports`;
const infrastructure = `${feature}/infrastructure`;
const composition = `${feature}/composition`;
const workflow = `${infrastructure}/db-report-workflow.ts`;
const workflowShim = "server/db-report-workflow.ts";
const shim = "server/lib/report-workflow-communication.ts";
const route = "server/routes/admin-report-workflow.fastify.ts";

const expectedApplication = [
  `${application}/README.md`,
  `${application}/index.ts`,
  `${application}/report-command-use-cases.ts`,
  `${application}/report-query-use-cases.ts`,
  `${application}/report-route-service.ts`,
  `${application}/report-workflow-communication.ts`,
  `${ports}/index.ts`,
  `${ports}/report-command-repository.ts`,
  `${ports}/report-query-repository.ts`,
  `${ports}/report-workflow-data-port.ts`,
  `${ports}/report-workflow-notification-port.ts`,
] as const;
const expectedInfrastructure = [
  `${infrastructure}/README.md`,
  `${infrastructure}/index.ts`,
  `${infrastructure}/db-report-workflow.ts`,
  `${infrastructure}/report-command-repository.ts`,
  `${infrastructure}/report-pdf-seal.ts`,
  `${infrastructure}/report-query-repository.ts`,
  `${infrastructure}/report-seal-code.ts`,
  `${infrastructure}/report-seal-repository.ts`,
  `${infrastructure}/report-workflow-data-adapter.ts`,
  `${infrastructure}/report-workflow-notification-adapter.ts`,
] as const;
const expectedComposition = [
  `${composition}/README.md`,
  `${composition}/index.ts`,
  `${composition}/report-command-composition.ts`,
  `${composition}/report-query-composition.ts`,
  `${composition}/report-route-composition.ts`,
  `${composition}/report-seal-composition.ts`,
  `${composition}/report-upload-persistence-composition.ts`,
  `${composition}/report-workflow-communication-composition.ts`,
] as const;

type ImportReference = {
  specifier: string;
  typeOnly: boolean;
};

function repoPath(path: string): string {
  return path.replaceAll("\\", "/");
}

function read(path: string): string {
  return readSourceFile(path).replace(/^\uFEFF/, "");
}

function walk(directory: string): string[] {
  const absolute = resolve(root, directory);
  if (!existsSync(absolute)) {
    return [];
  }

  return listSourceFiles(absolute).map((file) => `${directory}/${file}`);
}

function imports(path: string): ImportReference[] {
  const source = ts.createSourceFile(
    path,
    read(path),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const result: ImportReference[] = [];

  source.forEachChild((node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      result.push({
        specifier: node.moduleSpecifier.text,
        typeOnly:
          ts.isImportDeclaration(node) &&
          !!node.importClause?.isTypeOnly,
      });
    }

    if (
      ts.isExpressionStatement(node) &&
      ts.isCallExpression(node.expression) &&
      node.expression.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const argument = node.expression.arguments[0];
      if (argument && ts.isStringLiteral(argument)) {
        result.push({ specifier: argument.text, typeOnly: false });
      }
    }
  });

  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const argument = node.arguments[0];
      if (argument && ts.isStringLiteral(argument)) {
        result.push({ specifier: argument.text, typeOnly: false });
      }
    }
    node.forEachChild(visit);
  }
  visit(source);

  return result.filter(
    (reference, index) =>
      result.findIndex(
        (candidate) =>
          candidate.specifier === reference.specifier &&
          candidate.typeOnly === reference.typeOnly,
      ) === index,
  );
}

function target(path: string, specifier: string): string {
  if (!specifier.startsWith(".")) {
    return specifier;
  }
  const resolved = repoPath(relative(root, resolve(root, dirname(path), specifier)));
  if (resolved.endsWith(".ts")) {
    return resolved;
  }
  if (existsSync(resolve(root, `${resolved}.ts`))) {
    return `${resolved}.ts`;
  }
  return existsSync(resolve(root, `${resolved}/index.ts`))
    ? `${resolved}/index.ts`
    : resolved;
}

test("M40 conserva inventario exacto de application ports infrastructure y composition", () => {
  for (const directory of [application, ports, infrastructure, composition]) {
    assert.equal(existsSync(resolve(root, directory)), true, directory);
  }

  assert.deepEqual(
    walk(application).sort(),
    [...expectedApplication].sort(),
  );
  assert.deepEqual(
    walk(infrastructure).sort(),
    [...expectedInfrastructure].sort(),
  );
  assert.deepEqual(
    walk(composition).sort(),
    [...expectedComposition].sort(),
  );
});

test("domain M36 permanece aislado e intacto frente a capas M37", () => {
  assert.deepEqual(
    walk(domain).sort(),
    [
      `${domain}/README.md`,
      `${domain}/index.ts`,
      `${domain}/report-status.ts`,
      `${domain}/report-study-types.ts`,
      `${domain}/reports.ts`,
    ].sort(),
  );

  const violations: string[] = [];
  for (const path of walk(domain).filter((candidate) => candidate.endsWith(".ts"))) {
    for (const reference of imports(path)) {
      const resolved = target(path, reference.specifier);
      if (
        resolved.startsWith(`${application}/`) ||
        resolved.startsWith(`${infrastructure}/`) ||
        resolved.startsWith(`${composition}/`)
      ) {
        violations.push(`${path}: ${reference.specifier}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("application y ports aplican default deny sin DB Drizzle schema ni capas superiores", () => {
  const violations: string[] = [];

  for (const path of walk(application).filter((candidate) => candidate.endsWith(".ts"))) {
    for (const reference of imports(path)) {
      const resolved = target(path, reference.specifier);
      if (
        !resolved.startsWith(`${application}/`) &&
        !(
          [
            `${application}/report-command-use-cases.ts`,
            `${application}/report-query-use-cases.ts`,
          ].includes(path) &&
          resolved === `${domain}/index.ts`
        )
      ) {
        violations.push(`${path}: dependency not allowed "${reference.specifier}"`);
      }
    }

    const source = read(path).toLowerCase();
    for (const marker of [
      "drizzle",
      "schema.ts",
      "db.ts",
      "fastify",
      "infrastructure",
      "composition",
      "auth",
      "email",
      "cors",
      "rate-limit",
      "supabase",
      "node:fs",
      "node:http",
      "process.",
      "fetch(",
    ]) {
      if (source.includes(marker)) {
        violations.push(`${path}: forbidden marker ${marker}`);
      }
    }
    if (
      path !== `${application}/report-route-service.ts` &&
      source.includes("audit")
    ) {
      violations.push(`${path}: forbidden marker audit`);
    }
  }

  assert.deepEqual(violations, []);
});

test("infrastructure implementa ambos puertos y concentra DB schema y tablas", () => {
  const data = read(`${infrastructure}/report-workflow-data-adapter.ts`);
  const notification = read(
    `${infrastructure}/report-workflow-notification-adapter.ts`,
  );

  for (const marker of [
    "createReportWorkflowDataAdapter(): ReportWorkflowDataPort",
    ".from(studyTrackingCases)",
    ".where(eq(studyTrackingCases.reportId, reportId))",
    ".limit(1)",
  ]) {
    assert.ok(data.includes(marker), marker);
  }
  for (const marker of [
    "createReportWorkflowNotificationAdapter(): ReportWorkflowNotificationPort",
    ".insert(studyTrackingNotifications)",
    ".returning({ id: studyTrackingNotifications.id })",
  ]) {
    assert.ok(notification.includes(marker), marker);
  }

  for (const path of [
    ...walk(application),
    ...walk(composition),
  ].filter((candidate) => candidate.endsWith(".ts"))) {
    const source = read(path);
    for (const marker of [
      'from "../../../db.ts"',
      "drizzle-orm",
      "drizzle/schema.ts",
      "studyTrackingCases",
      "studyTrackingNotifications",
    ]) {
      if (
        [
          `${composition}/report-route-composition.ts`,
          `${composition}/report-upload-persistence-composition.ts`,
        ].includes(path) &&
        marker === "drizzle/schema.ts"
      ) {
        continue;
      }
      assert.equal(source.includes(marker), false, `${path}: ${marker}`);
    }
  }
});

test("composition es el unico bridge M37 entre application e infrastructure", () => {
  const bridgeFiles = walk(feature)
    .filter((path) => path.endsWith(".ts"))
    .filter((path) => {
      const targets = imports(path).map((reference) =>
        target(path, reference.specifier)
      );
      return (
        targets.some((resolved) => resolved.startsWith(`${application}/`)) &&
        targets.some((resolved) => resolved.startsWith(`${infrastructure}/`))
      );
    });

  assert.deepEqual(bridgeFiles, [
    `${composition}/report-command-composition.ts`,
    `${composition}/report-query-composition.ts`,
    `${composition}/report-route-composition.ts`,
    `${composition}/report-upload-persistence-composition.ts`,
    `${composition}/report-workflow-communication-composition.ts`,
  ]);
});

test("workflow canónico permanece y M41 retira ambos shims", () => {
  assert.equal(existsSync(resolve(root, workflowShim)), false);
  assert.equal(existsSync(resolve(root, shim)), false);

  const violations = walk("server")
    .filter((path) => path.endsWith(".ts"))
    .filter((path) =>
      imports(path)
        .map((reference) => target(path, reference.specifier))
        .includes(workflowShim)
    );
  assert.deepEqual(violations, []);
});

test("ruta admin consume composition M39 y conserva transporte", () => {
  const targets = imports(route).map((reference) =>
    target(route, reference.specifier)
  );

  assert.ok(targets.includes(`${composition}/index.ts`));
  assert.ok(targets.includes(`${infrastructure}/index.ts`));
  assert.equal(targets.includes(workflowShim), false);

  const source = read(route);
  for (const marker of [
    'app.options("/", optionsHandler);',
    'app.options("/:id/stage", optionsHandler);',
    'app.options("/:id/special-stain", optionsHandler);',
    'app.get<{ Querystring: WorkflowQuery }>("/",',
    '"/:id/stage"',
    '"/:id/special-stain"',
    "enforceTrustedOrigin(request, reply, allowedOrigins)",
    "authenticateFastifyAdmin",
    "createAdminReportWorkflowRouteComposition",
  ]) {
    assert.ok(source.includes(marker), marker);
  }
});

test("fastify app conserva el registro actual sin imports M37", () => {
  const path = "server/fastify-app.ts";
  const source = read(path);
  const targets = imports(path).map((reference) =>
    target(path, reference.specifier)
  );

  assert.equal(
    targets.includes("server/routes/admin-report-workflow.fastify.ts"),
    true,
  );
  assert.ok(
    source.includes(
      'await app.register(adminReportWorkflowNativeRoutes, {\n    prefix: "/api/admin/report-workflow",',
    ),
  );
  assert.deepEqual(
    targets.filter((resolved) => resolved.startsWith(`${application}/`) ||
      resolved.startsWith(`${infrastructure}/`) ||
      resolved.startsWith(`${composition}/`)),
    [],
  );
});

test("M39 conserva route service y M40 agrega queries después de M41", () => {
  assert.equal(existsSync(resolve(root, workflow)), true);
  assert.equal(
    existsSync(resolve(root, `${infrastructure}/db-report-workflow.ts`)),
    true,
  );

  for (const path of [
    `${application}/report-command-use-cases.ts`,
    `${application}/report-route-service.ts`,
    `${ports}/report-command-repository.ts`,
    `${infrastructure}/report-command-repository.ts`,
    `${composition}/report-command-composition.ts`,
    `${composition}/report-route-composition.ts`,
  ]) {
    assert.equal(existsSync(resolve(root, path)), true, path);
  }
  const forbiddenFiles = walk(feature).filter((path) =>
    /handlers?|controllers?/i.test(
      path.slice(feature.length + 1),
    ),
  );
  assert.deepEqual(forbiddenFiles, []);
});

test("contrato resultado exacto y errores sin catch permanecen en application", () => {
  const source = read(`${application}/report-workflow-communication.ts`);
  const typeStart = source.indexOf(
    "export type ReportWorkflowCommunicationResult = {",
  );
  const typeEnd = source.indexOf("\n};", typeStart);

  assert.notEqual(typeStart, -1);
  assert.equal(
    source.slice(typeStart, typeEnd + 3),
    [
      "export type ReportWorkflowCommunicationResult = {",
      "  notificationCreated: boolean;",
      "  notificationId: number | null;",
      "  warning: string | null;",
      "};",
    ].join("\n"),
  );
  assert.equal(/\b(?:try|catch)\b/.test(source), false);
});

test("adapters excluyen console audit email auth CORS y rate limit", () => {
  for (const path of walk(infrastructure).filter((candidate) => candidate.endsWith(".ts"))) {
    const source = read(path).toLowerCase();
    for (const marker of [
      "console.",
      "audit",
      "email",
      "auth",
      "cors",
      "rate-limit",
      "fastify",
    ]) {
      if (
        path === `${infrastructure}/db-report-workflow.ts` &&
        marker === "console."
      ) {
        continue;
      }
      assert.equal(source.includes(marker), false, `${path}: ${marker}`);
    }
  }
});

test("best effort catch y logging seguro permanecen en los owners autorizados", () => {
  const workflowSource = read(workflow);
  assert.ok(workflowSource.includes("} catch (error) {"));
  assert.ok(
    workflowSource.includes(
      'errorName: error instanceof Error ? error.name : "unknown_error"',
    ),
  );
  assert.equal(workflowSource.includes("error.message"), false);
  assert.equal(workflowSource.includes("error.stack"), false);

  const catches = walk(feature)
    .filter((path) => path.endsWith(".ts"))
    .filter((path) => /\bcatch\b/.test(read(path)));
  // El sello es un agregado: si falta la tabla o el PDF no admite cambios, el
  // informe se entrega igual y la composition lo registra.
  assert.deepEqual(catches, [
    `${application}/report-route-service.ts`,
    `${composition}/report-seal-composition.ts`,
    `${composition}/report-upload-persistence-composition.ts`,
    `${infrastructure}/db-report-workflow.ts`,
    `${infrastructure}/report-command-repository.ts`,
    `${infrastructure}/report-pdf-seal.ts`,
  ]);
  // 3 de la compensacion de Storage (verificacion, borrado y captura del fallo
  // de persistencia); la notificacion best-effort vive ahora en la composition.
  assert.equal(
    read(`${application}/report-route-service.ts`).match(/\bcatch\s*\(/g)
      ?.length,
    3,
  );
  // El runner reclasifica el commit ambiguo y el escritor de la notificacion
  // devuelve su fallo en lugar de lanzarlo: dos catch, uno por cada contrato.
  assert.equal(
    read(`${composition}/report-upload-persistence-composition.ts`).match(
      /\bcatch\s*\(/g,
    )?.length,
    2,
  );
  assert.equal(
    read(`${infrastructure}/db-report-workflow.ts`).match(/\bcatch\s*\(/g)
      ?.length,
    1,
  );
  const commandRepository = read(
    `${infrastructure}/report-command-repository.ts`,
  );
  assert.equal(commandRepository.match(/\bcatch\s*\(/g)?.length, 1);
  assert.ok(
    commandRepository.includes(
      '(candidate as { code?: unknown }).code === "42703"',
    ),
  );
});
