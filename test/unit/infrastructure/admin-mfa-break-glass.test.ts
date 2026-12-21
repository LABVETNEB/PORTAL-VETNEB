import assert from "node:assert/strict";
import test from "node:test";

import {
  runBreakGlass,
  type BreakGlassDeps,
  type BreakGlassTransaction,
} from "../../../scripts/security/admin-mfa-break-glass.ts";

const URL_A = "postgresql://synthetic_a:pw_a@127.0.0.1:1/db_a";
const BASE = [
  "--username",
  "admin1",
  "--reason",
  "lost_authenticator",
  "--environment",
  "staging",
  "--operator",
  "nico",
];

function harness(known = true) {
  const calls: string[] = [];
  const audits: Array<Record<string, unknown>> = [];
  const urls: string[] = [];
  const issued: string[] = [];
  const tx: BreakGlassTransaction = {
    async lockAdmin() {
      calls.push("lock");
      return known ? { id: 7 } : null;
    },
    async count() {
      calls.push("count");
      return { credentials: 2, sessions: 3, recoveryCodes: 10 };
    },
    async apply() {
      calls.push("apply");
    },
    async issueRecoveryCode(input) {
      calls.push("issue");
      issued.push(input.digest);
    },
    async audit(input) {
      calls.push("audit");
      audits.push(input.metadata);
    },
  };

  async function run(
    argv: string[],
    env: Record<string, string | undefined> = {
      BREAK_GLASS_DATABASE_URL: URL_A,
    },
  ) {
    const lines: string[] = [];
    const deps: BreakGlassDeps = {
      argv,
      env,
      transact: async (url, fn) => {
        urls.push(url);
        return fn(tx);
      },
      now: () => new Date(0),
      log: (line) => lines.push(line),
    };

    return { code: await runBreakGlass(deps), output: lines.join("\n") };
  }

  return { run, calls, audits, urls, issued };
}

test("sin --execute sólo cuenta y no modifica nada", async () => {
  const h = harness();
  const { code, output } = await h.run(BASE);

  assert.equal(code, 0);
  assert.deepEqual(h.calls, ["lock", "count"]);
  assert.match(output, /DRY-RUN en staging: credenciales=2 sesiones=3 codigos=10/);
  assert.match(output, /--confirm admin1@staging/);
});

test("--execute exige confirmación exacta usuario@entorno", async () => {
  const h = harness();

  for (const confirm of [[], ["--confirm", "admin1"], ["--confirm", "admin1@prod"]]) {
    const { code } = await h.run([...BASE, "--execute", ...confirm]);
    assert.equal(code, 2);
  }

  assert.deepEqual(h.calls, []);
});

test("--execute aplica y audita sin datos sensibles", async () => {
  const h = harness();
  const { code, output } = await h.run([
    ...BASE,
    "--execute",
    "--confirm",
    "admin1@staging",
  ]);

  assert.equal(code, 0);
  assert.deepEqual(h.calls, ["lock", "count", "apply", "issue", "audit"]);
  assert.deepEqual(h.audits, [
    {
      reasonCode: "lost_authenticator",
      environment: "staging",
      operator: "nico",
      credentialsRevoked: 2,
      sessionsRevoked: 3,
      recoveryCodesBurned: 10,
      recoveryCodeIssued: true,
    },
  ]);
  assert.match(output, /APLICADO en staging/);
  const printed = output.match(/Código de recuperación.*: (\S+)/)?.[1];

  assert.ok(printed, "el operador recibe el código una sola vez");
  assert.ok(h.issued[0] && h.issued[1] === undefined);
  assert.notEqual(h.issued[0], printed, "se guarda sólo el digest");
  assert.equal(JSON.stringify(h.audits).includes(printed), false);
  assert.doesNotMatch(output, /postgres|pw_a/);
});

test("rechaza argumentos inválidos y destino no explícito", async () => {
  const h = harness();

  assert.equal((await h.run(BASE, {})).code, 2);
  assert.equal(
    (await h.run(BASE, { DATABASE_URL: URL_A, SUPABASE_DB_URL: URL_A })).code,
    2,
    "no usa las variables de la aplicación",
  );
  assert.equal((await h.run(["--username", "admin1"])).code, 2);
  assert.equal((await h.run([...BASE.slice(0, 3), "porque", ...BASE.slice(4)])).code, 2);
  assert.equal((await h.run([...BASE, "--bogus"])).code, 2);
  assert.deepEqual(h.urls, []);
});

test("una cuenta inexistente no se modifica ni se audita", async () => {
  const h = harness(false);
  const { code } = await h.run([...BASE, "--execute", "--confirm", "admin1@staging"]);

  assert.equal(code, 1);
  assert.deepEqual(h.calls, ["lock"]);
});
