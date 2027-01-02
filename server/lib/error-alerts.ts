import { logWarn, serializeError } from "./logger.ts";

const COLLECT_MS = 60 * 1000;
const COOLDOWN_MS = 60 * 60 * 1000;
// Un navegador viejo o una conexión cortada también rompen una página: se avisa
// cuando se repite. Un error del servidor se avisa siempre.
const MIN_PAGE_ERRORS = 3;
const MAX_DISTINCT_ERRORS = 20;

export type AlertableError = {
  source: "api" | "page";
  /** Plantilla de ruta, nunca la dirección pedida: puede tener identificadores. */
  where: string;
  requestId?: string;
};

export type ErrorAlertLine = AlertableError & { count: number };

export type ErrorAlerts = { record(error: AlertableError): void };

export type ErrorAlertsDependencies = {
  send: (alert: { lines: ErrorAlertLine[]; since: Date }) => Promise<unknown>;
  now: () => number;
  schedule: (run: () => void, delayMs: number) => void;
};

/**
 * Junta los errores y manda un resumen por email: el primero, un minuto después de
 * que empieza el problema; los siguientes, como mucho uno por hora. El servidor y las
 * páginas van en correos separados: cualquiera puede reportar una página, y eso no
 * debe demorar ni desplazar un error del servidor.
 */
export function createErrorAlerts(dependencies: ErrorAlertsDependencies): ErrorAlerts {
  const queues = {
    api: createAlertQueue(dependencies, 1),
    page: createAlertQueue(dependencies, MIN_PAGE_ERRORS),
  };

  return { record: (error) => queues[error.source].record(error) };
}

function createAlertQueue(dependencies: ErrorAlertsDependencies, minErrors: number): ErrorAlerts {
  let lines = new Map<string, ErrorAlertLine>();
  let since = 0;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let isScheduled = false;

  async function flush() {
    const alert = { lines: [...lines.values()], since: new Date(since) };
    lines = new Map();
    isScheduled = false;

    if (alert.lines.reduce((total, { count }) => total + count, 0) < minErrors) return;

    lastSentAt = dependencies.now();

    try {
      await dependencies.send(alert);
    } catch (error) {
      logWarn("ERROR_ALERT_NOT_SENT", { errorName: serializeError(error).name });
    }
  }

  return {
    record(error) {
      const line = lines.get(error.where);

      if (line) {
        line.count += 1;
        if (error.requestId) line.requestId = error.requestId;
      } else if (lines.size < MAX_DISTINCT_ERRORS) {
        lines.set(error.where, { ...error, count: 1 });
      }

      if (isScheduled) return;

      isScheduled = true;
      since = dependencies.now();
      dependencies.schedule(
        () => void flush(),
        Math.max(COLLECT_MS, lastSentAt + COOLDOWN_MS - since),
      );
    },
  };
}

export function createProductionErrorAlerts(): ErrorAlerts {
  return createErrorAlerts({
    send: async (alert) => (await import("./email.ts")).sendErrorAlertEmail(alert),
    now: Date.now,
    schedule: (run, delayMs) => void setTimeout(run, delayMs).unref(),
  });
}

/** SEC-18: no se espera ni lanza, así el correo no demora ni impide el arranque. */
export function alertPublicBucket(
  send: () => Promise<boolean> = async () => (await import("./email.ts")).sendPublicBucketAlertEmail(),
): void {
  send().then(
    (sent) => {
      if (!sent) logWarn("PUBLIC_BUCKET_ALERT_NOT_SENT", { reason: "email_not_configured" });
    },
    (error) => logWarn("PUBLIC_BUCKET_ALERT_NOT_SENT", { errorName: serializeError(error).name }),
  );
}

const PAGES = new Set([
  "servicios",
  "clinicas",
  "profesionales",
  "contacto",
  "precios",
  "login",
  "particulares",
  "privacidad",
  "terminos",
  "verificar",
  "offline",
  "dashboard",
]);
const SUBPAGES = new Set(["admin", "informes", "logistica", "metricas", "rutas", "visitas", "ciudad"]);

/** Página donde falló el navegador, sin códigos, nombres ni parámetros. `null` si no es del portal. */
export function describeFailedPage(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300 || !value.startsWith("/")) return null;

  const [first, ...rest] = value.split(/[?#]/)[0].split("/").filter(Boolean);

  if (first === undefined) return "/";
  if (!PAGES.has(first)) return null;

  return `/${[first, ...rest.slice(0, 3).map((part) => (SUBPAGES.has(part) ? part : ":id"))].join("/")}`;
}
