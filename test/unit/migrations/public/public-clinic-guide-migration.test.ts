import test from "node:test";
import assert from "node:assert/strict";
import { readSourceFile } from "../../../helpers/tracked-source-files.ts";

const source = readSourceFile("drizzle/migrations/0035_public_clinic_guide.sql");
const sql = source
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n");

test("0035 sólo agrega dos tablas y un índice, y se puede volver a ejecutar", () => {
  assert.equal(sql.match(/\b(DROP|TRUNCATE|UPDATE|ALTER|INSERT)\b|\bDELETE\s+FROM\b/i), null);
  assert.deepEqual(sql.match(/CREATE [^"]*"[^"]+"/g), [
    'CREATE TABLE IF NOT EXISTS "clinic_public_attention"',
    'CREATE TABLE IF NOT EXISTS "public_guide_daily_metrics"',
    'CREATE INDEX IF NOT EXISTS "clinic_public_search_text_vector_idx"',
  ]);
  assert.match(sql, /REFERENCES "clinics" \("id"\) ON DELETE CASCADE/);
});

test("0035 no guarda ningún dato del visitante", () => {
  const metrics = sql.slice(sql.indexOf('"public_guide_daily_metrics"'), sql.indexOf("clinic_public_search_text"));

  assert.deepEqual(
    [...metrics.matchAll(/^ {2}"(\w+)"/gm)].map(([, column]) => column),
    ["day", "event", "subject", "count"],
  );
});

test("0035 documenta el rollback y está en el journal después de 0034", () => {
  for (const line of [
    'DROP TABLE IF EXISTS "public_guide_daily_metrics"',
    'DROP TABLE IF EXISTS "clinic_public_attention"',
    'DROP INDEX IF EXISTS "clinic_public_search_text_vector_idx"',
  ]) {
    assert.ok(source.includes(`--   ${line};`), line);
  }

  const { entries } = JSON.parse(readSourceFile("drizzle/migrations/meta/_journal.json")) as {
    entries: Array<{ idx: number; tag: string; when: number }>;
  };
  const [previous, entry] = entries.slice(34, 36);

  assert.deepEqual([previous.tag, entry.tag, entry.idx], [
    "0034_account_disable_schema",
    "0035_public_clinic_guide",
    35,
  ]);
  assert.ok(entry.when > previous.when);
});
