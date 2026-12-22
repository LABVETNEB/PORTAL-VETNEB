import test from "node:test";
import assert from "node:assert/strict";
import { relative, resolve } from "node:path";
import { readSourceFile } from "../../../helpers/tracked-source-files.ts";

const migrationPath = resolve(
  process.cwd(),
  "drizzle",
  "migrations",
  "0034_account_disable_schema.sql",
);
const journalPath = resolve(
  process.cwd(),
  "drizzle",
  "migrations",
  "meta",
  "_journal.json",
);
const schemaPath = resolve(process.cwd(), "drizzle", "schema.ts");

function readText(path: string) {
  return readSourceFile(relative(process.cwd(), path));
}

function sqlStatements(source: string) {
  return source
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
}

const TABLES = ["admin_users", "clinic_users", "clinics"];

test("0034 es aditiva: sin DROP, DELETE, UPDATE, TRUNCATE ni cambio de tipo", () => {
  const sql = sqlStatements(readText(migrationPath));

  assert.doesNotMatch(sql, /\bDROP\b/i);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);
  assert.doesNotMatch(sql, /\bUPDATE\b/i);
  assert.doesNotMatch(sql, /\bALTER\s+COLUMN\b/i);
  assert.doesNotMatch(sql, /\bTRUNCATE\b/i);
});

test("0034 es re-ejecutable: ADD COLUMN con IF NOT EXISTS y restricciones condicionadas", () => {
  const sql = sqlStatements(readText(migrationPath));

  for (const statement of sql.match(/ADD COLUMN[^\n]*/g) ?? []) {
    assert.match(statement, /IF NOT EXISTS/, statement);
  }
  for (const table of TABLES) {
    assert.match(sql, new RegExp(`conname = '${table}_disabled_reason_code_check'`));
  }
});

test("0034 agrega las tres columnas nullable, sin default ni NOT NULL, a las tres tablas", () => {
  const sql = sqlStatements(readText(migrationPath));

  for (const table of TABLES) {
    const start = sql.indexOf(`ALTER TABLE "${table}"\n  ADD COLUMN`);

    assert.ok(start >= 0, table);

    const block = sql.slice(start, sql.indexOf(";", start));

    assert.match(block, /"disabled_at" timestamp,/);
    assert.match(block, /"disabled_by_admin_user_id" integer/);
    assert.match(block, /REFERENCES "admin_users" \("id"\) ON DELETE SET NULL/);
    assert.match(block, /"disabled_reason_code" varchar\(32\)/);
    assert.doesNotMatch(block, /NOT NULL/);
    assert.doesNotMatch(block, /DEFAULT/);
  }
});

test("0034 limita el motivo a códigos cerrados y no valida filas existentes", () => {
  const sql = sqlStatements(readText(migrationPath));

  assert.match(
    sql,
    /IN\s+\('security_incident', 'offboarding', 'billing', 'requested', 'other'\)\) NOT VALID/,
  );
  assert.doesNotMatch(sql, /disabled_reason_code" text/);
});

test("0034 documenta el rollback y su advertencia", () => {
  const source = readText(migrationPath);

  for (const table of ["clinics", "clinic_users", "admin_users"]) {
    assert.match(source, new RegExp(`--   ALTER TABLE "${table}"`));
  }
  assert.match(source, /reactiva de\s*\n--\s*hecho las cuentas deshabilitadas/);
});

test("0034 está registrada en el journal con idx 34, posterior a 0033", () => {
  const journal = JSON.parse(readText(journalPath)) as {
    entries?: Array<{ idx?: number; tag?: string; when?: number }>;
  };
  const entries = journal.entries ?? [];
  const entry = entries.find((c) => c.tag === "0034_account_disable_schema");
  const previous = entries.find((c) => c.tag === "0033_admin_mfa_schema");

  assert.ok(entry, "el journal no registra 0034_account_disable_schema");
  assert.equal(entry?.idx, 34);
  assert.ok((entry?.when ?? 0) > (previous?.when ?? Infinity));
});

test("drizzle/schema.ts refleja las columnas y el catálogo de motivos", () => {
  const schema = readText(schemaPath);

  const occurrences = (needle: string) => schema.split(needle).length - 1;

  for (const needle of [
    'timestamp("disabled_at"',
    'integer("disabled_by_admin_user_id")',
    'varchar("disabled_reason_code", { length: 32 })',
  ]) {
    assert.equal(occurrences(needle), 3, needle);
  }
  assert.match(schema, /ACCOUNT_DISABLE_REASON_CODES = \[\s*"security_incident",\s*"offboarding",\s*"billing",\s*"requested",\s*"other",\s*\] as const/);
});

test("0034: las rutas de login y de auth no escriben el estado de deshabilitación", () => {
  const files = [
    "server/routes/admin-auth.fastify.ts",
    "server/routes/auth.fastify.ts",
    "server/lib/fastify-admin-auth.ts",
    "server/lib/fastify-clinic-auth.ts",
  ];

  for (const file of files) {
    const source = readText(resolve(process.cwd(), file));

    assert.doesNotMatch(source, /disabledAt|disabledBy|disabledReason|disabled_at/, file);
  }
});
