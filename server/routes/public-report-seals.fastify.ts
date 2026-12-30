import type { FastifyPluginAsync } from "fastify";

import type { SealedReport } from "../features/reports/infrastructure/index.ts";
import {
  consumeRateLimitAttempt,
  createPersistentRateLimitStore,
  type RateLimitStore,
} from "../lib/rate-limit-store.ts";

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 60;

export type PublicReportSealsNativeRoutesOptions = {
  findSealedReportByCode?: (code: string) => Promise<SealedReport | null>;
  rateLimitStore?: RateLimitStore;
  rateLimitMaxAttempts?: number;
  now?: () => number;
};

async function loadDefaultRateLimitStore() {
  const db = await import("../db.ts");

  return createPersistentRateLimitStore({
    get: db.getLoginRateLimitEntry,
    set: db.setLoginRateLimitEntry,
    increment: db.incrementLoginRateLimitEntry,
    consume: db.consumeLoginRateLimitAttempt,
    cleanupExpired: db.deleteExpiredLoginRateLimitEntries,
    delete: db.deleteLoginRateLimitEntry,
  });
}

/** Confirma que un informe con QR fue emitido por el laboratorio. No da acceso al informe. */
export const publicReportSealsNativeRoutes: FastifyPluginAsync<
  PublicReportSealsNativeRoutesOptions
> = async (app, options) => {
  let rateLimitStore = options.rateLimitStore;

  app.get<{ Params: { code: string } }>("/:code", async (request, reply) => {
    reply.header("Cache-Control", "no-store");

    let attempts: number;

    try {
      rateLimitStore ??= await loadDefaultRateLimitStore();
      attempts = (
        await consumeRateLimitAttempt(rateLimitStore, `public-report-seals:ip:${request.ip || "unknown"}`, {
          windowMs: RATE_LIMIT_WINDOW_MS,
          now: (options.now ?? Date.now)(),
        })
      ).count;
    } catch {
      return reply.code(503).send({ success: false, error: "Servicio temporalmente no disponible" });
    }

    if (attempts > (options.rateLimitMaxAttempts ?? RATE_LIMIT_MAX_ATTEMPTS)) {
      return reply
        .code(429)
        .send({ success: false, error: "Demasiadas consultas. Intente más tarde." });
    }

    const find =
      options.findSealedReportByCode ??
      (await import("../features/reports/infrastructure/index.ts")).findSealedReportByCode;
    const report = await find(request.params.code);

    if (!report) {
      return reply.code(404).send({ success: false, error: "Código no encontrado" });
    }

    return reply.code(200).send({
      success: true,
      report: {
        clinicName: report.clinicName,
        studyType: report.studyType,
        issuedAt: report.issuedAt.toISOString(),
        sha256: report.sha256,
      },
    });
  });
};
