import type { FastifyReply, FastifyRequest } from "fastify";

import { getAdminSessionToken } from "./fastify-admin-auth.ts";
import { logError, serializeError } from "./logger.ts";

// Acciones destructivas o de alto impacto: con credencial MFA registrada exigen
// haber usado el autenticador hace poco (ADR PR-SEC-19, 4.11).
const PROTECTED: ReadonlyArray<{ method: string; pattern: RegExp }> = [
  { method: "DELETE", pattern: /^\/api\/admin\/clinics\/[^/]+$/ },
  {
    method: "PATCH",
    pattern: /^\/api\/admin\/users-roles\/clinic\/[^/]+\/(role|credentials)$/,
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/sessions\/[^/]+\/[^/]+\/revoke$/,
  },
  // Deshabilitar y reactivar cuentas (admin, usuario de clínica y clínica).
  {
    method: "POST",
    pattern:
      /^\/api\/admin\/(?:users-roles\/(?:admin|clinic)|clinics)\/[^/]+\/(?:disable|enable)$/,
  },
];

export const STEP_UP_REQUIRED_CODE = "mfa_step_up_required";

export function isStepUpProtectedRequest(method: string, routeTemplate = ""): boolean {
  const path = routeTemplate.replace(/\/+$/, "");

  return PROTECTED.some(
    (rule) => rule.method === method.toUpperCase() && rule.pattern.test(path),
  );
}

export type AdminStepUpGateDeps = {
  getAdminSessionByToken: (
    tokenHash: string,
  ) => Promise<
    { adminUserId: number; mfaVerifiedAt?: Date | null } | null | undefined
  >;
  hashSessionToken: (token: string) => string;
  requirement: (
    adminUserId: number,
    mfaVerifiedAt: Date | null | undefined,
    now: number,
  ) => Promise<"satisfied" | "required">;
  now: () => number;
};

// Sin sesión válida no decide nada: lo resuelve el 401 de la propia ruta.
export function createAdminStepUpGate(deps: AdminStepUpGateDeps) {
  return async function adminStepUpGate(
    request: FastifyRequest,
    reply: FastifyReply,
  ) {
    if (!isStepUpProtectedRequest(request.method, request.routeOptions.url)) {
      return;
    }

    const token = getAdminSessionToken(request);

    if (!token) {
      return;
    }

    try {
      const session = await deps.getAdminSessionByToken(
        deps.hashSessionToken(token),
      );

      if (!session) {
        return;
      }

      const outcome = await deps.requirement(
        session.adminUserId,
        session.mfaVerifiedAt,
        deps.now(),
      );

      if (outcome === "satisfied") {
        return;
      }

      return reply.code(403).send({
        success: false,
        code: STEP_UP_REQUIRED_CODE,
        error: "Confirmá con tu autenticador para continuar",
      });
    } catch (error) {
      logError("ADMIN_STEP_UP_GATE_FAILED", {
        requestId: request.id,
        errorName: serializeError(error).name,
      });

      return reply.code(503).send({
        success: false,
        error: "Verificación no disponible",
      });
    }
  };
}
