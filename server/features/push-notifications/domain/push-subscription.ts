export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string };

/** Quién recibe el aviso. El dueño sale siempre de la sesión, nunca del pedido. */
export type PushSubscriptionOwner =
  | { kind: "clinic"; clinicUserId: number }
  | { kind: "particular"; particularTokenId: number };

const MAX_ENDPOINT_LENGTH = 1000;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const P256_POINT_BYTES = 65;
const AUTH_SECRET_BYTES = 16;

// El servidor sólo escribe a los servicios de avisos de los navegadores: sin esta
// lista, una suscripción inventada lo haría conectarse a cualquier dirección.
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com"];
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

function isPushServiceUrl(value: string): boolean {
  if (value.length > MAX_ENDPOINT_LENGTH || !URL.canParse(value)) return false;

  const { protocol, hostname, port, username, password } = new URL(value);

  return (
    protocol === "https:" &&
    port === "" &&
    username === "" &&
    password === "" &&
    (PUSH_HOSTS.includes(hostname) ||
      PUSH_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix)))
  );
}

function isKey(value: unknown, bytes: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= bytes * 2 &&
    BASE64URL.test(value) &&
    Buffer.from(value, "base64url").length === bytes
  );
}

export function parsePushEndpoint(body: unknown): string | null {
  const endpoint = (body as { endpoint?: unknown } | null)?.endpoint;

  return typeof endpoint === "string" && isPushServiceUrl(endpoint) ? endpoint : null;
}

/** Lee lo que entrega `PushSubscription.toJSON()` en el navegador. */
export function parsePushSubscription(body: unknown): PushSubscriptionKeys | null {
  const endpoint = parsePushEndpoint(body);
  const keys = (body as { keys?: { p256dh?: unknown; auth?: unknown } } | null)?.keys;

  return endpoint && isKey(keys?.p256dh, P256_POINT_BYTES) && isKey(keys?.auth, AUTH_SECRET_BYTES)
    ? { endpoint, p256dh: keys.p256dh, auth: keys.auth }
    : null;
}
