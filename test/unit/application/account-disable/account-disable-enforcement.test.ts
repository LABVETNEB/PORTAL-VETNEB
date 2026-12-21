import assert from "node:assert/strict";
import test from "node:test";

import { readSourceFile } from "../../../helpers/tracked-source-files.ts";

process.env.NODE_ENV ??= "test";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.SUPABASE_DB_URL ??= "postgres://test:test@127.0.0.1:5432/test";

const { getRequestAdminAuthContext } = await import(
  "../../../../server/lib/fastify-admin-auth.ts"
);
const { authenticateFastifyClinicUser } = await import(
  "../../../../server/lib/fastify-clinic-auth.ts"
);
const { ENV } = await import("../../../../server/lib/env.ts");

const dbSource = readSourceFile("server/db.ts");

function body(name: string): string {
  const start = dbSource.indexOf(`export async function ${name}(`);

  assert.ok(start >= 0, `falta ${name}`);

  const next = dbSource.indexOf("\nexport ", start + 1);

  return dbSource.slice(start, next < 0 ? undefined : next);
}

test("toda lectura de identidad admin excluye las cuentas deshabilitadas", () => {
  for (const name of [
    "getAdminUserById",
    "getAdminUserByUsername",
    "getAdminUserByIdentifier",
    "getAdminSessionWithUser",
  ]) {
    assert.match(body(name), /isNull\(adminUsers\.disabledAt\)/, name);
  }
});

test("toda lectura de identidad de clínica excluye usuario o clínica deshabilitados", () => {
  assert.match(
    dbSource,
    /const clinicUserIsActive = and\(\s*isNull\(clinicUsers\.disabledAt\),\s*isNull\(clinics\.disabledAt\),\s*\)/,
  );

  for (const name of [
    "getClinicUserById",
    "getClinicUserByUsername",
    "getClinicUserByIdentifier",
  ]) {
    assert.match(body(name), /clinicUserIsActive/, name);
    assert.match(body(name), /innerJoin\(clinics/, name);
  }
});

test("el filtro del login por identificador va en la consulta, no después", () => {
  const source = body("getClinicUserByIdentifier");

  assert.ok(
    source.indexOf("clinicUserIsActive") < source.indexOf(".limit(1)"),
    "un usuario deshabilitado no debe ocultar a otro activo con el mismo email",
  );
  assert.match(body("getAdminUserByIdentifier"), /and\(or\(\.\.\.whereClauses\)!, isNull\(adminUsers\.disabledAt\)\)/);
});

test("una sesión admin cuyo usuario quedó deshabilitado se borra y se rechaza", async () => {
  const deleted: string[] = [];
  const request = {
    headers: { cookie: `${ENV.adminCookieName}=tok` },
  } as never;
  const context = await getRequestAdminAuthContext(request, {
    getAdminSessionWithUser: async () => ({
      session: {
        id: 1,
        adminUserId: 7,
        tokenHash: "h:tok",
        lastAccess: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
      },
      adminUser: null,
    }),
    deleteAdminSession: async (hash: string) => void deleted.push(hash),
    updateAdminSessionLastAccess: async () => {},
    hashSessionToken: (token: string) => `h:${token}`,
    now: () => Date.now(),
  } as never);

  assert.equal(context.ok, false);
  assert.equal(context.ok === false && context.reason, "missing_user");
  assert.equal(context.ok === false && context.shouldClearSessionCookie, true);
  assert.deepEqual(deleted, ["h:tok"]);
});

test("una sesión de clínica cuyo usuario o clínica quedó deshabilitado se borra y recibe 401", async () => {
  const deleted: string[] = [];
  const replies: Array<{ status?: number; cookie?: string }> = [{}];
  const reply = {
    code(status: number) {
      replies[0].status = status;
      return this;
    },
    header(_name: string, value: string) {
      replies[0].cookie = value;
      return this;
    },
    send() {
      return this;
    },
  } as never;
  const result = await authenticateFastifyClinicUser(
    { headers: { cookie: `${ENV.cookieName}=tok` } } as never,
    reply,
    {
      getActiveSessionByToken: async () => ({
        clinicUserId: 3,
        expiresAt: new Date(Date.now() + 60_000),
        lastAccess: new Date(),
      }),
      getClinicUserById: async () => undefined,
      deleteActiveSession: async (hash: string) => void deleted.push(hash),
      updateSessionLastAccess: async () => {},
      hashSessionToken: (token: string) => `h:${token}`,
    },
    () => Date.now(),
  );

  assert.equal(result, null);
  assert.equal(replies[0].status, 401);
  assert.match(replies[0].cookie ?? "", /Max-Age=0/);
  assert.deepEqual(deleted, ["h:tok"]);
});

test("los listados informan el estado de deshabilitación y las demás respuestas lo omiten", () => {
  const usersRepo = readSourceFile(
    "server/features/users-roles/infrastructure/admin-users-roles-repository.ts",
  );
  const clinicsRepo = readSourceFile(
    "server/features/clinics/infrastructure/admin-clinics-repository.ts",
  );

  for (const [source, columns] of [
    [usersRepo, ["adminUsers.disabledAt", "clinicUsers.disabledAt", "adminUsers.disabledReasonCode", "clinicUsers.disabledReasonCode"]],
    [clinicsRepo, ["clinics.disabledAt", "clinicUsers.disabledAt", "clinics.disabledReasonCode", "clinicUsers.disabledReasonCode"]],
  ] as const) {
    for (const column of columns) {
      assert.ok(source.includes(column), column);
    }
    // «no consultado» se omite; «activa» es null (no un campo ausente).
    assert.match(source, /row\.disabledAt === undefined\s*\?\s*\{\}/);
  }
});

test("D8: el perfil y el buscador públicos excluyen las clínicas deshabilitadas al consultar", () => {
  const source = readSourceFile(
    "server/features/public-professionals/infrastructure/public-professionals-repository.ts",
  );

  assert.match(source, /disabled_clinics\.disabled_at IS NOT NULL/);
  assert.match(source, /disabled_clinics\.id = clinic_public_search\.clinic_id/);
  // Las dos consultas públicas usan el predicado: detalle (Drizzle) y búsqueda (SQL crudo).
  assert.ok(source.includes("CLINIC_NOT_DISABLED_DRIZZLE_SQL,"));
  assert.ok(source.includes("    CLINIC_NOT_DISABLED_SQL,"));
});

test("D8: el alta de informes de una clínica deshabilitada responde 409", () => {
  const route = readSourceFile("server/routes/admin-reports.fastify.ts");

  assert.match(
    route,
    /result\.type === "clinic_disabled"\) \{\s*return reply\.code\(409\)/,
  );
});

test("D8: un incidente de seguridad bloquea los accesos de terceros y los demás motivos los conservan", () => {
  const policy = readSourceFile("server/lib/clinic-disable-policy.ts");
  const particular = readSourceFile(
    "server/features/particular-access/infrastructure/particular-access-repository.ts",
  );
  const reportAccess = readSourceFile(
    "server/features/report-access/infrastructure/report-access-repository.ts",
  );

  assert.match(policy, /THIRD_PARTY_BLOCKING_REASON_CODE = "security_incident"/);
  // Un motivo nulo no puede volver nula la condición y excluir filas.
  assert.match(policy, /IS NOT DISTINCT FROM/);
  assert.match(policy, /NOT \(.*disabledAt\} IS NOT NULL AND/);

  // Entrada por token, sesión existente y enlace público: las tres lecturas filtran.
  const particularUses = particular.split("clinicAllowsThirdPartyAccessSql,").length - 1;
  assert.equal(particularUses, 3);
  assert.ok(reportAccess.includes("clinicAllowsThirdPartyAccessSql,"));
  // Las lecturas administrativas siguen viendo el token aunque el acceso esté bloqueado.
  assert.match(
    particular,
    /export async function getParticularTokenById[\s\S]*?\.where\(eq\(particularTokens\.id, id\)\)/,
  );
});
