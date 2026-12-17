import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { readSourceFile } from "../../../helpers/tracked-source-files.ts";

const migrationPath = resolve(
  process.cwd(),
  "drizzle",
  "migrations",
  "0033_admin_mfa_schema.sql",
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

test("0033 es aditiva: sin DROP, DELETE, UPDATE ni cambios de tipo sobre datos existentes", () => {
  assert.ok(existsSync(migrationPath), "falta 0033_admin_mfa_schema.sql");
  const sql = sqlStatements(readText(migrationPath));

  assert.doesNotMatch(sql, /\bDROP\b/i);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);
  assert.doesNotMatch(sql, /\bUPDATE\b/i);
  assert.doesNotMatch(sql, /\bALTER\s+COLUMN\b/i);
  assert.doesNotMatch(sql, /\bTRUNCATE\b/i);
});

test("0033 es re-ejecutable: todo CREATE y ADD COLUMN usa IF NOT EXISTS", () => {
  const sql = sqlStatements(readText(migrationPath));

  for (const statement of sql.match(/CREATE (?:UNIQUE )?(?:TABLE|INDEX)[^\n]*/g) ?? []) {
    assert.match(statement, /IF NOT EXISTS/, statement);
  }
  for (const statement of sql.match(/ADD COLUMN[^\n]*/g) ?? []) {
    assert.match(statement, /IF NOT EXISTS/, statement);
  }
});

test("0033 crea las tres tablas MFA con sus restricciones", () => {
  const sql = sqlStatements(readText(migrationPath));

  assert.match(sql, /CREATE TABLE IF NOT EXISTS "admin_mfa_credentials"/);
  assert.match(sql, /"credential_id" text NOT NULL/);
  assert.match(sql, /"public_key" text NOT NULL/);
  assert.match(sql, /"sign_count" bigint NOT NULL DEFAULT 0/);
  assert.match(sql, /admin_mfa_credentials_credential_id_unique/);
  assert.match(sql, /"sign_count" <= 4294967295/);
  assert.match(sql, /"revoked_at" timestamp/);

  assert.match(sql, /CREATE TABLE IF NOT EXISTS "admin_mfa_recovery_codes"/);
  assert.match(sql, /"code_digest" varchar\(64\) NOT NULL/);
  assert.match(sql, /admin_mfa_recovery_codes_code_digest_unique/);

  assert.match(sql, /CREATE TABLE IF NOT EXISTS "admin_auth_challenges"/);
  assert.match(sql, /"token_digest" varchar\(64\) NOT NULL/);
  assert.match(sql, /admin_auth_challenges_token_digest_unique/);
  assert.match(
    sql,
    /"purpose" IN \('login', 'register', 'step_up', 'recovery', 'operator_enrollment'\)/,
  );
  assert.match(sql, /"expires_at" timestamp NOT NULL/);
});

test("0033 no guarda secretos en claro: sin columnas de código, secreto ni token crudos", () => {
  const sql = sqlStatements(readText(migrationPath));
  const columns = [...sql.matchAll(/^\s+"([a-z_]+)"\s+(?:text|varchar|integer|bigint|boolean|timestamp|uuid|serial)/gm)].map(
    (match) => match[1],
  );

  assert.ok(columns.length > 0);
  for (const column of columns) {
    assert.doesNotMatch(column, /^(code|secret|token|password|totp)$/);
  }
  assert.ok(columns.includes("code_digest"));
  assert.ok(columns.includes("token_digest"));
});

test("0033 agrega columnas nullable a admin_sessions sin default ni backfill", () => {
  const sql = sqlStatements(readText(migrationPath));

  assert.match(sql, /ALTER TABLE "admin_sessions"/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS "mfa_verified_at" timestamp,/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS "mfa_credential_id" integer/);
  assert.match(sql, /REFERENCES "admin_mfa_credentials" \("id"\) ON DELETE SET NULL/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS "step_up_at" timestamp;/);

  const alter = sql.slice(sql.indexOf('ALTER TABLE "admin_sessions"'));
  const alterBlock = alter.slice(0, alter.indexOf(";"));
  assert.doesNotMatch(alterBlock, /NOT NULL/);
  assert.doesNotMatch(alterBlock, /DEFAULT/);
});

test("0033 no toca admin_users, clinic_users ni clinics (la deshabilitación es 19h)", () => {
  const sql = sqlStatements(readText(migrationPath));

  assert.doesNotMatch(sql, /ALTER TABLE "(admin_users|clinic_users|clinics)"/);
  assert.doesNotMatch(sql, /disabled_at/);
});

test("0033 documenta el rollback en orden de dependencias", () => {
  const source = readText(migrationPath);
  const order = [
    'DROP TABLE IF EXISTS "admin_auth_challenges"',
    'ALTER TABLE "admin_sessions"',
    'DROP TABLE IF EXISTS "admin_mfa_recovery_codes"',
    'DROP TABLE IF EXISTS "admin_mfa_credentials"',
  ].map((needle) => source.lastIndexOf(needle));

  for (const index of order) {
    assert.ok(index > 0, "falta un paso del rollback documentado");
  }
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test("0033 está registrada en el journal con idx 33", () => {
  const journal = JSON.parse(readText(journalPath)) as {
    entries?: Array<{ idx?: number; tag?: string }>;
  };
  const entry = (journal.entries ?? []).find(
    (candidate) => candidate.tag === "0033_admin_mfa_schema",
  );

  assert.ok(entry, "el journal no registra 0033_admin_mfa_schema");
  assert.equal(entry?.idx, 33);
});

test("drizzle/schema.ts refleja las tablas y columnas de 0033", () => {
  const schema = readText(schemaPath);

  assert.match(schema, /pgTable\(\s*"admin_mfa_credentials"/);
  assert.match(schema, /pgTable\(\s*"admin_mfa_recovery_codes"/);
  assert.match(schema, /pgTable\(\s*"admin_auth_challenges"/);
  assert.match(schema, /signCount: bigint\("sign_count", \{ mode: "number" \}\)/);
  assert.match(schema, /mfaVerifiedAt: timestamp\("mfa_verified_at"/);
  assert.match(schema, /mfaCredentialId: integer\("mfa_credential_id"\)/);
  assert.match(schema, /stepUpAt: timestamp\("step_up_at"/);
  assert.match(schema, /ADMIN_AUTH_CHALLENGE_PURPOSES/);
});

test("0033 no introdujo lecturas ni escrituras en el backend (schema-only)", () => {
  const files = [
    "server/db.ts",
    "server/routes/admin-auth.fastify.ts",
    "server/routes/auth.fastify.ts",
    "server/lib/fastify-admin-auth.ts",
  ];

  for (const file of files) {
    const source = readText(resolve(process.cwd(), file));
    assert.doesNotMatch(source, /adminMfaCredentials|adminMfaRecoveryCodes|adminAuthChallenges/, file);
    assert.doesNotMatch(source, /mfaVerifiedAt|mfaCredentialId|stepUpAt/, file);
  }
});
