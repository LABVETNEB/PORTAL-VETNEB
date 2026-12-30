// WBR-17 (VET-18) — navigation gating, not an authorization boundary.
//
// This proxy exists to improve navigation UX: it redirects early, before a
// protected page renders, when the browser did not send the session cookie
// expected for the requested area. The check below only confirms that a
// non-empty cookie with the right name is present — it does not verify a
// signature, decode a token, check expiry, look up a user, or evaluate a
// role or permission. A cookie with the right name can be sent by a client
// that fabricated it, and this proxy would still let the navigation through.
//
// The authoritative boundary is the Fastify backend: every protected API
// route validates the session against the database on each request and
// returns 401 for anything invalid, missing, or expired. On the dashboard,
// that 401 is what actually forces a login redirect for a page whose data
// load failed (see `redirectToLoginOnUnauthorized` in
// `frontend/src/lib/dashboard-server-auth.ts`), independently of whatever
// this proxy decided. No operation that reads or writes protected data may
// ever rely on this proxy's redirect as its only protection — that
// protection must exist in the backend route itself.
import { NextResponse, type NextRequest } from "next/server";

import {
  ADMIN_SESSION_COOKIE_NAME,
  CLINIC_SESSION_COOKIE_NAME,
} from "../../shared/session-cookie-names";
import {
  applyClientIpHeaders,
  buildSignedClientIpHeaders,
} from "./lib/security/client-ip-signing";
import { generateNonce } from "./lib/security/csp-nonce";
import {
  buildCspReportingEndpointConfig,
  buildCsp,
  CSP_REPORT_URI_PATH,
} from "./lib/security/csp-policy";

const LOGIN_PATH = "/login";
const ADMIN_DASHBOARD_PATH_PREFIX = "/dashboard/admin";
const API_PATH_PREFIX = "/api/";
const DASHBOARD_PATH_PREFIX = "/dashboard";
const CSP_HEADER = "Content-Security-Policy";
const PUBLIC_PROFILE_PATH = /^\/profesionales\/([1-9]\d*)$/;
const PUBLIC_LISTING_PATH = /^\/profesionales(?:\/ciudad\/[a-z0-9-]+)?$/;

function signClientIpFor(request: NextRequest, method: string, path: string) {
  return buildSignedClientIpHeaders({
    secret: process.env.CLIENT_IP_SIGNING_SECRET,
    edgeCidrs: process.env.CLIENT_IP_EDGE_CIDRS,
    forwardedFor: request.headers.get("x-forwarded-for"),
    method,
    path,
    nowSeconds: Math.floor(Date.now() / 1000),
  });
}

// SEC-10: en /api/* el proxy NO decide acceso. Sólo elimina cualquier identidad
// de cliente enviada por el navegador y, si la cadena de reenvío valida, firma la
// IP para el backend. Sin secreto o sin estructura válida no firma y el backend
// conserva su propia resolución.
function forwardApiRequestWithSignedClientIp(request: NextRequest) {
  const signed = signClientIpFor(request, request.method, request.nextUrl.pathname);

  return NextResponse.next({
    request: { headers: applyClientIpHeaders(request.headers, signed) },
  });
}

// The public profile page reads its profile on the server, and the listing pages read
// their first clinics. That read is signed here,
// for its exact method and path, so it counts against the visitor's own quota and not
// against one shared by everybody. Any other document only loses forged values.
function signPublicProfessionalsRead(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const read = PUBLIC_LISTING_PATH.test(pathname)
    ? "search"
    : PUBLIC_PROFILE_PATH.exec(pathname)?.[1];

  return read ? signClientIpFor(request, "GET", `/api/public/professionals/${read}`) : null;
}

// Next reads the nonce from the request header and stamps its own scripts; the
// response header is the one the browser evaluates.
function forwardDocumentWithNonce(request: NextRequest) {
  const policy = buildCsp({
    nonce: generateNonce(),
    allowEval: process.env.NODE_ENV !== "production",
    reportUri: CSP_REPORT_URI_PATH,
    reportTo: buildCspReportingEndpointConfig(process.env.NEXT_PUBLIC_SITE_URL)
      ?.reportToGroup,
  });
  const headers = applyClientIpHeaders(request.headers, signPublicProfessionalsRead(request));
  headers.set(CSP_HEADER, policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(CSP_HEADER, policy);

  return response;
}

function isDashboardPath(pathname: string): boolean {
  return (
    pathname === DASHBOARD_PATH_PREFIX ||
    pathname.startsWith(`${DASHBOARD_PATH_PREFIX}/`)
  );
}

function isAdminDashboardPath(pathname: string): boolean {
  return (
    pathname === ADMIN_DASHBOARD_PATH_PREFIX ||
    pathname.startsWith(`${ADMIN_DASHBOARD_PATH_PREFIX}/`)
  );
}

function getRequiredSessionCookieName(pathname: string): string {
  return isAdminDashboardPath(pathname)
    ? ADMIN_SESSION_COOKIE_NAME
    : CLINIC_SESSION_COOKIE_NAME;
}

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname.startsWith(API_PATH_PREFIX)) {
    return forwardApiRequestWithSignedClientIp(request);
  }
  if (!isDashboardPath(pathname)) {
    return forwardDocumentWithNonce(request);
  }
  const requiredCookieName = getRequiredSessionCookieName(pathname);
  const hasRequiredSession = Boolean(
    request.cookies.get(requiredCookieName)?.value,
  );

  if (hasRequiredSession) {
    return forwardDocumentWithNonce(request);
  }

  const loginUrl = request.nextUrl.clone();
  const nextPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;

  loginUrl.pathname = LOGIN_PATH;
  loginUrl.searchParams.set("next", nextPath);

  return NextResponse.redirect(loginUrl);
}

export const config = {
  // Documents only besides the two session and API areas: build assets and any
  // path with a file extension keep the static headers of next.config.ts.
  matcher: ["/dashboard/:path*", "/api/:path*", "/((?!api/|_next/|.*\\.).*)"],
};
