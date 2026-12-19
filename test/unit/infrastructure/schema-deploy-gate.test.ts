import assert from "node:assert/strict";
import test from "node:test";

import * as schema from "../../../drizzle/schema.ts";
import {
  collectExpectedColumns,
  findMissingColumns,
  runSchemaGate,
  TABLE_RELKINDS,
  type SchemaColumn,
  type SchemaGateDeps,
} from "../../../scripts/db/verify-deployed-schema.ts";

const URL_A = "postgresql://synthetic_a:pw_a@127.0.0.1:1/db_a";
const URL_B = "postgresql://synthetic_b:pw_b@127.0.0.1:1/db_b";

const EXPECTED: SchemaColumn[] = [
  { schema: "public", table: "admin_sessions", column: "id" },
  { schema: "public", table: "admin_sessions", column: "mfa_verified_at" },
];

async function run(overrides: Partial<SchemaGateDeps> = {}) {
  const lines: string[] = [];
  const code = await runSchemaGate({
    env: { DATABASE_URL: URL_A, SCHEMA_CHECK_MODE: "enforce" },
    expected: EXPECTED,
    readColumns: async () => EXPECTED,
    log: (line) => lines.push(line),
    ...overrides,
  });

  return { code, output: lines.join("\n") };
}

test("GATE-01: expected columns are derived from the Drizzle schema", () => {
  const names = collectExpectedColumns(schema).map((c) => `${c.table}.${c.column}`);

  assert.ok(names.includes("admin_sessions.mfa_verified_at"));
  assert.ok(names.includes("admin_auth_challenges.token_digest"));
  assert.equal(new Set(names).size, names.length);
});

test("GATE-02: missing columns are listed; extra ones are ignored", () => {
  const extra = { schema: "public", table: "legacy", column: "old" };

  assert.deepEqual(findMissingColumns(EXPECTED, [EXPECTED[0], extra]), [
    "public.admin_sessions.mfa_verified_at",
  ]);
});

test("GATE-03: enforce passes with a complete schema", async () => {
  const { code } = await run();

  assert.equal(code, 0);
});

test("GATE-04: enforce blocks a missing column", async () => {
  const { code, output } = await run({ readColumns: async () => [EXPECTED[0]] });

  assert.equal(code, 1);
  assert.match(output, /public\.admin_sessions\.mfa_verified_at/);
});

test("GATE-05: report is the default and never blocks", async () => {
  const { code, output } = await run({
    env: { DATABASE_URL: URL_A },
    readColumns: async () => [],
  });

  assert.equal(code, 0);
  assert.match(output, /report mode/);
});

test("GATE-06: an unknown mode fails closed", async () => {
  const { code } = await run({
    env: { DATABASE_URL: URL_A, SCHEMA_CHECK_MODE: "enfroce" },
  });

  assert.equal(code, 1);
});

test("GATE-07: enforce blocks without a database URL", async () => {
  const { code } = await run({ env: { SCHEMA_CHECK_MODE: "enforce" } });

  assert.equal(code, 1);
});

test("GATE-08: a read failure blocks and leaks neither URL nor message", async () => {
  const { code, output } = await run({
    readColumns: async () => {
      throw Object.assign(new Error(`cannot reach ${URL_A}`), { code: "ECONNREFUSED" });
    },
  });

  assert.equal(code, 1);
  assert.match(output, /ECONNREFUSED/);
  assert.ok(!output.includes("synthetic_a"));
});

test("GATE-09: SUPABASE_DB_URL takes precedence, as in the backend", async () => {
  let used = "";

  await run({
    env: { SUPABASE_DB_URL: URL_B, DATABASE_URL: URL_A },
    readColumns: async (databaseUrl) => {
      used = databaseUrl;
      return EXPECTED;
    },
  });

  assert.equal(used, URL_B);
});

test("GATE-10: an empty schema does not pass as compatible", async () => {
  const { code } = await run({ expected: [] });

  assert.equal(code, 1);
});

test("GATE-11: views and foreign relations do not count as tables", () => {
  assert.deepEqual(TABLE_RELKINDS, ["r", "p"]);
});
