import { eq, sql } from "drizzle-orm";
import {
  activeSessions,
  adminSessions,
  adminUsers,
  clinics,
  clinicUsers,
} from "../../drizzle/schema.ts";
import type { db } from "../db.ts";

// D8 (ADR PR-SEC-19, 5.2): los accesos de terceros a sus propios resultados
// (tokens de particulares y enlaces públicos de informe) sobreviven a una clínica
// deshabilitada, salvo que el motivo haya sido un incidente de seguridad.
// Se evalúa en cada lectura, sin copiar estado a los tokens: reactivar la clínica
// los devuelve tal como estaban.
export const THIRD_PARTY_BLOCKING_REASON_CODE = "security_incident";

// Requiere `clinics` en el FROM de la consulta. `IS NOT DISTINCT FROM` evita que
// un motivo nulo vuelva nula la condición y excluya filas por accidente.
export const clinicAllowsThirdPartyAccessSql = sql`NOT (${clinics.disabledAt} IS NOT NULL AND ${clinics.disabledReasonCode} IS NOT DISTINCT FROM ${THIRD_PARTY_BLOCKING_REASON_CODE})`;

// Las sesiones se crean bloqueando la cuenta con FOR SHARE, que serializa con la
// deshabilitación: un login en curso no puede dejar una sesión que reviva al
// reactivar.
const NOT_CREATED = "session not created: account is disabled or missing";

export function createClinicSessionIfActive(
  database: typeof db,
  session: { clinicUserId: number; tokenHash: string; expiresAt: Date },
) {
  return database.transaction(async (tx) => {
    const [account] = await tx
      .select({ user: clinicUsers.disabledAt, clinic: clinics.disabledAt })
      .from(clinicUsers)
      .innerJoin(clinics, eq(clinics.id, clinicUsers.clinicId))
      .where(eq(clinicUsers.id, session.clinicUserId))
      .for("share");

    if (!account || account.user || account.clinic) {
      throw new Error(NOT_CREATED);
    }

    const result = await tx
      .insert(activeSessions)
      .values({
        clinicUserId: session.clinicUserId,
        tokenHash: session.tokenHash,
        expiresAt: session.expiresAt,
        lastAccess: new Date(),
      })
      .returning();

    return result[0];
  });
}

export function createAdminSessionIfActive(
  database: typeof db,
  session: {
    adminUserId: number;
    tokenHash: string;
    expiresAt: Date;
    mfaVerifiedAt?: Date;
    mfaCredentialId?: number;
  },
) {
  return database.transaction(async (tx) => {
    const [account] = await tx
      .select({ disabledAt: adminUsers.disabledAt })
      .from(adminUsers)
      .where(eq(adminUsers.id, session.adminUserId))
      .for("share");

    if (!account || account.disabledAt) {
      throw new Error(NOT_CREATED);
    }

    const result = await tx
      .insert(adminSessions)
      .values({
        adminUserId: session.adminUserId,
        tokenHash: session.tokenHash,
        expiresAt: session.expiresAt,
        mfaVerifiedAt: session.mfaVerifiedAt,
        mfaCredentialId: session.mfaCredentialId,
        lastAccess: new Date(),
      })
      .returning();

    return result[0];
  });
}
