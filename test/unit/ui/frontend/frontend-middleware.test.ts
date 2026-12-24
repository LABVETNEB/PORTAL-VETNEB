import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";

const MIDDLEWARE_PATH = "frontend/src/proxy.ts";

test("frontend proxy imports Next response and request types", () => {
  const source = read(MIDDLEWARE_PATH);

  assert.ok(source.includes('import { NextResponse, type NextRequest } from "next/server";'));
  assert.ok(source.includes("export function proxy(request: NextRequest)"));
});

test("frontend proxy separates clinic and admin dashboard session cookies", () => {
  const source = read(MIDDLEWARE_PATH);

  assert.ok(source.includes('from "../../shared/session-cookie-names"'));
  assert.ok(source.includes("CLINIC_SESSION_COOKIE_NAME"));
  assert.ok(source.includes("ADMIN_SESSION_COOKIE_NAME"));
  assert.ok(source.includes('const ADMIN_DASHBOARD_PATH_PREFIX = "/dashboard/admin";'));
  assert.ok(source.includes("function isAdminDashboardPath(pathname: string): boolean"));
  assert.ok(source.includes("pathname === ADMIN_DASHBOARD_PATH_PREFIX"));
  assert.ok(source.includes('pathname.startsWith(`${ADMIN_DASHBOARD_PATH_PREFIX}/`)'));
  assert.ok(source.includes("function getRequiredSessionCookieName(pathname: string): string"));
  assert.ok(source.includes("? ADMIN_SESSION_COOKIE_NAME"));
  assert.ok(source.includes(": CLINIC_SESSION_COOKIE_NAME"));
  assert.ok(source.includes("request.cookies.get(requiredCookieName)?.value"));
  assert.ok(source.includes("if (hasRequiredSession) {"));
  assert.ok(source.includes("return forwardDocumentWithNonce(request);"));
  assert.equal(source.includes("hasClinicSession || hasAdminSession"), false);
});

test("frontend proxy redirects unauthenticated admin dashboard to login", () => {
  const source = read(MIDDLEWARE_PATH);

  assert.equal(
    source.includes('return new NextResponse("Not Found", { status: 404 });'),
    false,
  );
  assert.equal(source.includes("notFoundUrl"), false);
  assert.equal(source.includes("NOT_FOUND_PATH"), false);
  assert.ok(source.includes('loginUrl.searchParams.set("next", nextPath);'));
  assert.ok(source.includes("return NextResponse.redirect(loginUrl);"));
});

test("frontend proxy redirects unauthenticated dashboard requests to login with next path", () => {
  const source = read(MIDDLEWARE_PATH);

  assert.ok(source.includes('const LOGIN_PATH = "/login";'));
  assert.ok(source.includes("const loginUrl = request.nextUrl.clone();"));
  assert.ok(source.includes("const nextPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;"));
  assert.ok(source.includes("loginUrl.pathname = LOGIN_PATH;"));
  assert.ok(source.includes('loginUrl.searchParams.set("next", nextPath);'));
  assert.ok(source.includes("return NextResponse.redirect(loginUrl);"));
});

test("frontend proxy remains scoped to dashboard routes only", () => {
  const source = read(MIDDLEWARE_PATH);

  assert.ok(source.includes("export const config = {"));
  assert.ok(source.includes(String.raw`matcher: ["/dashboard/:path*", "/api/:path*", "/((?!api/|_next/|.*\\.).*)"]`));
  assert.equal(source.split('"/api/:path*"').length - 1, 1, "/api only as the SEC-10 signed-client-ip forwarder");
  assert.equal(source.includes('"/login/:path*"'), false);
  assert.equal(source.includes('"/contacto/:path*"'), false);
});
