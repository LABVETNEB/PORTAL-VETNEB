// Break-glass del segundo factor de un admin (PR-SEC-19d-2). Offline, sin HTTP.
// Operación R3 [MANUAL-NICO]: ver docs/ops/ADMIN_MFA_BREAK_GLASS_RUNBOOK.md.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

import {
  newRecoveryCode,
  recoveryDigest,
} from "../../server/features/admin-mfa/application/admin-mfa-service.ts";

const LOG_PREFIX = "[mfa-break-glass]";
const AUDIT_EVENT = "auth.admin.mfa.break_glass";
const REASONS = [
  "lost_authenticator",
  "lost_recovery_codes",
  "suspected_compromise",
  "other",
] as const;
const LABEL = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export type BreakGlassCounts = {
  credentials: number;
  sessions: number;
  recoveryCodes: number;
};

export type BreakGlassTransaction = {
  // Bloquea la fila del admin; null si no existe.
  lockAdmin(username: string): Promise<{ id: number } | null>;
  count(adminUserId: number): Promise<BreakGlassCounts>;
  // Revoca credenciales, borra sesiones, quema desafíos y códigos.
  apply(adminUserId: number, now: Date): Promise<void>;
  // Un código de recuperación de un solo uso para registrar un autenticador.
  issueRecoveryCode(input: {
    adminUserId: number;
    digest: string;
    batchId: string;
    now: Date;
  }): Promise<void>;
  audit(input: {
    adminUserId: number;
    metadata: Record<string, unknown>;
  }): Promise<void>;
};

export type BreakGlassDeps = {
  argv: string[];
  env: Record<string, string | undefined>;
  transact: <T>(
    databaseUrl: string,
    run: (tx: BreakGlassTransaction) => Promise<T>,
  ) => Promise<T>;
  now: () => Date;
  log: (line: string) => void;
};

type Args = {
  username: string;
  reason: (typeof REASONS)[number];
  environment: string;
  operator: string;
  execute: boolean;
  confirm: string | null;
};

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

    if (!flag.startsWith("--") || value === undefined || value.startsWith("--")) {
      return `Argumento inválido: ${flag}`;
    }

    values.set(flag.slice(2), value);
    index += 1;
  }

  const username = values.get("username") ?? "";
  const reason = values.get("reason") ?? "";
  const environment = values.get("environment") ?? "";
  const operator = values.get("operator") ?? "";

  if (!username) return "Falta --username";
  if (!REASONS.includes(reason as never)) {
    return `--reason debe ser uno de: ${REASONS.join(", ")}`;
  }
  if (!LABEL.test(environment)) return "Falta --environment (a-z, 0-9, - _)";
  if (!LABEL.test(operator)) return "Falta --operator (a-z, 0-9, - _)";

  return {
    username,
    reason: reason as Args["reason"],
    environment,
    operator,
    execute,
    confirm: values.get("confirm") ?? null,
  };
}

export async function runBreakGlass(deps: BreakGlassDeps): Promise<number> {
  const { log } = deps;
  const args = readArgs(deps.argv);

  if (typeof args === "string") {
    log(`${LOG_PREFIX} ${args}`);
    return 2;
  }

  // Sólo la variable del proceso: nunca se lee un .env que pueda apuntar a otro destino.
  const databaseUrl = (deps.env.BREAK_GLASS_DATABASE_URL ?? "").trim();

  if (!databaseUrl) {
    log(`${LOG_PREFIX} Falta BREAK_GLASS_DATABASE_URL en el entorno del proceso.`);
    return 2;
  }

  const expectedConfirm = `${args.username}@${args.environment}`;

  if (args.execute && args.confirm !== expectedConfirm) {
    log(`${LOG_PREFIX} --execute exige --confirm ${expectedConfirm}`);
    return 2;
  }

  const outcome = await deps.transact(databaseUrl, async (tx) => {
    const admin = await tx.lockAdmin(args.username);

    if (!admin) {
      return { kind: "unknown" as const };
    }

    const counts = await tx.count(admin.id);

    if (!args.execute) {
      // Sin ejecutar: la transacción termina sin cambios.
      return { kind: "preview" as const, counts };
    }

    const now = deps.now();
    const recoveryCode = newRecoveryCode();

    await tx.apply(admin.id, now);
    await tx.issueRecoveryCode({
      adminUserId: admin.id,
      digest: recoveryDigest(recoveryCode)!,
      batchId: randomUUID(),
      now,
    });
    await tx.audit({
      adminUserId: admin.id,
      metadata: {
        reasonCode: args.reason,
        environment: args.environment,
        operator: args.operator,
        credentialsRevoked: counts.credentials,
        sessionsRevoked: counts.sessions,
        recoveryCodesBurned: counts.recoveryCodes,
        recoveryCodeIssued: true,
      },
    });

    return { kind: "applied" as const, counts, recoveryCode };
  });

  if (outcome.kind === "unknown") {
    log(`${LOG_PREFIX} La cuenta no existe en ${args.environment}.`);
    return 1;
  }

  const summary = `credenciales=${outcome.counts.credentials} sesiones=${outcome.counts.sessions} codigos=${outcome.counts.recoveryCodes}`;

  if (outcome.kind === "preview") {
    log(`${LOG_PREFIX} DRY-RUN en ${args.environment}: ${summary}. Nada cambió.`);
    log(`${LOG_PREFIX} Para ejecutar: --execute --confirm ${expectedConfirm}`);
    return 0;
  }

  log(`${LOG_PREFIX} APLICADO en ${args.environment}: ${summary}.`);
  log(`${LOG_PREFIX} Código de recuperación (se muestra una sola vez): ${outcome.recoveryCode}`);
  log(`${LOG_PREFIX} Evento ${AUDIT_EVENT} registrado.`);
  return 0;
}

function postgresTransact(): BreakGlassDeps["transact"] {
  return async (databaseUrl, run) => {
    const sql = postgres(databaseUrl, {
      prepare: false,
      max: 1,
      connect_timeout: 15,
    });

    try {
      return await sql.begin(async (tx) =>
        run({
          async lockAdmin(username) {
            const rows = await tx`
              select id from admin_users where username = ${username} for no key update
            `;

            return rows[0] ? { id: Number(rows[0].id) } : null;
          },
          async count(adminUserId) {
            const rows = await tx`
              select
                (select count(*) from admin_mfa_credentials
                  where admin_user_id = ${adminUserId} and revoked_at is null)::int as credentials,
                (select count(*) from admin_sessions
                  where admin_user_id = ${adminUserId})::int as sessions,
                (select count(*) from admin_mfa_recovery_codes
                  where admin_user_id = ${adminUserId} and used_at is null)::int as codes
            `;

            return {
              credentials: Number(rows[0].credentials),
              sessions: Number(rows[0].sessions),
              recoveryCodes: Number(rows[0].codes),
            };
          },
          async apply(adminUserId, now) {
            await tx`
              update admin_mfa_credentials set revoked_at = ${now}
              where admin_user_id = ${adminUserId} and revoked_at is null
            `;
            await tx`delete from admin_sessions where admin_user_id = ${adminUserId}`;
            await tx`
              update admin_auth_challenges set consumed_at = ${now}
              where admin_user_id = ${adminUserId} and consumed_at is null
            `;
            await tx`
              update admin_mfa_recovery_codes set used_at = ${now}
              where admin_user_id = ${adminUserId} and used_at is null
            `;
          },
          async issueRecoveryCode(input) {
            await tx`
              insert into admin_mfa_recovery_codes
                (admin_user_id, code_digest, batch_id, created_at)
              values (${input.adminUserId}, ${input.digest}, ${input.batchId}, ${input.now})
            `;
          },
          async audit(input) {
            await tx`
              insert into audit_log (event, actor_type, target_admin_user_id, metadata)
              values (
                ${AUDIT_EVENT}, 'system', ${input.adminUserId},
                ${tx.json(input.metadata as never)}
              )
            `;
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
  process.exitCode = await runBreakGlass({
    argv: process.argv.slice(2),
    env: process.env,
    transact: postgresTransact(),
    now: () => new Date(),
    log: (line) => console.log(line),
  });
}
