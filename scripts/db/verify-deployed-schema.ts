// Deploy gate: every table and column declared in drizzle/schema.ts must exist in
// the target database. Read-only. See docs/ops/SCHEMA_DEPLOY_GATE.md.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import postgres from "postgres";

import * as schema from "../../drizzle/schema.ts";

const QUERY_TIMEOUT_MS = 20_000;
const LOG_PREFIX = "[schema-gate]";
// Ordinary and partitioned tables: a view cannot stand in for a table.
export const TABLE_RELKINDS = ["r", "p"];

export type SchemaColumn = { schema: string; table: string; column: string };
export type SchemaCheckMode = "report" | "enforce";

export type SchemaGateDeps = {
  env: Record<string, string | undefined>;
  expected: SchemaColumn[];
  readColumns: (databaseUrl: string, schemas: string[]) => Promise<SchemaColumn[]>;
  log: (line: string) => void;
};

export function collectExpectedColumns(
  moduleExports: Record<string, unknown>,
): SchemaColumn[] {
  return Object.values(moduleExports).flatMap((value) => {
    if (!is(value, PgTable)) {
      return [];
    }

    const config = getTableConfig(value);

    return config.columns.map((column) => ({
      schema: config.schema ?? "public",
      table: config.name,
      column: column.name,
    }));
  });
}

export function findMissingColumns(
  expected: SchemaColumn[],
  actual: SchemaColumn[],
): string[] {
  const key = (c: SchemaColumn) => `${c.schema}.${c.table}.${c.column}`;
  const present = new Set(actual.map(key));

  return expected.map(key).filter((name) => !present.has(name)).sort();
}

export async function runSchemaGate(deps: SchemaGateDeps): Promise<number> {
  const rawMode = deps.env.SCHEMA_CHECK_MODE?.trim() || "report";

  if (rawMode !== "report" && rawMode !== "enforce") {
    deps.log(`${LOG_PREFIX} SCHEMA_CHECK_MODE must be "report" or "enforce".`);
    return 1;
  }

  const mode: SchemaCheckMode = rawMode;
  const fail = (lines: string[]) => {
    for (const line of lines) {
      deps.log(`${LOG_PREFIX} ${line}`);
    }

    if (mode === "report") {
      deps.log(`${LOG_PREFIX} report mode: the deploy is not blocked.`);
      return 0;
    }

    return 1;
  };

  // Same precedence as server/lib/env.ts.
  const databaseUrl =
    deps.env.SUPABASE_DB_URL?.trim() || deps.env.DATABASE_URL?.trim();

  if (!databaseUrl) {
    return fail(["SUPABASE_DB_URL or DATABASE_URL is not set."]);
  }

  if (deps.expected.length === 0) {
    return fail(["No tables found in drizzle/schema.ts."]);
  }

  let actual: SchemaColumn[];

  try {
    actual = await deps.readColumns(databaseUrl, [
      ...new Set(deps.expected.map((c) => c.schema)),
    ]);
  } catch (error) {
    // Only the error code: driver messages can carry host, user or URL.
    const code = (error as { code?: unknown } | null)?.code;
    return fail([
      `Could not read the database catalog (${typeof code === "string" ? code : "unknown error"}).`,
    ]);
  }

  const missing = findMissingColumns(deps.expected, actual);

  if (missing.length > 0) {
    return fail([
      `${missing.length} column(s) declared in drizzle/schema.ts are missing in the database:`,
      ...missing.map((name) => `  - ${name}`),
      "Apply the pending SQL migration and deploy again.",
    ]);
  }

  deps.log(
    `${LOG_PREFIX} OK: ${deps.expected.length} columns present (mode=${mode}).`,
  );
  return 0;
}

// pg_attribute, not information_schema.columns: the latter hides columns the
// connected role has no privileges on.
async function readCatalogColumns(
  databaseUrl: string,
  schemas: string[],
): Promise<SchemaColumn[]> {
  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
    connect_timeout: 10,
  });
  let timer: NodeJS.Timeout | undefined;

  try {
    const query = sql<SchemaColumn[]>`
      select n.nspname as "schema", c.relname as "table", a.attname as "column"
      from pg_catalog.pg_attribute a
      join pg_catalog.pg_class c on c.oid = a.attrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ${sql(schemas)}
        and c.relkind in ${sql(TABLE_RELKINDS)}
        and a.attnum > 0
        and not a.attisdropped
    `;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(Object.assign(new Error("timeout"), { code: "QUERY_TIMEOUT" })),
        QUERY_TIMEOUT_MS,
      );
    });

    return [...(await Promise.race([query, timeout]))];
  } finally {
    clearTimeout(timer);
    await sql.end({ timeout: 5 });
  }
}

const entryPoint = process.argv[1];

if (entryPoint && import.meta.url === pathToFileURL(resolve(entryPoint)).href) {
  process.exitCode = await runSchemaGate({
    env: process.env,
    expected: collectExpectedColumns(schema),
    readColumns: readCatalogColumns,
    log: (line) => console.log(line),
  });
}
