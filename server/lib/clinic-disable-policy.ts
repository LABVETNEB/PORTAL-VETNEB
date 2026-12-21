import { sql } from "drizzle-orm";
import { clinics } from "../../drizzle/schema.ts";

// D8 (ADR PR-SEC-19, 5.2): los accesos de terceros a sus propios resultados
// (tokens de particulares y enlaces públicos de informe) sobreviven a una clínica
// deshabilitada, salvo que el motivo haya sido un incidente de seguridad.
// Se evalúa en cada lectura, sin copiar estado a los tokens: reactivar la clínica
// los devuelve tal como estaban.
export const THIRD_PARTY_BLOCKING_REASON_CODE = "security_incident";

// Requiere `clinics` en el FROM de la consulta. `IS NOT DISTINCT FROM` evita que
// un motivo nulo vuelva nula la condición y excluya filas por accidente.
export const clinicAllowsThirdPartyAccessSql = sql`NOT (${clinics.disabledAt} IS NOT NULL AND ${clinics.disabledReasonCode} IS NOT DISTINCT FROM ${THIRD_PARTY_BLOCKING_REASON_CODE})`;
