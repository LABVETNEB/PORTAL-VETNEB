import { ENV } from "../../lib/env.ts";
import { logInfo, logWarn, serializeError } from "../../lib/logger.ts";
import type { PushSubscriptionKeys, PushSubscriptionOwner } from "./domain/index.ts";
import {
  createWebPushIdentity,
  type sendWebPush,
  type WebPushIdentity,
} from "./infrastructure/web-push-client.ts";

type Repository = typeof import("./infrastructure/push-subscription-repository.ts");

export type PushNotificationsDependencies = Pick<
  Repository,
  | "hasPushSubscription"
  | "deletePushSubscription"
  | "deletePushSubscriptionsById"
  | "listReportPushSubscriptions"
  | "savePushSubscription"
> & { identity: WebPushIdentity | null; send: typeof sendWebPush; now: () => number };

/**
 * Avisos a navegadores suscriptos. El mensaje sólo dice qué clase de aviso es: el
 * texto y el destino están en el service worker, así que nunca viajan nombres,
 * pacientes ni enlaces.
 */
export function createPushNotificationsService(dependencies: PushNotificationsDependencies) {
  const { identity } = dependencies;

  return {
    /** `null` cuando el portal no tiene clave: el frontend no ofrece los avisos. */
    getPublicKey: () => identity?.publicKey ?? null,

    isSubscribed: (owner: PushSubscriptionOwner, endpoint: string) =>
      dependencies.hasPushSubscription(owner, endpoint),

    subscribe: (owner: PushSubscriptionOwner, subscription: PushSubscriptionKeys) =>
      dependencies.savePushSubscription(owner, subscription),

    unsubscribe: (owner: PushSubscriptionOwner, endpoint: string) =>
      dependencies.deletePushSubscription(owner, endpoint),

    /** Nunca falla: un aviso perdido no puede afectar la entrega del informe. */
    async announceReport(input: { clinicId: number; reportId: number }): Promise<void> {
      if (!identity) return;

      try {
        const subscriptions = await dependencies.listReportPushSubscriptions({
          ...input,
          now: new Date(dependencies.now()),
        });
        const outcomes = await Promise.all(
          subscriptions.map((subscription) =>
            dependencies.send(
              subscription,
              {
                payload: JSON.stringify({ kind: `report-${subscription.audience}` }),
                topic: "report-ready",
              },
              identity,
            ),
          ),
        );

        await dependencies.deletePushSubscriptionsById(
          subscriptions.filter((_, index) => outcomes[index] === "gone").map(({ id }) => id),
        );

        if (subscriptions.length > 0) {
          logInfo("PUSH_REPORT_ANNOUNCED", {
            sentCount: outcomes.filter((outcome) => outcome === "sent").length,
            goneCount: outcomes.filter((outcome) => outcome === "gone").length,
            failedCount: outcomes.filter((outcome) => outcome === "failed").length,
          });
        }
      } catch (error) {
        logWarn("PUSH_REPORT_ANNOUNCE_FAILED", { errorName: serializeError(error).name });
      }
    },
  };
}

export type PushNotificationsService = ReturnType<typeof createPushNotificationsService>;

let defaultService: Promise<PushNotificationsService> | undefined;

export function loadPushNotificationsService(): Promise<PushNotificationsService> {
  defaultService ??= import("./infrastructure/index.ts").then((infrastructure) =>
    createPushNotificationsService({
      ...infrastructure,
      identity: ENV.webPush
        ? createWebPushIdentity(ENV.webPush.privateKey, ENV.webPush.subject)
        : null,
      send: infrastructure.sendWebPush,
      now: Date.now,
    }),
  );

  return defaultService;
}

/** Lanza los avisos sin que nadie los espere. */
export function announceReport(input: { clinicId: number; reportId: number }): void {
  loadPushNotificationsService()
    .then((service) => service.announceReport(input))
    .catch((error) => logWarn("PUSH_SERVICE_NOT_LOADED", { errorName: serializeError(error).name }));
}
