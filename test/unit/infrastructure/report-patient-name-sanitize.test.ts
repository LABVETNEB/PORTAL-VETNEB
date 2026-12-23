import assert from "node:assert/strict";
import test from "node:test";

import {
  runSanitize,
  type SanitizeDeps,
} from "../../../scripts/security/sanitize-report-audit-patient-name.ts";

const PASSWORD = "not-printed";

// Se arma por partes: el repositorio no admite URLs con credenciales escritas.
function databaseEnv(user: string) {
  const url = new URL("postgres://db.invalid:5432/vet");
  url.username = user;
  url.password = PASSWORD;

  return { AUDIT_SANITIZE_DATABASE_URL: url.href };
}

const URL_ENV = databaseEnv("app.ref");
const CONFIRM = "patient-name@staging@app.ref@db.invalid:5432/vet";

function harness(argv: string[], env: Record<string, string> = URL_ENV, stale = false) {
  let rows = 3;
  const calls: string[] = [];
  const lines: string[] = [];
  const deps: SanitizeDeps = {
    argv,
    env,
    transact: async (_url, run) =>
      run({
        countAffected: async () => rows,
        removePatientName: async () => {
          calls.push("remove");
          const updated = rows;
          rows = stale ? 1 : 0;
          return updated;
        },
      }),
    log: (line) => lines.push(line),
  };

  return { deps, calls, lines };
}

test("sin --execute sólo cuenta y no modifica", async () => {
  const { deps, calls, lines } = harness(["--environment", "staging"]);

  assert.equal(await runSanitize(deps), 0);
  assert.deepEqual(calls, []);
  assert.match(lines.join("\n"), /DRY-RUN en staging: destino=app\.ref@db\.invalid:5432\/vet filas=3/);
  assert.equal(lines.join("\n").includes(PASSWORD), false);
});

test("--execute exige la confirmación exacta del entorno", async () => {
  const { deps, calls } = harness(["--environment", "staging", "--execute", "--confirm", "patient-name@prod"]);

  assert.equal(await runSanitize(deps), 2);
  assert.deepEqual(calls, []);
});

test("--execute confirmado quita patientName", async () => {
  const { deps, calls, lines } = harness(["--environment", "staging", "--execute", "--confirm", CONFIRM]);

  assert.equal(await runSanitize(deps), 0);
  assert.deepEqual(calls, ["remove"]);
  assert.match(lines.join("\n"), /APLICADO en staging: destino=.* filas=3/);
});

test("la confirmación de otra base no sirve aunque el entorno coincida", async () => {
  const otherDatabase = databaseEnv("app.prod");
  const { deps, calls } = harness(["--environment", "staging", "--execute", "--confirm", CONFIRM], otherDatabase);

  assert.equal(await runSanitize(deps), 2);
  assert.deepEqual(calls, []);
});

test("si quedan filas afectadas la transacción falla", async () => {
  const { deps } = harness(["--environment", "staging", "--execute", "--confirm", CONFIRM], URL_ENV, true);

  const failure = await runSanitize(deps).then(
    () => "resolvió",
    (error: Error) => error.message,
  );

  assert.match(failure, /transacción revertida/);
});

test("sin variable de conexión propia o con argumentos desconocidos no conecta", async () => {
  const withoutUrl = harness(["--environment", "staging"], { DATABASE_URL: "postgres://otra" });
  const unknownFlag = harness(["--environment", "staging", "--force", "x"]);

  assert.equal(await runSanitize(withoutUrl.deps), 2);
  assert.equal(await runSanitize(unknownFlag.deps), 2);
});
