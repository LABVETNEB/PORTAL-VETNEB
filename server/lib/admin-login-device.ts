import {
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

import { ENV } from "./env.ts";
import {
  consumeRateLimitAttempt,
  type RateLimitEntry,
  type RateLimitStore,
} from "./rate-limit-store.ts";

export const ADMIN_DEVICE_COOKIE_NAME = "admin_device_id";
export const ADMIN_DEVICE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const VERSION = "v1";

// Tope común a todas las cookies de un admin: acumularlas no suma intentos.
const ADMIN_DEVICE_CEILING_MULTIPLIER = 3;

// Ligar la firma a la credencial vigente revoca los dispositivos al cambiarla.
export type AdminDeviceSubject = { id: number; passwordHash: string };

function sign(payload: string, admin: AdminDeviceSubject): Buffer {
  const key = Buffer.from(
    hkdfSync(
      "sha256",
      ENV.supabaseServiceRoleKey,
      "vetneb.admin-login-device",
      VERSION,
      32,
    ),
  );

  return createHmac("sha256", key)
    .update(`${payload}\n${admin.id}\n${admin.passwordHash}`)
    .digest();
}

// Reemitir con el mismo nonce mantiene un solo cupo por dispositivo.
export function buildAdminDeviceCookie(
  admin: AdminDeviceSubject,
  now: number,
  nonce: string = randomBytes(16).toString("base64url"),
): string {
  const payload = `${VERSION}.${now + ADMIN_DEVICE_TTL_MS}.${nonce}`;
  const parts = [
    `${ADMIN_DEVICE_COOKIE_NAME}=${payload}.${sign(payload, admin).toString("base64url")}`,
    "Path=/api",
    "HttpOnly",
    "SameSite=Strict",
  ];

  if (ENV.cookieSecure) {
    parts.push("Secure");
  }

  parts.push(`Max-Age=${ADMIN_DEVICE_TTL_MS / 1000}`);

  return parts.join("; ");
}

function readDeviceCookie(cookieHeader: string | undefined): string | null {
  for (const part of cookieHeader?.split(";") ?? []) {
    const [name, ...value] = part.trim().split("=");

    if (name === ADMIN_DEVICE_COOKIE_NAME) {
      return value.join("=");
    }
  }

  return null;
}

export type AdminDevice = { adminId: number; nonce: string };

/**
 * Reconoce un dispositivo que ya completó un login de este administrador. No
 * autentica: la contraseña se exige igual. Cualquier falla devuelve null, que
 * deja el camino sin dispositivo, el estricto.
 */
export async function resolveAdminDevice(input: {
  cookieHeader: string | undefined;
  findAdmin: () => Promise<AdminDeviceSubject | null | undefined>;
  now: number;
}): Promise<AdminDevice | null> {
  const [version, expiresAt, nonce, mac, ...rest] =
    readDeviceCookie(input.cookieHeader)?.split(".") ?? [];

  if (version !== VERSION || !nonce || !mac || rest.length > 0) {
    return null;
  }

  if (!(Number(expiresAt) > input.now)) {
    return null;
  }

  let admin: AdminDeviceSubject | null | undefined;

  try {
    admin = await input.findAdmin();
  } catch {
    return null;
  }

  if (!admin) {
    return null;
  }

  const expected = sign(`${version}.${expiresAt}.${nonce}`, admin);
  const received = Buffer.from(mac, "base64url");

  if (
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  ) {
    return null;
  }

  return { adminId: admin.id, nonce };
}

/**
 * Cobra el intento al cupo del dispositivo y al agregado del admin. Con
 * cualquiera agotado devuelve null y rige el camino estricto, de modo que la
 * cookie nunca deja al admin peor que no tenerla. El llamador sólo puede
 * reiniciar `deviceKey`, y sólo tras acertar la contraseña de administrador.
 */
export async function chargeAdminDeviceAttempt(
  store: RateLimitStore,
  device: AdminDevice,
  input: { windowMs: number; now: number; maxAttempts: number },
): Promise<{ entry: RateLimitEntry; deviceKey: string } | null> {
  const window = { windowMs: input.windowMs, now: input.now };
  const deviceKey = `login-device:${VERSION}:${device.nonce}`;
  const entry = await consumeRateLimitAttempt(store, deviceKey, window);

  if (entry.count > input.maxAttempts) {
    return null;
  }

  const ceiling = await consumeRateLimitAttempt(
    store,
    `login-device-ceiling:${VERSION}:${device.adminId}`,
    window,
  );

  return ceiling.count > input.maxAttempts * ADMIN_DEVICE_CEILING_MULTIPLIER
    ? null
    : { entry, deviceKey };
}
