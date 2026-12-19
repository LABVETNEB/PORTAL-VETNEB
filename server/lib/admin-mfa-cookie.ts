import { ENV } from "./env.ts";

export const ADMIN_MFA_COOKIE_NAME = "admin_mfa_challenge";

export function buildAdminMfaCookie(token: string, maxAgeSeconds = 5 * 60) {
  const parts = [
    `${ADMIN_MFA_COOKIE_NAME}=${token}`,
    "Path=/api/admin/auth/mfa",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAgeSeconds}`,
  ];

  if (ENV.cookieSecure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}

export function readAdminMfaCookie(cookieHeader: string | undefined) {
  for (const part of cookieHeader?.split(";") ?? []) {
    const [name, ...value] = part.trim().split("=");

    if (name === ADMIN_MFA_COOKIE_NAME) {
      return value.join("=") || null;
    }
  }

  return null;
}
