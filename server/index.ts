import { bootstrapHttpServer, type HttpServerHandle } from "./bootstrap.ts";
import { closeDbConnection } from "./db.ts";
import { createFastifyApp } from "./fastify-app.ts";
import { ENV } from "./lib/env.ts";
import { alertPublicBucket, createProductionErrorAlerts } from "./lib/error-alerts.ts";
import { logInfo } from "./lib/logger.ts";
import { preflight } from "./preflight.ts";

async function closeResources() {
  await closeDbConnection();
}

async function startFastifyServer(
  port: number,
): Promise<{ handle: HttpServerHandle; address: string }> {
  const app = await createFastifyApp({
    adminStepUpGate: "production",
    errorAlerts: ENV.isProduction ? createProductionErrorAlerts() : undefined,
  });
  const address = await app.listen({
    port,
    host: "0.0.0.0",
  });

  return {
    address,
    handle: {
      close: async () => {
        await app.close();
      },
    },
  };
}

async function bootstrap() {
  await bootstrapHttpServer({
    port: ENV.port,
    preflight: () =>
      preflight({ onPublicBucket: ENV.isProduction ? () => alertPublicBucket() : undefined }),
    closeResources,
    startServer: startFastifyServer,
  });
  // Lo que quedó apagado por falta de configuración se ve en el primer registro.
  logInfo("PORTAL_FEATURES", {
    reportQr: ENV.publicSiteUrl !== undefined,
    deviceNotices: ENV.webPush !== null,
    errorEmails: ENV.alertTo.length > 0 && (ENV.smtp.enabled || ENV.gmailApi.enabled),
  });
}

void bootstrap();
