// Saneo de `patientName` en las filas `report.uploaded` anteriores a SEC-08. Offline, sin HTTP.
// Operación R3 [MANUAL-NICO]: ver docs/ops/REPORT_AUDIT_PATIENT_NAME_SANITIZE_RUNBOOK.md.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import postgres from "postgres";

const LOG_PREFIX = "[audit-sanitize]";
const LABEL = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export type SanitizeTransaction = {
  countAffected(): Promise<number>;
  // Quita la clave `patientName`; devuelve las filas modificadas.
  removePatientName(): Promise<number>;
};

export type SanitizeDeps = {
  argv: string[];
  env: Record<string, string | undefined>;
  transact: <T>(
    databaseUrl: string,
    run: (tx: SanitizeTransaction) => Promise<T>,
  ) => Promise<T>;
  log: (line: string) => void;
};

type Args = { environment: string; execute: boolean; confirm: string | null };

function readArgs(argv: string[]): Args | string {
  const values = new Map<string, string>();
  let execute = false;

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];

    if (flag === "--execute") {
      execute = true;
      continue;
    }

    const value = argv[index + 1];

    if (!["--environment", "--confirm"].includes(flag) || value === undefined || value.startsWith("--")) {
      return `Argumento inválido: ${flag}`;
    }

    values.set(flag.slice(2), value);
    index += 1;
  }

  const environment = values.get("environment") ?? "";

  if (!LABEL.test(environment)) return "Falta --environment (a-z, 0-9, - _)";

  return { environment, execute, confirm: values.get("confirm") ?? null };
}

// Destino real según la URL, sin contraseña. Incluye el usuario porque en un pooler compartido
// es lo que distingue un proyecto de otro.
function describeTarget(databaseUrl: string): string | null {
  try {
    const { username, host, pathname } = new URL(databaseUrl);

    return host ? `${username}@${host}${pathname}` : null;
  } catch {
    return null;
  }
}

export async function runSanitize(deps: SanitizeDeps): Promise<number> {
  const { log } = deps;
  const args = readArgs(deps.argv);

  if (typeof args === "string") {
    log(`${LOG_PREFIX} ${args}`);
    return 2;
  }

  // Sólo la variable del proceso: nunca se lee un .env que pueda apuntar a otro destino.
  const databaseUrl = (deps.env.AUDIT_SANITIZE_DATABASE_URL ?? "").trim();

  if (!databaseUrl) {
    log(`${LOG_PREFIX} Falta AUDIT_SANITIZE_DATABASE_URL en el entorno del proceso.`);
    return 2;
  }

  const target = describeTarget(databaseUrl);

  if (!target) {
    log(`${LOG_PREFIX} AUDIT_SANITIZE_DATABASE_URL no es una URL válida.`);
    return 2;
  }

  const expectedConfirm = `patient-name@${args.environment}@${target}`;

  if (args.execute && args.confirm !== expectedConfirm) {
    log(`${LOG_PREFIX} --execute exige --confirm ${expectedConfirm}`);
    return 2;
  }

  const outcome = await deps.transact(databaseUrl, async (tx) => {
    const affected = await tx.countAffected();

    if (!args.execute) {
      return { affected, updated: 0 };
    }

    const updated = await tx.removePatientName();
    const remaining = await tx.countAffected();

    // Aborta la transacción: nada queda a medias.
    if (updated !== affected || remaining !== 0) {
      throw new Error(`${LOG_PREFIX} resultado inesperado; transacción revertida`);
    }

    return { affected, updated };
  });

  if (!args.execute) {
    log(`${LOG_PREFIX} DRY-RUN en ${args.environment}: destino=${target} filas=${outcome.affected}. Nada cambió.`);
    log(`${LOG_PREFIX} Para ejecutar: --execute --confirm ${expectedConfirm}`);
    return 0;
  }

  log(`${LOG_PREFIX} APLICADO en ${args.environment}: destino=${target} filas=${outcome.updated}.`);
  return 0;
}

function postgresTransact(): SanitizeDeps["transact"] {
  return async (databaseUrl, run) => {
    const sql = postgres(databaseUrl, {
      prepare: false,
      max: 1,
      connect_timeout: 15,
    });

    try {
      return await sql.begin(async (tx) =>
        run({
          async countAffected() {
            const rows = await tx`
              select count(*)::int as total from audit_log
              where event = 'report.uploaded' and jsonb_exists(metadata, 'patientName')
            `;

            return Number(rows[0].total);
          },
          async removePatientName() {
            const result = await tx`
              update audit_log set metadata = metadata - 'patientName'
              where event = 'report.uploaded' and jsonb_exists(metadata, 'patientName')
            `;

            return result.count;
          },
        }),
      );
    } finally {
      await sql.end({ timeout: 5 });
    }
  };
}

const entryPoint = process.argv[1];

if (entryPoint && import.meta.url === pathToFileURL(resolve(entryPoint)).href) {
  process.exitCode = await runSanitize({
    argv: process.argv.slice(2),
    env: process.env,
    transact: postgresTransact(),
    log: (line) => console.log(line),
  });
}
