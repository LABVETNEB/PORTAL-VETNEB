import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile } from "../../../helpers/tracked-source-files.ts";

const source = readSourceFile("drizzle/migrations/0036_report_seals_push_subscriptions.sql");
const sql = source
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n");

test("0036 sólo agrega dos tablas y sus índices, y se puede volver a ejecutar", () => {
  assert.equal(sql.match(/\b(DROP|TRUNCATE|UPDATE|ALTER|INSERT)\b|\bDELETE\s+FROM\b/i), null);
  assert.deepEqual(sql.match(/CREATE [^"]*"[^"]+"/g), [
    'CREATE TABLE IF NOT EXISTS "report_seals"',
    'CREATE TABLE IF NOT EXISTS "push_subscriptions"',
    'CREATE INDEX IF NOT EXISTS "push_subscriptions_clinic_user_id_idx"',
    'CREATE INDEX IF NOT EXISTS "push_subscriptions_particular_token_id_idx"',
  ]);
  assert.match(sql, /CHECK \(num_nonnulls\("clinic_user_id", "particular_token_id"\) = 1\)/);
});

test("0036 documenta el rollback y está en el journal después de 0035", () => {
  for (const table of ["push_subscriptions", "report_seals"]) {
    assert.ok(source.includes(`--   DROP TABLE IF EXISTS "${table}";`), table);
  }

  const { entries } = JSON.parse(readSourceFile("drizzle/migrations/meta/_journal.json")) as {
    entries: Array<{ idx: number; tag: string; when: number }>;
  };
  const [previous, entry] = entries.slice(-2);

  assert.deepEqual([previous.tag, entry.tag, entry.idx], [
    "0035_public_clinic_guide",
    "0036_report_seals_push_subscriptions",
    36,
  ]);
  assert.ok(entry.when > previous.when);
});

test("el arranque exige cada tabla nueva y nombra la migración que la crea", () => {
  const preflight = readSourceFile("server/preflight.ts");

  for (const migration of ["0035_public_clinic_guide", "0036_report_seals_push_subscriptions"]) {
    const sql = readSourceFile(`drizzle/migrations/${migration}.sql`);
    const tables = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS "(\w+)"/g)].map(([, name]) => name);

    assert.ok(tables.length > 0, migration);
    for (const table of tables) assert.ok(preflight.includes(`${table}: "${migration}"`), table);
  }
});
