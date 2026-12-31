/**
 * API Client — Portal VETNEB Frontend
 *
 * Funciones wrapper para consumir el backend Fastify existente.
 * El backend corre en: process.env.NEXT_PUBLIC_API_URL.
 * En desarrollo local puede usar fallback a http://localhost:3000.
 *
 * Convención:
 * - Si el endpoint está confirmado en el backend, se llama directamente.
 * - Si el endpoint no está disponible, las funciones devuelven un estado vacío seguro.
 *
 * Autenticación: el backend usa cookies de sesión (credentials: 'include').
 */

import { validateDocumentSource, type DocumentSource } from "@/features/dashboard/presentation/viewer/document-source";

import type {
  AccountDisableKind,
  AccountDisableReasonCode,
  AccountDisableResponse,
  Report,
  FieldVisit,
  RoutePlan,
  RouteMetrics,
  AuthUser,
  LoginCredentials,
  UnifiedLoginCredentials,
  UnifiedLoginResponse,
  UnifiedLoginMfaResponse,
  AdminMfaOptionsResponse,
  AdminMfaRecoveryCodesResponse,
  AdminMfaCredentialsResponse,
  AdminMfaRegistrationResponse,
  ParticularAuthResponse,
  ParticularLoginCredentials,
  DashboardStats,
  SystemHealth,
  AdminSchemaHealthSnapshot,
  MaintenancePurgeDryRunSnapshot,
  AdminSessionsQuery,
  AdminSessionsSnapshot,
  AdminUsersRolesQuery,
  AdminUsersRolesSnapshot,
  AdminClinicUserRoleChangeResponse,
  AdminClinicCreatePayload,
  AdminClinicCreateResponse,
  AdminClinicsSnapshot,
  AdminClinicUpdatePayload,
  AdminClinicUpdateResponse,
  AdminClinicUserCredentialsUpdatePayload,
  AdminClinicUserCredentialsUpdateResponse,
  ClinicUserRole,
  AdminSessionRevocationResponse,
  AdminSessionType,
  AdminFailedLoginAlertsQuery,
  AdminFailedLoginAlertsSnapshot,
} from "@/types";
import {
  getAdminAccessErrorState,
  getAdminAccessErrorStatus,
  isAdminAccessErrorStatus,
} from "@/lib/api-error";
import { ApiResponseError } from "@/lib/api-error";
import { publishAdminAccessErrorStatus } from "@/lib/admin-access-error";
import {
  isStepUpRequiredResponse,
  requestAdminStepUp,
  STEP_UP_CANCELLED_MESSAGE,
} from "@/lib/admin-step-up";
import type { ClinicAttention } from "@/lib/clinic-attention";
import { CLIENT_APP_VERSION, CLIENT_VERSION_HEADER } from "@/lib/app-version";
import { publishClientVersionUnsupported } from "@/lib/client-version-error";
import {
  buildGlobalSearchQueryString,
  GLOBAL_SEARCH_INVALID_CURSOR_MESSAGE,
  globalSearchPathFor,
  globalSearchStatesPathFor,
  isGlobalSearchContinuation,
  readGlobalSearchSavedState,
  type GlobalSearchGroup,
  type GlobalSearchKind,
  type GlobalSearchRequest,
  type GlobalSearchResult,
  type GlobalSearchSavedState,
  type GlobalSearchSurface,
} from "@/lib/global-search";
import { isSearchStateId } from "@/lib/dashboard/navigation/searchNavigation";

const CLIENT_VERSION_UNSUPPORTED_CODE = "CLIENT_VERSION_UNSUPPORTED";

const LOCAL_DEVELOPMENT_API_BASE_URL = "http://localhost:3000";
const SAME_ORIGIN_API_BASE_URL = "";

// Origen exacto del fixture HTTP hermético que Playwright arranca en CI para
// e2e:ci contra el bundle productivo (`next start`). Es la única grieta
// permitida en el guard de producción de abajo — ver isE2eLocalFixtureOriginAllowed.
const E2E_FIXTURE_API_ORIGIN = "http://127.0.0.1:3107";

export const PUBLIC_API_CONFIGURATION_ERROR_MESSAGE =
  "El servicio público no está configurado para recibir solicitudes. Contacte a VETNEB por los canales oficiales.";
export const BACKEND_CONNECTION_ERROR_MESSAGE =
  "No se pudo conectar con el backend. Verifique sesión admin, CORS y despliegue backend/frontend.";
export const BACKEND_OPERATION_ERROR_MESSAGE =
  "El backend no pudo completar la operación. Reintentá y, si persiste, revisá estado del sistema y logs de backend.";
export const LOGIN_RATE_LIMIT_CLIENT_ERROR_MESSAGE =
  "Acceso temporalmente restringido. Intentá nuevamente más tarde.";

function isLocalOrLanHostname(hostname: string): boolean {
  const normalizedHost = hostname.trim().toLowerCase();

  if (
    normalizedHost === "localhost" ||
    normalizedHost === "127.0.0.1" ||
    normalizedHost === "::1"
  ) {
    return true;
  }

  return normalizedHost.startsWith("192.168.");
}

function normalizeApiBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

// Fail-closed: las 4 condiciones deben cumplirse simultáneamente. Lee
// process.env directo (no los overrides de `input` de resolveApiBaseUrlForRuntime)
// para que un test no pueda simular esta grieta sin que el proceso real esté
// en CI de e2e:ci contra next start. Nunca debe ampliarse a otro host/puerto.
function isE2eLocalFixtureOriginAllowed(origin: string): boolean {
  return (
    process.env.NODE_ENV === "production" &&
    process.env.CI === "true" &&
    process.env.VETNEB_E2E_ALLOW_LOCAL_API === "1" &&
    origin === E2E_FIXTURE_API_ORIGIN
  );
}

export function resolveApiBaseUrlForRuntime(input: {
  nodeEnv?: string;
  nextPublicApiUrl?: string;
  isBrowserRuntime?: boolean;
} = {}): string {
  const nodeEnv = input.nodeEnv ?? process.env.NODE_ENV ?? "development";
  const nextPublicApiUrl = (
    input.nextPublicApiUrl ?? process.env.NEXT_PUBLIC_API_URL ?? ""
  ).trim();
  const isDevelopment = nodeEnv === "development";
  const isBrowserRuntime =
    input.isBrowserRuntime ?? typeof window !== "undefined";

  // Browser calls stay same-origin so `/api/*` can be served by the deployed
  // host or proxied by Next rewrites without exposing cross-origin cookies.
  if (isBrowserRuntime) {
    return SAME_ORIGIN_API_BASE_URL;
  }

  if (!nextPublicApiUrl) {
    if (isDevelopment) {
      return LOCAL_DEVELOPMENT_API_BASE_URL;
    }

    throw new Error(PUBLIC_API_CONFIGURATION_ERROR_MESSAGE);
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(nextPublicApiUrl);
  } catch {
    throw new Error(PUBLIC_API_CONFIGURATION_ERROR_MESSAGE);
  }

  // e2e:ci runs the real production bundle (`next start`) against a local
  // HTTP fixture, so this is the one legitimate case where a local/LAN
  // origin must pass the guard below. Everything else keeps failing closed.
  if (
    !isDevelopment &&
    isLocalOrLanHostname(parsedUrl.hostname) &&
    isE2eLocalFixtureOriginAllowed(parsedUrl.origin)
  ) {
    return normalizeApiBaseUrl(nextPublicApiUrl);
  }

  if (!isDevelopment && isLocalOrLanHostname(parsedUrl.hostname)) {
    throw new Error(PUBLIC_API_CONFIGURATION_ERROR_MESSAGE);
  }

  return normalizeApiBaseUrl(nextPublicApiUrl);
}

function warnApiFallback(functionName: string, error: unknown): void {
  switch (functionName) {
    case "getReports":
      console.warn("[API] getReports: endpoint no disponible");
      break;
    case "searchReports":
      console.warn("[API] searchReports: endpoint no disponible");
      break;
    case "getLogisticsFieldVisits":
      console.warn("[API] getLogisticsFieldVisits: endpoint no disponible");
      break;
    case "getRoutePlans":
      console.warn("[API] getRoutePlans: endpoint no disponible");
      break;
    case "getRoutePlanMetrics":
      console.warn("[API] getRoutePlanMetrics: endpoint no disponible");
      break;
    case "getAuditEntries":
      console.warn("[API] getAuditEntries: endpoint no disponible");
      break;
    case "getAdminSystemHealth":
      console.warn("[API] getAdminSystemHealth: endpoint no disponible");
      break;
    default:
      console.warn(`[API] ${functionName}: endpoint no disponible`);
      break;
  }

  if (process.env.NODE_ENV === "development") {
    const errorDetail =
      error instanceof Error ? error.message : String(error);
    console.warn(`[API] ${functionName}: ${errorDetail}`);
  }
}

export class RateLimitError extends Error {
  readonly retryAfterSeconds: number | null;

  constructor(message: string, retryAfterSeconds: number | null) {
    super(message);
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function parseRetryAfterSeconds(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") {
    return null;
  }

  const retryAfterSeconds =
    typeof value === "number" ? value : Number.parseInt(value, 10);

  if (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds < 0) {
    return null;
  }

  return retryAfterSeconds;
}

function readRetryAfterSeconds(
  headers: Headers,
  body?: { retryAfterSeconds?: unknown; retryAfter?: unknown },
): number | null {
  return (
    parseRetryAfterSeconds(headers.get("Retry-After")) ??
    parseRetryAfterSeconds(headers.get("RateLimit-Reset")) ??
    parseRetryAfterSeconds(body?.retryAfterSeconds) ??
    parseRetryAfterSeconds(body?.retryAfter)
  );
}

function buildRateLimitErrorMessage(
  retryAfterSeconds: number | null,
): string {
  const baseMessage = LOGIN_RATE_LIMIT_CLIENT_ERROR_MESSAGE;

  if (retryAfterSeconds === null || retryAfterSeconds === 0) {
    return baseMessage;
  }

  if (retryAfterSeconds >= 60) {
    const retryAfterMinutes = Math.ceil(retryAfterSeconds / 60);
    const unit = retryAfterMinutes === 1 ? "minuto" : "minutos";

    return `${baseMessage} Reintente en ${retryAfterMinutes} ${unit}.`;
  }

  const unit = retryAfterSeconds === 1 ? "segundo" : "segundos";

  return `${baseMessage} Reintente en ${retryAfterSeconds} ${unit}.`;
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  stepUpRetried = false,
): Promise<T> {
  const apiBaseUrl = resolveApiBaseUrlForRuntime();
  const headers = new Headers(options.headers);

  const hasFormDataBody =
    typeof FormData !== "undefined" && options.body instanceof FormData;

  if (
    options.body !== undefined &&
    !hasFormDataBody &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  if (!headers.has(CLIENT_VERSION_HEADER)) {
    headers.set(CLIENT_VERSION_HEADER, CLIENT_APP_VERSION);
  }

  let res: Response;

  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      ...options,
      credentials: options.credentials ?? "include",
      headers,
    });
  } catch (error) {
    if (process.env.NODE_ENV === "development") {
      const errorDetail =
        error instanceof Error ? error.message : String(error);
      // Path only: query strings carry search text and continuation cursors.
      console.warn(`[API] ${path.split("?")[0]}: ${errorDetail}`);
    }

    if (error instanceof TypeError) {
      throw new Error(BACKEND_CONNECTION_ERROR_MESSAGE);
    }

    throw error;
  }

  if (!res.ok) {
    // La reconfirmación pendiente no es una falta de permisos: se resuelve antes
    // de que el 403 publique el estado de acceso denegado.
    if (
      res.status === 403 &&
      isAdminApiPath(path) &&
      (await isStepUpRequiredResponse(res))
    ) {
      if (!stepUpRetried && (await requestAdminStepUp())) {
        return apiFetch<T>(path, options, true);
      }

      throw new ApiResponseError(403, STEP_UP_CANCELLED_MESSAGE);
    }

    if (isAdminApiPath(path) && isAdminAccessErrorStatus(res.status)) {
      publishAdminAccessErrorStatus(res.status);
      const accessState = getAdminAccessErrorState(res.status);

      if (accessState) {
        throw new ApiResponseError(res.status, accessState.message);
      }
    }

    const body = (await res.json().catch(() => ({}))) as {
      error?: unknown;
      message?: unknown;
      code?: unknown;
      minimumClientVersion?: unknown;
      clientVersion?: unknown;
      retryAfterSeconds?: unknown;
      retryAfter?: unknown;
    };
    const backendMessage =
      typeof body.error === "string" && body.error.trim()
        ? body.error
        : typeof body.message === "string" && body.message.trim()
          ? body.message
          : null;

    if (
      res.status === 426 &&
      body.code === CLIENT_VERSION_UNSUPPORTED_CODE
    ) {
      publishClientVersionUnsupported({
        minimumClientVersion:
          typeof body.minimumClientVersion === "string"
            ? body.minimumClientVersion
            : "",
        clientVersion:
          typeof body.clientVersion === "string" ? body.clientVersion : "",
      });
    }

    if (res.status === 429) {
      const retryAfterSeconds = readRetryAfterSeconds(res.headers, body);

      throw new RateLimitError(
        buildRateLimitErrorMessage(retryAfterSeconds),
        retryAfterSeconds,
      );
    }

    if (backendMessage) {
      throw new ApiResponseError(res.status, backendMessage);
    }

    if (res.status >= 500) {
      throw new ApiResponseError(
        res.status,
        BACKEND_OPERATION_ERROR_MESSAGE,
      );
    }

    throw new ApiResponseError(res.status, `HTTP ${res.status}`);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

function isAdminApiPath(path: string): boolean {
  return path === "/api/admin" || path.startsWith("/api/admin/");
}

export async function loginClinic(
  credentials: LoginCredentials,
): Promise<AuthUser> {
  return apiFetch<AuthUser>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(credentials),
  });
}

export async function loginUnified(
  credentials: UnifiedLoginCredentials,
): Promise<UnifiedLoginResponse | UnifiedLoginMfaResponse> {
  return apiFetch<UnifiedLoginResponse | UnifiedLoginMfaResponse>(
    "/api/auth/login",
    {
      method: "POST",
      body: JSON.stringify(credentials),
    },
  );
}

const ADMIN_MFA_PATH = "/api/admin/auth/mfa";

function postAdminMfa<T>(path: string, body: unknown = {}): Promise<T> {
  return apiFetch<T>(`${ADMIN_MFA_PATH}${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function requestAdminMfaLoginOptions(): Promise<AdminMfaOptionsResponse> {
  return postAdminMfa<AdminMfaOptionsResponse>("/login/options");
}

export async function verifyAdminMfaLogin(
  response: unknown,
): Promise<{ success: true }> {
  return postAdminMfa<{ success: true }>("/login/verify", { response });
}

export async function startAdminMfaRecovery(
  code: string,
): Promise<AdminMfaOptionsResponse> {
  return postAdminMfa<AdminMfaOptionsResponse>("/recovery", { code });
}

export async function listAdminMfaCredentials(): Promise<AdminMfaCredentialsResponse> {
  return apiFetch<AdminMfaCredentialsResponse>(`${ADMIN_MFA_PATH}/credentials`);
}

export async function requestAdminMfaRegistrationOptions(
  password: string,
): Promise<AdminMfaOptionsResponse> {
  return postAdminMfa<AdminMfaOptionsResponse>("/credentials/options", {
    password,
  });
}

export async function verifyAdminMfaRegistration(
  response: unknown,
  label: string,
): Promise<AdminMfaRegistrationResponse> {
  return postAdminMfa<AdminMfaRegistrationResponse>("/credentials/verify", {
    response,
    label,
  });
}

export async function revokeAdminMfaCredential(
  credentialId: number,
): Promise<{ success: true }> {
  return postAdminMfa<{ success: true }>(`/credentials/${credentialId}/revoke`);
}

export async function regenerateAdminMfaRecoveryCodes(): Promise<AdminMfaRecoveryCodesResponse> {
  return postAdminMfa<AdminMfaRecoveryCodesResponse>("/recovery-codes");
}

export async function requestAdminStepUpOptions(): Promise<AdminMfaOptionsResponse> {
  return postAdminMfa<AdminMfaOptionsResponse>("/step-up/options");
}

export async function verifyAdminStepUp(
  response: unknown,
): Promise<{ success: true }> {
  return postAdminMfa<{ success: true }>("/step-up/verify", { response });
}

export async function completeAdminMfaRecovery(
  response: unknown,
  label: string,
): Promise<AdminMfaRecoveryCodesResponse> {
  return postAdminMfa<AdminMfaRecoveryCodesResponse>("/recovery/verify", {
    response,
    label,
  });
}

export async function getClinicSession(): Promise<AuthUser | null> {
  try {
    return await apiFetch<AuthUser>("/api/auth/me");
  } catch {
    return null;
  }
}

export async function logout(): Promise<void> {
  await apiFetch<void>("/api/auth/logout", { method: "POST" });
}

export async function logoutAdmin(): Promise<void> {
  await apiFetch<void>("/api/admin/auth/logout", { method: "POST" });
}

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

export type ChangePasswordResponse = {
  success: true;
};

export async function changeClinicPassword(
  input: ChangePasswordInput,
): Promise<ChangePasswordResponse> {
  return apiFetch<ChangePasswordResponse>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify({
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    }),
  });
}

export async function changeAdminPassword(
  input: ChangePasswordInput,
): Promise<ChangePasswordResponse> {
  return apiFetch<ChangePasswordResponse>("/api/admin/auth/change-password", {
    method: "POST",
    body: JSON.stringify({
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    }),
  });
}

export async function loginParticular(
  credentials: ParticularLoginCredentials,
): Promise<ParticularAuthResponse> {
  return apiFetch<ParticularAuthResponse>("/api/particular/auth/login", {
    method: "POST",
    body: JSON.stringify(credentials),
  });
}

const PARTICULAR_SESSION_RECOVERABLE_ERRORS = new Set([
  "Particular no autenticado",
  "Sesión particular inválida",
  "Sesión particular expirada",
  "Token particular inválido o inactivo",
]);

export async function getParticularSession(): Promise<ParticularAuthResponse | null> {
  try {
    return await apiFetch<ParticularAuthResponse>("/api/particular/auth/me");
  } catch (error) {
    if (
      error instanceof Error &&
      PARTICULAR_SESSION_RECOVERABLE_ERRORS.has(error.message)
    ) {
      return null;
    }

    throw error;
  }
}

export async function logoutParticular(): Promise<void> {
  await apiFetch<void>("/api/particular/auth/logout", { method: "POST" });
}

export async function getParticularReportPreviewUrl(): Promise<string> {
  const response = await apiFetch<{ success: true; previewUrl: string }>(
    "/api/particular/auth/report/preview-url",
  );

  return response.previewUrl;
}

export async function getParticularReportDownloadUrl(): Promise<string> {
  const response = await apiFetch<{ success: true; downloadUrl: string }>(
    "/api/particular/auth/report/download-url",
  );

  return response.downloadUrl;
}

const PARTICULAR_STUDY_TRACKING_RECOVERABLE_ERRORS = new Set([
  "Particular no autenticado",
  "Sesión particular inválida",
  "Sesión particular expirada",
  "Token particular inválido o inactivo",
  "Seguimiento no encontrado para el token particular autenticado",
]);

export async function getParticularStudyTrackingCase(): Promise<AdminStudyTrackingCaseSummary | null> {
  try {
    const response = await apiFetch<{
      success: true;
      trackingCase: AdminStudyTrackingCaseSummary;
    }>("/api/particular/study-tracking/me");
    return response.trackingCase;
  } catch (error) {
    if (
      error instanceof Error &&
      PARTICULAR_STUDY_TRACKING_RECOVERABLE_ERRORS.has(error.message)
    ) {
      return null;
    }

    throw error;
  }
}

type ReportReadOptions = {
  throwOnError?: boolean;
};

export type PaginatedReports = {
  reports: Report[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export async function getReports(
  options?: RequestInit,
  params?: {
    status?: string;
    limit?: number;
    offset?: number;
  },
  readOptions: ReportReadOptions = {},
): Promise<Report[]> {
  try {
    const query = new URLSearchParams();

    if (params?.status?.trim()) {
      query.set("status", params.status.trim());
    }

    if (typeof params?.limit === "number") {
      query.set("limit", String(params.limit));
    }

    if (typeof params?.offset === "number") {
      query.set("offset", String(params.offset));
    }

    const qs = query.toString();
    const res = await apiFetch<{ reports: Report[] }>(
      `/api/reports${qs ? `?${qs}` : ""}`,
      options,
    );
    return res.reports ?? [];
  } catch (error) {
    warnApiFallback("getReports", error);
    if (readOptions.throwOnError) {
      throw error;
    }

    return [];
  }
}

export async function searchReports(
  params: {
    query?: string;
    status?: string;
    studyType?: string;
  },
  options?: RequestInit,
  readOptions: ReportReadOptions = {},
): Promise<Report[]> {
  try {
    const qs = new URLSearchParams(
      Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined),
      ) as Record<string, string>,
    ).toString();
    const res = await apiFetch<{ reports: Report[] }>(
      `/api/reports/search${qs ? `?${qs}` : ""}`,
      options,
    );
    return res.reports ?? [];
  } catch (error) {
    warnApiFallback("searchReports", error);
    if (readOptions.throwOnError) {
      throw error;
    }

    return [];
  }
}

export async function getReportsPaginated(
  options?: RequestInit,
  params?: {
    status?: string;
    page?: number;
    pageSize?: number;
  },
  readOptions: ReportReadOptions = {},
): Promise<PaginatedReports> {
  const page = Math.max(1, params?.page ?? 1);
  const pageSize = Math.min(Math.max(1, params?.pageSize ?? 20), 100);
  const offset = (page - 1) * pageSize;

  try {
    const query = new URLSearchParams();

    if (params?.status?.trim()) {
      query.set("status", params.status.trim());
    }

    query.set("limit", String(pageSize));
    query.set("offset", String(offset));

    const qs = query.toString();
    const res = await apiFetch<{
      reports: Report[];
      total?: number;
      totalPages?: number;
    }>(`/api/reports${qs ? `?${qs}` : ""}`, options);

    const reports = res.reports ?? [];
    const total = res.total ?? reports.length;
    const totalPages = res.totalPages ?? (total > 0 ? Math.ceil(total / pageSize) : 0);

    return { reports, total, page, pageSize, totalPages };
  } catch (error) {
    if (readOptions.throwOnError) {
      throw error;
    }

    return { reports: [], total: 0, page, pageSize, totalPages: 0 };
  }
}

export async function searchReportsPaginated(
  params: {
    query?: string;
    status?: string;
    studyType?: string;
    page?: number;
    pageSize?: number;
  },
  options?: RequestInit,
  readOptions: ReportReadOptions = {},
): Promise<PaginatedReports> {
  const page = Math.max(1, params?.page ?? 1);
  const pageSize = Math.min(Math.max(1, params?.pageSize ?? 20), 100);
  const offset = (page - 1) * pageSize;

  try {
    const searchParams = new URLSearchParams(
      Object.fromEntries(
        Object.entries({
          query: params.query,
          status: params.status,
          studyType: params.studyType,
          limit: String(pageSize),
          offset: String(offset),
        }).filter(([, v]) => v !== undefined),
      ) as Record<string, string>,
    );
    const qs = searchParams.toString();
    const res = await apiFetch<{
      reports: Report[];
      total?: number;
      totalPages?: number;
    }>(`/api/reports/search${qs ? `?${qs}` : ""}`, options);

    const reports = res.reports ?? [];
    const total = res.total ?? reports.length;
    const totalPages = res.totalPages ?? (total > 0 ? Math.ceil(total / pageSize) : 0);

    return { reports, total, page, pageSize, totalPages };
  } catch (error) {
    if (readOptions.throwOnError) {
      throw error;
    }

    return { reports: [], total: 0, page, pageSize, totalPages: 0 };
  }
}

/**
 * GLOBAL-SEARCH-2: authorized record search. The clinic tenant comes from the
 * session cookie on the server; this client never sends a clinic id for it.
 */
/**
 * The server rejected a continuation cursor (`400 Cursor de búsqueda
 * inválido`): expired, tampered or bound to another search. Only thrown for a
 * request that carried a cursor; any other 400, 401, 403 or 429 keeps its own
 * error type. The message never carries the cursor.
 */
export class GlobalSearchCursorRejectedError extends Error {
  constructor() {
    super(GLOBAL_SEARCH_INVALID_CURSOR_MESSAGE);
    this.name = "GlobalSearchCursorRejectedError";
  }
}

function normalizeGlobalSearchGroups(value: unknown): GlobalSearchGroup[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): GlobalSearchGroup[] => {
    if (!entry || typeof entry !== "object") return [];
    const group = entry as Partial<Record<keyof GlobalSearchGroup, unknown>>;
    if (typeof group.kind !== "string") return [];
    const hasMore = group.hasMore === true;
    const nextCursor =
      hasMore && typeof group.nextCursor === "string" && group.nextCursor.length > 0
        ? group.nextCursor
        : null;
    return [
      {
        kind: group.kind as GlobalSearchKind,
        returned: typeof group.returned === "number" ? group.returned : 0,
        hasMore,
        nextCursor,
      },
    ];
  });
}

export async function searchDashboardGlobal(
  surface: GlobalSearchSurface,
  request: GlobalSearchRequest,
  options: RequestInit = {},
): Promise<GlobalSearchResult> {
  const query = buildGlobalSearchQueryString(surface, request);
  let res: GlobalSearchResult & { success?: boolean };
  try {
    res = await apiFetch<GlobalSearchResult & { success?: boolean }>(
      `${globalSearchPathFor(surface)}?${query}`,
      { ...options, cache: "no-store" },
    );
  } catch (error) {
    if (
      isGlobalSearchContinuation(request) &&
      error instanceof ApiResponseError &&
      error.status === 400 &&
      error.message === GLOBAL_SEARCH_INVALID_CURSOR_MESSAGE
    ) {
      throw new GlobalSearchCursorRejectedError();
    }
    throw error;
  }

  return {
    query: typeof res.query === "string" ? res.query : request.query,
    hits: Array.isArray(res.hits) ? res.hits : [],
    groups: normalizeGlobalSearchGroups(res.groups),
    limit: typeof res.limit === "number" ? res.limit : request.limit,
    offset: typeof res.offset === "number" ? res.offset : (request.offset ?? 0),
  };
}

/**
 * A saved search that is missing, expired, malformed or belongs to another
 * session, clinic or surface: the server answers all of them with the same
 * 404, so the client cannot (and does not try to) tell them apart. The message
 * is fixed; nothing the server says is echoed.
 */
export class GlobalSearchStateUnavailableError extends Error {
  constructor() {
    super("La búsqueda guardada venció o no está disponible");
    this.name = "GlobalSearchStateUnavailableError";
  }
}

/**
 * GLOBAL-SEARCH-DRIVE-A4: saves the canonical text and the category of a
 * search for this session and returns its opaque id (the only thing `?sq=`
 * carries). Never sends results, cursors or hits; the id is validated before it
 * is trusted, and the text is never logged.
 */
export async function saveGlobalSearchState(
  surface: GlobalSearchSurface,
  state: GlobalSearchSavedState,
  options: RequestInit = {},
): Promise<{ readonly id: string }> {
  const res = await apiFetch<{ success?: boolean; id?: unknown }>(globalSearchStatesPathFor(surface), {
    ...options,
    method: "POST",
    cache: "no-store",
    body: JSON.stringify(state.kinds.length > 0 ? { q: state.q, kinds: state.kinds.join(",") } : { q: state.q }),
  });
  if (!isSearchStateId(res.id)) throw new Error("Respuesta de búsqueda guardada inválida.");
  return { id: res.id };
}

/**
 * GLOBAL-SEARCH-DRIVE-A4: reads a saved search back. 404 (the one answer for
 * missing, expired, foreign or malformed) becomes `GlobalSearchStateUnavailableError`;
 * any other failure keeps its own error type. An id that is not a UUID v4 is
 * rejected without a request.
 */
export async function loadGlobalSearchState(
  surface: GlobalSearchSurface,
  id: string,
  options: RequestInit = {},
): Promise<GlobalSearchSavedState> {
  if (!isSearchStateId(id)) throw new GlobalSearchStateUnavailableError();
  try {
    const res = await apiFetch<{ success?: boolean; q?: unknown; kinds?: unknown }>(
      `${globalSearchStatesPathFor(surface)}/${id}`,
      { ...options, cache: "no-store" },
    );
    const state = readGlobalSearchSavedState(surface, res);
    if (state === null) throw new GlobalSearchStateUnavailableError();
    return state;
  } catch (error) {
    if (error instanceof ApiResponseError && error.status === 404) throw new GlobalSearchStateUnavailableError();
    throw error;
  }
}

/**
 * GLOBAL-SEARCH-3A: one report of the session's clinic by id. `null` when the
 * server answers 404 (foreign, missing or deleted are indistinguishable by
 * contract); any other failure throws.
 */
export async function getClinicReportById(
  reportId: number,
  options: RequestInit = {},
): Promise<Report | null> {
  try {
    const res = await apiFetch<{ success?: boolean; report?: Report }>(
      `/api/reports/${reportId}`,
      { ...options, cache: "no-store" },
    );
    return res.report ?? null;
  } catch (error) {
    if (error instanceof ApiResponseError && error.status === 404) return null;
    throw error;
  }
}

/** GLOBAL-SEARCH-3A: one admin workflow item by report id; `null` on 404. */
export async function getAdminReportWorkflowItem(
  reportId: number,
  options: RequestInit = {},
): Promise<AdminReportWorkflowItem | null> {
  try {
    const res = await apiFetch<{ success?: boolean; report?: AdminReportWorkflowItem }>(
      `/api/admin/report-workflow/${reportId}`,
      { ...options, cache: "no-store" },
    );
    return res.report ?? null;
  } catch (error) {
    if (error instanceof ApiResponseError && error.status === 404) return null;
    throw error;
  }
}

type AdminReportUploadResponse = {
  success: true;
  message: string;
  report: Report;
};

export async function getReportDownloadUrl(
  reportId: number,
  options: { scope?: "clinic" | "admin" } = {},
): Promise<string | null> {
  const basePath =
    options.scope === "admin" ? "/api/admin/reports" : "/api/reports";
  const res = await apiFetch<{
    success?: true;
    downloadUrl?: string | null;
    url?: string | null;
  }>(
    `${basePath}/${reportId}/download-url`,
  );

  return res.downloadUrl ?? res.url ?? null;
}

export async function getReportPreviewUrl(
  reportId: number,
  options: { scope?: "clinic" | "admin" } = {},
): Promise<string | null> {
  const basePath =
    options.scope === "admin" ? "/api/admin/reports" : "/api/reports";
  const res = await apiFetch<{
    success?: true;
    previewUrl?: string | null;
    url?: string | null;
  }>(
    `${basePath}/${reportId}/preview-url`,
  );

  return res.previewUrl ?? res.url ?? null;
}

export async function getAdminReportDocumentSource(reportId: number): Promise<{ source: DocumentSource; trustedOrigin: string }> {
  const descriptor = await apiFetch<{
  previewUrl: string;
  mimeType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
  trustedOrigin: string;
  expiresInSeconds: number;
  }>(`/api/admin/reports/${reportId}/preview-url?viewer=1`);
  const source: DocumentSource = {
    kind: descriptor.mimeType === "application/pdf" ? "pdf" : "image",
    mimeType: descriptor.mimeType,
    url: descriptor.previewUrl,
  };
  if (!Number.isSafeInteger(descriptor.expiresInSeconds) || descriptor.expiresInSeconds < 1 || !validateDocumentSource(source, { trustedOrigins: [descriptor.trustedOrigin] })) {
    throw new Error("Documento no verificable para visualización.");
  }
  return { source, trustedOrigin: descriptor.trustedOrigin };
}

export async function getAdminReportDownloadDescriptor(reportId: number): Promise<string> {
  const descriptor = await apiFetch<{
  downloadUrl: string;
  trustedOrigin: string;
  expiresInSeconds: number;
  }>(`/api/admin/reports/${reportId}/download-url?viewer=1`);
  try {
    const url = new URL(descriptor.downloadUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.origin !== descriptor.trustedOrigin || !Number.isSafeInteger(descriptor.expiresInSeconds) || descriptor.expiresInSeconds < 1) throw new Error();
  } catch { throw new Error("Enlace de descarga no verificable."); }
  return descriptor.downloadUrl;
}

export async function uploadAdminReport(
  formData: FormData,
  options?: RequestInit,
): Promise<AdminReportUploadResponse> {
  return apiFetch<AdminReportUploadResponse>("/api/admin/reports/upload", {
    ...options,
    method: "POST",
    body: formData,
  });
}


export type AdminParticularTokenSummary = {
  id: number;
  clinicId: number;
  reportId: number | null;
  tokenLast4: string;
  tutorLastName: string;
  petName: string;
  petAge: string;
  petBreed: string;
  petSex: string;
  petSpecies: string;
  sampleLocation: string;
  sampleEvolution: string;
  detailsLesion: string | null;
  extractionDate: string;
  shippingDate: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdByAdminId: number | null;
  createdByClinicUserId: number | null;
  hasLinkedReport: boolean;
};

export type AdminParticularTokensSnapshot = {
  success: true;
  count: number;
  particularTokens: AdminParticularTokenSummary[];
  pagination: {
    limit: number;
    offset: number;
  };
  filters: {
    clinicId: number | null;
  };
};

export type AdminParticularTokenDetail = AdminParticularTokenSummary & {
  report: Report | null;
};

export type AdminParticularTokenReportLinkResponse = {
  success: true;
  message: string;
  particularToken: AdminParticularTokenDetail | null;
};


export type AdminParticularTokenCreatePayload = {
  clinicId: number;
  reportId?: number | null;
  recipientEmail: string;
  tutorLastName: string;
  petName: string;
  petAge: string;
  petBreed: string;
  petSex: string;
  petSpecies: string;
  sampleLocation: string;
  sampleEvolution: string;
  detailsLesion: string;
  extractionDate: string;
  shippingDate: string;
};

export type AdminParticularTokenCreateResponse = {
  success: true;
  message: string;
  token: string;
  particularToken: AdminParticularTokenSummary;
};

export async function createAdminParticularToken(
  payload: AdminParticularTokenCreatePayload,
  options?: RequestInit,
): Promise<AdminParticularTokenCreateResponse> {
  return apiFetch<AdminParticularTokenCreateResponse>(
    "/api/admin/particular-tokens",
    {
      ...options,
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function getAdminParticularTokens(
  params: {
    clinicId?: number;
    limit?: number;
    offset?: number;
  } = {},
  options?: RequestInit,
): Promise<AdminParticularTokensSnapshot> {
  const query = new URLSearchParams();

  if (typeof params.clinicId === "number") {
    query.set("clinicId", String(params.clinicId));
  }

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  const qs = query.toString();

  return apiFetch<AdminParticularTokensSnapshot>(
    `/api/admin/particular-tokens${qs ? `?${qs}` : ""}`,
    options,
  );
}

export async function linkAdminParticularTokenReport(
  tokenId: number,
  reportId: number | null,
  options?: RequestInit,
): Promise<AdminParticularTokenReportLinkResponse> {
  return apiFetch<AdminParticularTokenReportLinkResponse>(
    `/api/admin/particular-tokens/${tokenId}/report`,
    {
      ...options,
      method: "PATCH",
      body: JSON.stringify({ reportId }),
    },
  );
}

export type AdminParticularTokenRevokeResponse = {
  success: true;
  message: string;
  particularToken: AdminParticularTokenDetail | null;
};

export async function revokeAdminParticularToken(
  tokenId: number,
  options?: RequestInit,
): Promise<AdminParticularTokenRevokeResponse> {
  return apiFetch<AdminParticularTokenRevokeResponse>(
    `/api/admin/particular-tokens/${tokenId}/revoke`,
    {
      ...options,
      method: "PATCH",
    },
  );
}

export type AdminParticularTokenDeleteResponse = {
  success: true;
  message: string;
  deletedTokenId: number;
};

export async function deleteAdminParticularToken(
  tokenId: number,
  options?: RequestInit,
): Promise<AdminParticularTokenDeleteResponse> {
  return apiFetch<AdminParticularTokenDeleteResponse>(
    `/api/admin/particular-tokens/${tokenId}`,
    {
      ...options,
      method: "DELETE",
    },
  );
}

export type ClinicParticularTokenSummary = AdminParticularTokenSummary;

export type ClinicParticularTokensSnapshot = {
  success: true;
  count: number;
  particularTokens: ClinicParticularTokenSummary[];
  pagination: {
    limit: number;
    offset: number;
  };
};

export type ClinicParticularTokenCreatePayload = {
  reportId?: number | null;
  recipientEmail: string;
  tutorLastName: string;
  petName: string;
  petAge: string;
  petBreed: string;
  petSex: string;
  petSpecies: string;
  sampleLocation: string;
  sampleEvolution: string;
  detailsLesion: string;
  extractionDate: string;
  shippingDate: string;
};

export type ClinicParticularTokenCreateResponse = {
  success: true;
  message: string;
  token: string;
  particularToken: ClinicParticularTokenSummary;
};

export type ClinicParticularTokenReportLinkResponse = {
  success: true;
  message: string;
  particularToken: ClinicParticularTokenSummary | null;
};

export async function getClinicParticularTokens(
  params: {
    limit?: number;
    offset?: number;
  } = {},
  options?: RequestInit,
): Promise<ClinicParticularTokensSnapshot> {
  const query = new URLSearchParams();

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  const qs = query.toString();

  return apiFetch<ClinicParticularTokensSnapshot>(
    `/api/particular-tokens${qs ? `?${qs}` : ""}`,
    options,
  );
}

export async function createClinicParticularToken(
  payload: ClinicParticularTokenCreatePayload,
  options?: RequestInit,
): Promise<ClinicParticularTokenCreateResponse> {
  return apiFetch<ClinicParticularTokenCreateResponse>(
    "/api/particular-tokens",
    {
      ...options,
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function linkClinicParticularTokenReport(
  tokenId: number,
  reportId: number | null,
  options?: RequestInit,
): Promise<ClinicParticularTokenReportLinkResponse> {
  return apiFetch<ClinicParticularTokenReportLinkResponse>(
    `/api/particular-tokens/${tokenId}/report`,
    {
      ...options,
      method: "PATCH",
      body: JSON.stringify({ reportId }),
    },
  );
}

export type AdminStudyTrackingStage =
  | "reception"
  | "processing"
  | "evaluation"
  | "report_development"
  | "delivered";

export type AdminStudyTrackingCaseSummary = {
  id: number;
  clinicId: number;
  reportId: number | null;
  particularTokenId: number | null;
  createdByAdminId: number | null;
  createdByClinicUserId: number | null;
  labReceivedAt: string;
  receptionAt: string;
  estimatedDeliveryAt: string;
  estimatedDeliveryAutoCalculatedAt: string;
  estimatedDeliveryWasManuallyAdjusted: boolean;
  currentStage: AdminStudyTrackingStage;
  processingAt: string | null;
  evaluationAt: string | null;
  reportDevelopmentAt: string | null;
  deliveredAt: string | null;
  specialStainRequired: boolean;
  specialStainNotifiedAt: string | null;
  paymentUrl: string | null;
  adminContactEmail: string | null;
  adminContactPhone: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminStudyTrackingCreatePayload = {
  clinicId: number;
  reportId?: number | null;
  particularTokenId?: number | null;
  labReceivedAt: string;
  receptionAt?: string;
  estimatedDeliveryAt?: string | null;
  currentStage?: AdminStudyTrackingStage;
  specialStainRequired?: boolean;
  paymentUrl?: string | null;
  adminContactEmail?: string | null;
  adminContactPhone?: string | null;
  notes?: string | null;
};

export type AdminStudyTrackingCreateResponse = {
  success: true;
  message: string;
  trackingCase: AdminStudyTrackingCaseSummary;
};

export async function createAdminStudyTrackingCase(
  payload: AdminStudyTrackingCreatePayload,
  options?: RequestInit,
): Promise<AdminStudyTrackingCreateResponse> {
  return apiFetch<AdminStudyTrackingCreateResponse>(
    "/api/admin/study-tracking",
    {
      ...options,
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export type AdminStudyTrackingSnapshot = {
  success: true;
  count: number;
  trackingCases: AdminStudyTrackingCaseSummary[];
  pagination: {
    limit: number;
    offset: number;
  };
};

export type AdminStudyTrackingUpdatePayload = {
  reportId?: number | null;
  particularTokenId?: number | null;
  labReceivedAt?: string;
  receptionAt?: string;
  estimatedDeliveryAt?: string | null;
  currentStage?: AdminStudyTrackingStage;
  specialStainRequired?: boolean;
  paymentUrl?: string | null;
  adminContactEmail?: string | null;
  adminContactPhone?: string | null;
  notes?: string | null;
};

export type AdminStudyTrackingUpdateResponse = {
  success: true;
  message: string;
  trackingCase: AdminStudyTrackingCaseSummary;
};

export async function getAdminStudyTrackingCases(
  params: {
    clinicId?: number;
    reportId?: number;
    particularTokenId?: number;
    limit?: number;
    offset?: number;
  } = {},
  options?: RequestInit,
): Promise<AdminStudyTrackingSnapshot> {
  const query = new URLSearchParams();

  if (typeof params.clinicId === "number") {
    query.set("clinicId", String(params.clinicId));
  }

  if (typeof params.reportId === "number") {
    query.set("reportId", String(params.reportId));
  }

  if (typeof params.particularTokenId === "number") {
    query.set("particularTokenId", String(params.particularTokenId));
  }

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  const qs = query.toString();

  return apiFetch<AdminStudyTrackingSnapshot>(
    `/api/admin/study-tracking${qs ? `?${qs}` : ""}`,
    options,
  );
}

export async function updateAdminStudyTrackingCase(
  trackingCaseId: number,
  payload: AdminStudyTrackingUpdatePayload,
  options?: RequestInit,
): Promise<AdminStudyTrackingUpdateResponse> {
  return apiFetch<AdminStudyTrackingUpdateResponse>(
    `/api/admin/study-tracking/${trackingCaseId}`,
    {
      ...options,
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export type AdminStudyTrackingNotificationSummary = {
  id: number;
  studyTrackingCaseId: number;
  clinicId: number;
  reportId: number | null;
  particularTokenId: number | null;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
};

export type AdminStudyTrackingNotificationsSnapshot = {
  success: true;
  count: number;
  notifications: AdminStudyTrackingNotificationSummary[];
  pagination: {
    limit: number;
    offset: number;
  };
};

export type AdminStudyTrackingNotificationReadResponse = {
  success: true;
  notification: AdminStudyTrackingNotificationSummary;
};

export type AdminStudyTrackingNotificationsReadAllResponse = {
  success: true;
  updatedCount: number;
};

export type DashboardNotificationSurface =
  | "admin"
  | "clinic"
  | "particular";

type DashboardNotificationsQuery = {
  unreadOnly?: boolean;
  limit?: number;
  offset?: number;
};

function buildDashboardNotificationsPath(surface: DashboardNotificationSurface) {
  switch (surface) {
    case "admin":
      return "/api/admin/study-tracking/notifications";
    case "clinic":
      return "/api/study-tracking/notifications";
    case "particular":
      return "/api/particular/study-tracking/notifications";
    default:
      return "/api/admin/study-tracking/notifications";
  }
}

function buildDashboardNotificationsQuery(
  params: DashboardNotificationsQuery = {},
) {
  const query = new URLSearchParams();

  if (typeof params.unreadOnly === "boolean") {
    query.set("unreadOnly", String(params.unreadOnly));
  }

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  return query.toString();
}

export async function getDashboardNotifications(
  surface: DashboardNotificationSurface,
  params: {
    unreadOnly?: boolean;
    limit?: number;
    offset?: number;
  } = {},
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationsSnapshot> {
  const qs = buildDashboardNotificationsQuery(params);
  const basePath = buildDashboardNotificationsPath(surface);

  return apiFetch<AdminStudyTrackingNotificationsSnapshot>(
    `${basePath}${qs ? `?${qs}` : ""}`,
    options,
  );
}

export async function markDashboardNotificationRead(
  surface: DashboardNotificationSurface,
  notificationId: number,
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationReadResponse> {
  const basePath = buildDashboardNotificationsPath(surface);

  return apiFetch<AdminStudyTrackingNotificationReadResponse>(
    `${basePath}/${notificationId}/read`,
    {
      ...options,
      method: "PATCH",
    },
  );
}

export async function markAllDashboardNotificationsRead(
  surface: DashboardNotificationSurface,
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationsReadAllResponse> {
  const basePath = buildDashboardNotificationsPath(surface);

  return apiFetch<AdminStudyTrackingNotificationsReadAllResponse>(
    `${basePath}/read-all`,
    {
      ...options,
      method: "PATCH",
    },
  );
}

export async function getAdminStudyTrackingNotifications(
  params: DashboardNotificationsQuery = {},
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationsSnapshot> {
  return getDashboardNotifications("admin", params, options);
}

export async function markAdminStudyTrackingNotificationRead(
  notificationId: number,
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationReadResponse> {
  return markDashboardNotificationRead("admin", notificationId, options);
}

export async function markAllAdminStudyTrackingNotificationsRead(
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationsReadAllResponse> {
  return markAllDashboardNotificationsRead("admin", options);
}

export async function getClinicStudyTrackingNotifications(
  params: DashboardNotificationsQuery = {},
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationsSnapshot> {
  return getDashboardNotifications("clinic", params, options);
}

export async function markClinicStudyTrackingNotificationRead(
  notificationId: number,
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationReadResponse> {
  return markDashboardNotificationRead("clinic", notificationId, options);
}

export async function markAllClinicStudyTrackingNotificationsRead(
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationsReadAllResponse> {
  return markAllDashboardNotificationsRead("clinic", options);
}

export async function getParticularStudyTrackingNotifications(
  params: DashboardNotificationsQuery = {},
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationsSnapshot> {
  return getDashboardNotifications("particular", params, options);
}

export async function markParticularStudyTrackingNotificationRead(
  notificationId: number,
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationReadResponse> {
  return markDashboardNotificationRead("particular", notificationId, options);
}

export async function markAllParticularStudyTrackingNotificationsRead(
  options?: RequestInit,
): Promise<AdminStudyTrackingNotificationsReadAllResponse> {
  return markAllDashboardNotificationsRead("particular", options);
}

export type ClinicStudyTrackingCaseSummary = AdminStudyTrackingCaseSummary;

export type ClinicStudyTrackingSnapshot = {
  success: true;
  count: number;
  trackingCases: ClinicStudyTrackingCaseSummary[];
  pagination: {
    limit: number;
    offset: number;
  };
};

export async function getClinicStudyTrackingCases(
  params: {
    reportId?: number;
    particularTokenId?: number;
    limit?: number;
    offset?: number;
  } = {},
  options?: RequestInit,
): Promise<ClinicStudyTrackingSnapshot> {
  const query = new URLSearchParams();

  if (typeof params.reportId === "number") {
    query.set("reportId", String(params.reportId));
  }

  if (typeof params.particularTokenId === "number") {
    query.set("particularTokenId", String(params.particularTokenId));
  }

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  const qs = query.toString();

  return apiFetch<ClinicStudyTrackingSnapshot>(
    `/api/study-tracking${qs ? `?${qs}` : ""}`,
    options,
  );
}

export type ContactMessagePayload = {
  name: string;
  email: string;
  clinicName?: string | null;
  message: string;
};

export type ContactMessageResponse = {
  success: true;
  sent: boolean;
  reason?: "smtp_disabled";
  message: string;
};

export async function submitContactMessage(
  payload: ContactMessagePayload,
  options?: RequestInit,
): Promise<ContactMessageResponse> {
  return apiFetch<ContactMessageResponse>("/api/contact", {
    ...options,
    method: "POST",
    body: JSON.stringify(payload),
  });
}

type LogisticsReadOptions = {
  throwOnError?: boolean;
};

type LogisticsFieldVisitsParams = {
  limit?: number;
  offset?: number;
};

export async function getLogisticsFieldVisits(
  options?: RequestInit,
  readOptions: LogisticsReadOptions = {},
  params?: LogisticsFieldVisitsParams,
): Promise<FieldVisit[]> {
  try {
    const path = "/api/logistics/field-visits";
    const query = new URLSearchParams();

    if (params?.limit !== undefined) {
      query.set("limit", String(params.limit));
    }
    if (params?.offset !== undefined) {
      query.set("offset", String(params.offset));
    }

    const qs = query.toString();
    const res = await apiFetch<{ fieldVisits: FieldVisit[] }>(
      qs ? `${path}?${qs}` : path,
      options,
    );
    return res.fieldVisits ?? [];
  } catch (error) {
    warnApiFallback("getLogisticsFieldVisits", error);
    if (readOptions.throwOnError) {
      throw error;
    }

    return [];
  }
}

type LogisticsRoutePlansParams = {
  limit?: number;
  offset?: number;
};

export async function getRoutePlans(
  options?: RequestInit,
  readOptions: LogisticsReadOptions = {},
  params?: LogisticsRoutePlansParams,
): Promise<RoutePlan[]> {
  try {
    const path = "/api/logistics/route-plans";
    const query = new URLSearchParams();

    if (params?.limit !== undefined) {
      query.set("limit", String(params.limit));
    }
    if (params?.offset !== undefined) {
      query.set("offset", String(params.offset));
    }

    const qs = query.toString();
    const res = await apiFetch<{ routePlans: RoutePlan[] }>(
      qs ? `${path}?${qs}` : path,
      options,
    );
    return res.routePlans ?? [];
  } catch (error) {
    warnApiFallback("getRoutePlans", error);
    if (readOptions.throwOnError) {
      throw error;
    }

    return [];
  }
}

export async function getRoutePlanMetrics(
  planId?: number,
  options?: RequestInit,
  readOptions: LogisticsReadOptions = {},
): Promise<RouteMetrics[]> {
  if (planId !== undefined) {
    try {
      const res = await apiFetch<{ metrics: RouteMetrics }>(
        `/api/logistics/route-plans/${planId}/metrics`,
        options,
      );
      return res.metrics ? [res.metrics] : [];
    } catch (error) {
      warnApiFallback("getRoutePlanMetrics", error);
      if (readOptions.throwOnError) {
        throw error;
      }

      return [];
    }
  }

  console.warn("[API] getRoutePlanMetrics: requiere planId para usar endpoint real");
  return [];
}

type AdminReadOptions = {
  throwOnError?: boolean;
};

export type AdminAuditQuery = {
  event?: string;
  actorType?: string;
  clinicId?: number;
  reportId?: number;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
};

export type AdminAuditEntry = {
  id: number;
  event: string;
  action: string | null;
  entity: string | null;
  entityId: number | null;
  actorType: string | null;
  actorAdminUserId: number | null;
  actorClinicUserId: number | null;
  actorReportAccessTokenId: number | null;
  clinicId: number | null;
  reportId: number | null;
  targetAdminUserId: number | null;
  targetClinicUserId: number | null;
  targetReportAccessTokenId: number | null;
  requestId: string | null;
  requestMethod: string | null;
  requestPath: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string | null;
};

export type AdminAuditSnapshot = {
  success: true;
  count: number;
  items: AdminAuditEntry[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
  };
  filters: Record<string, unknown>;
};

function buildAdminAuditQueryString(params: AdminAuditQuery = {}) {
  const query = new URLSearchParams();

  for (const key of ["event", "actorType", "from", "to"] as const) {
    const value = params[key];
    if (value) query.set(key, value);
  }

  for (const key of ["clinicId", "reportId", "limit", "offset"] as const) {
    const value = params[key];
    if (typeof value === "number") query.set(key, String(value));
  }

  return query.toString();
}

export async function getAuditEntries(
  params: AdminAuditQuery = {},
  options?: RequestInit,
  readOptions: AdminReadOptions = {},
): Promise<AdminAuditSnapshot> {
  const query = buildAdminAuditQueryString(params);

  try {
    return await apiFetch<AdminAuditSnapshot>(
      `/api/admin/audit-log${query ? `?${query}` : ""}`,
      options,
    );
  } catch (error) {
    warnApiFallback("getAuditEntries", error);
    if (readOptions.throwOnError) {
      throw error;
    }

    return {
      success: true,
      count: 0,
      items: [],
      pagination: {
        limit: params.limit ?? 50,
        offset: params.offset ?? 0,
        total: 0,
      },
      filters: {},
    };
  }
}

export type AdminPricingCategoryItem = {
  id: number;
  studyName: string;
  priceLabel: string | null;
  displayOrder: number;
  isActive: boolean;
  updatedAt: string;
};

export type AdminPricingCategory = {
  category: string;
  items: AdminPricingCategoryItem[];
};

export type AdminPricingSnapshot = {
  success: true;
  categories: AdminPricingCategory[];
};

export type AdminPricingItem = {
  id: number;
  category: string;
  studyName: string;
  priceLabel: string | null;
  displayOrder: number;
  isActive: boolean;
  updatedAt: string;
};

export type AdminPricingUpdatePayload = {
  priceLabel?: string | null;
  isActive?: boolean;
  displayOrder?: number;
};

export type AdminPricingUpdateResponse = {
  success: true;
  pricingItem: AdminPricingItem;
};

function normalizeAdminPricingPriceLabel(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function buildAdminPricingUpdatePayload(
  payload: AdminPricingUpdatePayload,
): AdminPricingUpdatePayload {
  const normalizedPayload: AdminPricingUpdatePayload = {};

  if (Object.prototype.hasOwnProperty.call(payload, "priceLabel")) {
    normalizedPayload.priceLabel = normalizeAdminPricingPriceLabel(
      payload.priceLabel,
    );
  }

  if (Object.prototype.hasOwnProperty.call(payload, "isActive")) {
    normalizedPayload.isActive = payload.isActive;
  }

  if (Object.prototype.hasOwnProperty.call(payload, "displayOrder")) {
    normalizedPayload.displayOrder = payload.displayOrder;
  }

  return normalizedPayload;
}

export async function getAdminPricing(
  options?: RequestInit,
): Promise<AdminPricingSnapshot> {
  return apiFetch<AdminPricingSnapshot>("/api/admin/pricing", options);
}

export async function updateAdminPricingItem(
  id: number,
  payload: AdminPricingUpdatePayload,
  options?: RequestInit,
): Promise<AdminPricingUpdateResponse> {
  const normalizedPayload = buildAdminPricingUpdatePayload(payload);

  return apiFetch<AdminPricingUpdateResponse>(`/api/admin/pricing/${id}`, {
    ...options,
    method: "PATCH",
    body: JSON.stringify(normalizedPayload),
  });
}

export type AdminReportWorkflowStage =
  | "sample_received"
  | "processing"
  | "evaluation"
  | "report_development"
  | "delivered";

export type AdminReportWorkflowItem = {
  id: number;
  clinicId: number;
  clinicName: string | null;
  patientName: string | null;
  fileName: string | null;
  studyType: string | null;
  uploadDate: string | null;
  createdAt: string;
  workflowStage: AdminReportWorkflowStage;
  specialStainRequested: boolean;
  specialStainAt: string | null;
  workflowUpdatedAt: string | null;
};

export type AdminReportWorkflowSnapshot = {
  success: true;
  reports: AdminReportWorkflowItem[];
  pagination: {
    limit: number;
    offset: number;
    hasMore: boolean;
  };
};

export type AdminReportWorkflowUpdateResponse = {
  success: true;
  report: AdminReportWorkflowItem;
};

export async function getAdminReportWorkflow(
  params: { limit?: number; offset?: number } = {},
  options?: RequestInit,
): Promise<AdminReportWorkflowSnapshot> {
  const query = new URLSearchParams();

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  const qs = query.toString();

  return apiFetch<AdminReportWorkflowSnapshot>(
    `/api/admin/report-workflow${qs ? `?${qs}` : ""}`,
    options,
  );
}

export async function updateAdminReportWorkflowStage(
  reportId: number,
  stage: AdminReportWorkflowStage,
  options?: RequestInit,
): Promise<AdminReportWorkflowUpdateResponse> {
  return apiFetch<AdminReportWorkflowUpdateResponse>(
    `/api/admin/report-workflow/${reportId}/stage`,
    {
      ...options,
      method: "PATCH",
      body: JSON.stringify({ stage }),
    },
  );
}

export async function updateAdminReportSpecialStain(
  reportId: number,
  requested: boolean,
  options?: RequestInit,
): Promise<AdminReportWorkflowUpdateResponse> {
  return apiFetch<AdminReportWorkflowUpdateResponse>(
    `/api/admin/report-workflow/${reportId}/special-stain`,
    {
      ...options,
      method: "PATCH",
      body: JSON.stringify({ requested }),
    },
  );
}


export async function getAdminSystemHealth(
  options?: RequestInit,
): Promise<SystemHealth | null> {
  try {
    return await apiFetch<SystemHealth>(
      "/api/admin/system/health",
      options,
    );
  } catch (error) {
    if (getAdminAccessErrorStatus(error)) {
      throw error;
    }

    warnApiFallback("getAdminSystemHealth", error);
    return null;
  }
}

function readBackendMessageFromBody(body: unknown): string | null {
  if (!body || typeof body !== "object") {
    return null;
  }

  const bodyRecord = body as Record<string, unknown>;
  const errorValue = bodyRecord.error;
  const messageValue = bodyRecord.message;

  if (typeof errorValue === "string" && errorValue.trim()) {
    return errorValue;
  }

  if (typeof messageValue === "string" && messageValue.trim()) {
    return messageValue;
  }

  return null;
}

export async function getAdminSchemaHealth(
  options?: RequestInit,
): Promise<AdminSchemaHealthSnapshot> {
  const apiBaseUrl = resolveApiBaseUrlForRuntime();
  const headers = new Headers(options?.headers);

  let res: Response;

  try {
    res = await fetch(`${apiBaseUrl}/api/admin/system/schema-health`, {
      ...options,
      credentials: options?.credentials ?? "include",
      headers,
    });
  } catch (error) {
    if (process.env.NODE_ENV === "development") {
      const errorDetail =
        error instanceof Error ? error.message : String(error);
      console.warn(`[API] /api/admin/system/schema-health: ${errorDetail}`);
    }

    if (error instanceof TypeError) {
      throw new Error(BACKEND_CONNECTION_ERROR_MESSAGE);
    }

    throw error;
  }

  if (isAdminAccessErrorStatus(res.status)) {
    publishAdminAccessErrorStatus(res.status);
    const accessState = getAdminAccessErrorState(res.status);

    if (accessState) {
      throw new ApiResponseError(res.status, accessState.message);
    }
  }

  const body = (await res.json().catch(() => null)) as unknown;
  const backendMessage = readBackendMessageFromBody(body);

  const parsedSnapshot =
    body && typeof body === "object"
      ? (body as Partial<AdminSchemaHealthSnapshot>)
      : null;
  const parsedStatus = parsedSnapshot?.status;
  const hasValidSchemaHealthStatus =
    parsedStatus === "ok" || parsedStatus === "degraded";

  if (
    (res.status === 200 || res.status === 503) &&
    hasValidSchemaHealthStatus
  ) {
    return parsedSnapshot as AdminSchemaHealthSnapshot;
  }

  if (backendMessage) {
    throw new Error(backendMessage);
  }

  if (res.status >= 500) {
    throw new Error(BACKEND_OPERATION_ERROR_MESSAGE);
  }

  throw new Error(`HTTP ${res.status}`);
}

export async function getAdminUsersRoles(
  params: AdminUsersRolesQuery = {},
  options?: RequestInit,
): Promise<AdminUsersRolesSnapshot> {
  const query = new URLSearchParams();

  if (params.userType) {
    query.set("userType", params.userType);
  }

  if (params.role) {
    query.set("role", params.role);
  }

  if (params.search && params.search.trim()) {
    query.set("search", params.search.trim());
  }

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  const qs = query.toString();

  return apiFetch<AdminUsersRolesSnapshot>(
    `/api/admin/users-roles${qs ? `?${qs}` : ""}`,
    options,
  );
}

export async function changeAdminClinicUserRole(
  clinicUserId: number,
  role: ClinicUserRole,
  options?: RequestInit,
): Promise<AdminClinicUserRoleChangeResponse> {
  return apiFetch<AdminClinicUserRoleChangeResponse>(
    `/api/admin/users-roles/clinic/${clinicUserId}/role`,
    {
      ...options,
      method: "PATCH",
      body: JSON.stringify({ role }),
    },
  );
}

// Rutas literales: una por entidad y acción (el contrato E2E ancla los paths).
function accountDisableBasePath(kind: AccountDisableKind, id: number) {
  const target = encodeURIComponent(String(id));

  return kind === "admin_user"
    ? `/api/admin/users-roles/admin/${target}`
    : kind === "clinic_user"
      ? `/api/admin/users-roles/clinic/${target}`
      : `/api/admin/clinics/${target}`;
}

export async function disableAdminAccount(
  kind: AccountDisableKind,
  id: number,
  reasonCode: AccountDisableReasonCode,
  options?: RequestInit,
): Promise<AccountDisableResponse> {
  return apiFetch<AccountDisableResponse>(
    `${accountDisableBasePath(kind, id)}/disable`,
    { ...options, method: "POST", body: JSON.stringify({ reasonCode }) },
  );
}

export async function enableAdminAccount(
  kind: AccountDisableKind,
  id: number,
  options?: RequestInit,
): Promise<AccountDisableResponse> {
  return apiFetch<AccountDisableResponse>(
    `${accountDisableBasePath(kind, id)}/enable`,
    { ...options, method: "POST", body: JSON.stringify({}) },
  );
}

export type AdminClinicsSortKey = "name" | "createdAt";
export type AdminClinicsSortDirection = "asc" | "desc";

// C04: the server sorts globally before LIMIT/OFFSET; sort and direction
// travel together or not at all.
export type AdminClinicsSortParams =
  | { sort?: undefined; direction?: undefined }
  | { sort: AdminClinicsSortKey; direction: AdminClinicsSortDirection };

export async function getAdminClinics(
  params: {
    limit?: number;
    offset?: number;
    search?: string;
  } & AdminClinicsSortParams = {},
  options?: RequestInit,
): Promise<AdminClinicsSnapshot> {
  const query = new URLSearchParams();

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  if (params.search && params.search.trim()) {
    query.set("search", params.search.trim());
  }

  if (params.sort !== undefined) {
    query.set("sort", params.sort);
    query.set("direction", params.direction);
  }

  const qs = query.toString();

  return apiFetch<AdminClinicsSnapshot>(
    `/api/admin/clinics${qs ? `?${qs}` : ""}`,
    options,
  );
}

export async function createAdminClinicWithUser(
  payload: AdminClinicCreatePayload,
  options?: RequestInit,
): Promise<AdminClinicCreateResponse> {
  return apiFetch<AdminClinicCreateResponse>("/api/admin/clinics", {
    ...options,
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAdminClinic(
  clinicId: number,
  payload: AdminClinicUpdatePayload,
  options?: RequestInit,
): Promise<AdminClinicUpdateResponse> {
  return apiFetch<AdminClinicUpdateResponse>(
    `/api/admin/clinics/${clinicId}`,
    {
      ...options,
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export type AdminClinicDeletePayload = {
  confirmClinicName: string;
};

export type AdminClinicDeleteResponse = {
  success: true;
  message: string;
  clinic: {
    clinicId: number;
    clinicName: string;
    contactEmail: string | null;
    contactPhone: string | null;
    createdAt: string;
    updatedAt: string;
  };
  deletedBy: {
    adminUserId: number;
    username: string;
  };
};

export async function deleteAdminClinic(
  clinicId: number,
  payload: AdminClinicDeletePayload,
  options?: RequestInit,
): Promise<AdminClinicDeleteResponse> {
  return apiFetch<AdminClinicDeleteResponse>(
    `/api/admin/clinics/${clinicId}`,
    {
      ...options,
      method: "DELETE",
      body: JSON.stringify(payload),
    },
  );
}

export async function updateAdminClinicUserCredentials(
  clinicUserId: number,
  payload: AdminClinicUserCredentialsUpdatePayload,
  options?: RequestInit,
): Promise<AdminClinicUserCredentialsUpdateResponse> {
  return apiFetch<AdminClinicUserCredentialsUpdateResponse>(
    `/api/admin/users-roles/clinic/${clinicUserId}/credentials`,
    {
      ...options,
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}
export async function getAdminSessions(
  params: AdminSessionsQuery = {},
  options?: RequestInit,
): Promise<AdminSessionsSnapshot> {
  const query = new URLSearchParams();

  if (params.sessionType) {
    query.set("sessionType", params.sessionType);
  }

  if (params.status) {
    query.set("status", params.status);
  }

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  const qs = query.toString();

  return apiFetch<AdminSessionsSnapshot>(
    `/api/admin/sessions${qs ? `?${qs}` : ""}`,
    options,
  );
}

export async function revokeAdminSession(
  sessionType: AdminSessionType,
  sessionId: number,
  options?: RequestInit,
): Promise<AdminSessionRevocationResponse> {
  return apiFetch<AdminSessionRevocationResponse>(
    `/api/admin/sessions/${sessionType}/${sessionId}/revoke`,
    {
      ...options,
      method: "POST",
    },
  );
}

export async function getAdminMaintenancePurgeDryRun(
  options?: RequestInit,
): Promise<MaintenancePurgeDryRunSnapshot> {
  return apiFetch<MaintenancePurgeDryRunSnapshot>(
    "/api/admin/system/maintenance/purge-dry-run",
    {
      ...options,
      method: "POST",
    },
  );
}

function buildAdminFailedLoginAlertsQueryString(
  params: AdminFailedLoginAlertsQuery = {},
) {
  const query = new URLSearchParams();

  if (params.surface) {
    query.set("surface", params.surface);
  }

  if (params.reason) {
    query.set("reason", params.reason);
  }

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  return query.toString();
}

export async function getAdminFailedLoginAlerts(
  params: AdminFailedLoginAlertsQuery = {},
  options?: RequestInit,
): Promise<AdminFailedLoginAlertsSnapshot> {
  const qs = buildAdminFailedLoginAlertsQueryString(params);

  return apiFetch<AdminFailedLoginAlertsSnapshot>(
    `/api/admin/failed-login-alerts${qs ? `?${qs}` : ""}`,
    options,
  );
}

export function buildAdminFailedLoginAlertsCsvUrl(
  params: AdminFailedLoginAlertsQuery = {},
) {
  const apiBaseUrl = resolveApiBaseUrlForRuntime();
  const qs = buildAdminFailedLoginAlertsQueryString(params);

  return `${apiBaseUrl}/api/admin/failed-login-alerts/export.csv${qs ? `?${qs}` : ""}`;
}


export type ClinicPublicProfilePublication = {
  hasRequiredPublicFields: boolean;
  hasQualitySupplement: boolean;
  qualityScore: number;
  minimumQualityScore: number;
  isSearchEligible: boolean;
  missingRequiredFields: string[];
  missingRecommendedFields: string[];
  publicationErrors: string[];
};

export type ClinicPublicProfile = {
  clinicId: number;
  clinicName: string;
  displayName: string;
  avatarUrl: string | null;
  avatarStoragePath: string | null;
  aboutText: string | null;
  specialtyText: string | null;
  servicesText: string | null;
  email: string | null;
  phone: string | null;
  publicAddress: string | null;
  mapLink: string | null;
  locality: string | null;
  country: string | null;
  isPublic: boolean;
  attention?: ClinicAttention;
  createdAt: string | null;
  updatedAt: string | null;
  publication: ClinicPublicProfilePublication;
};

export type ClinicPublicProfileSearchSnapshot = {
  clinicId?: number;
  isPublic?: boolean;
  hasRequiredPublicFields?: boolean;
  isSearchEligible?: boolean;
  profileQualityScore?: number;
  updatedAt?: string;
  searchText?: string;
};

export type ClinicPublicProfileSnapshot = {
  success: true;
  profile: ClinicPublicProfile;
  search: ClinicPublicProfileSearchSnapshot | null;
};

export type ClinicPublicProfileUpdatePayload = {
  displayName?: string | null;
  aboutText?: string | null;
  specialtyText?: string | null;
  servicesText?: string | null;
  email?: string | null;
  phone?: string | null;
  publicAddress?: string | null;
  mapLink?: string | null;
  locality?: string | null;
  country?: string | null;
  isPublic?: boolean;
  attention?: Partial<ClinicAttention>;
};

export type ClinicPublicProfileUpdateResponse = {
  success: true;
  message: string;
  profile: ClinicPublicProfile;
  search: ClinicPublicProfileSearchSnapshot | null;
};

export async function getClinicPublicProfile(
  options?: RequestInit,
): Promise<ClinicPublicProfileSnapshot> {
  return apiFetch<ClinicPublicProfileSnapshot>(
    "/api/clinic/profile",
    options,
  );
}

/** Visits and contacts of the clinic's public page in the last `days` days. */
export type ClinicGuideMetrics = {
  days: number;
  profile_view: number;
  contact_whatsapp: number;
  contact_phone: number;
  contact_email: number;
  contact_map: number;
};

export async function getClinicGuideMetrics(options?: RequestInit): Promise<ClinicGuideMetrics> {
  const { metrics } = await apiFetch<{ success: true; metrics: ClinicGuideMetrics }>(
    "/api/clinic/profile/metrics",
    options,
  );

  return metrics;
}

export type GuideMetricsSummary = {
  days: number;
  events: Array<{
    event: GuideEvent["event"];
    total: number;
    subjects: Array<{ subject: string; clinicName: string | null; total: number }>;
  }>;
};

export async function getAdminGuideMetrics(options?: RequestInit): Promise<GuideMetricsSummary> {
  const { metrics } = await apiFetch<{ success: true; metrics: GuideMetricsSummary }>(
    "/api/admin/clinics/guide-metrics",
    options,
  );

  return metrics;
}

export async function updateClinicPublicProfile(
  payload: ClinicPublicProfileUpdatePayload,
  options?: RequestInit,
): Promise<ClinicPublicProfileUpdateResponse> {
  return apiFetch<ClinicPublicProfileUpdateResponse>(
    "/api/clinic/profile",
    {
      ...options,
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function uploadClinicPublicProfileAvatar(
  file: File,
  options?: RequestInit,
): Promise<ClinicPublicProfileUpdateResponse> {
  const formData = new FormData();
  formData.append("avatar", file);

  return apiFetch<ClinicPublicProfileUpdateResponse>(
    "/api/clinic/profile/avatar",
    {
      ...options,
      method: "POST",
      body: formData,
    },
  );
}

export async function deleteClinicPublicProfileAvatar(
  options?: RequestInit,
): Promise<ClinicPublicProfileUpdateResponse> {
  return apiFetch<ClinicPublicProfileUpdateResponse>(
    "/api/clinic/profile/avatar",
    {
      ...options,
      method: "DELETE",
    },
  );
}

export async function getDashboardStats(
  options?: RequestInit,
): Promise<DashboardStats> {
  const [reports, visits, routePlans] = await Promise.all([
    getReports(options, undefined, { throwOnError: true }),
    getLogisticsFieldVisits(options, { throwOnError: true }),
    getRoutePlans(options, { throwOnError: true }),
  ]);

  return {
    totalReports: reports.length,
    pendingReports: reports.filter((report) => report.status !== "delivered")
      .length,
    activeVisits: visits.filter(
      (visit) => visit.status === "scheduled" || visit.status === "in_progress",
    ).length,
    activePlans: routePlans.filter(
      (plan) => plan.status === "released" || plan.status === "in_progress",
    ).length,
  };
}

export type PublicPricingItem = {
  id: number;
  studyName: string;
  priceLabel: string | null;
  displayOrder: number;
};

export type PublicPricingCategory = {
  category: string;
  items: PublicPricingItem[];
};

export type PublicPricingSnapshot = {
  success: true;
  categories: PublicPricingCategory[];
};

type PublicPricingReadOptions = {
  throwOnError?: boolean;
};

export async function getPublicPricing(
  options?: RequestInit,
  readOptions: PublicPricingReadOptions = {},
): Promise<PublicPricingSnapshot> {
  try {
    return await apiFetch<PublicPricingSnapshot>(
      "/api/public/pricing",
      options,
    );
  } catch (error) {
    if (readOptions.throwOnError ?? true) {
      throw error;
    }

    return {
      success: true,
      categories: [],
    };
  }
}

export type PublicProfessional = {
  clinicId: number;
  displayName: string;
  avatarUrl: string | null;
  specialtyText: string | null;
  servicesText: string | null;
  email: string | null;
  phone: string | null;
  publicAddress?: string | null;
  mapLink?: string | null;
  /** Only in a nearby search. */
  mapPoint?: { lat: number; lng: number };
  locality: string | null;
  country: string | null;
  aboutText: string | null;
  /** Missing until the clinic loads its hours, province or team. */
  attention?: ClinicAttention;
  updatedAt: string;
  relevance: {
    rank: number;
    similarity: number;
    score: number;
  };
  profileQualityScore: number | null;
};

export type PublicProfessionalsSearchSnapshot = {
  success: true;
  count: number;
  total: number;
  professionals: PublicProfessional[];
  filters: {
    query: string | null;
    locality: string | null;
    country: string | null;
  };
  pagination: {
    limit: number;
    offset: number;
  };
};

export type PublicProfessionalDetailSnapshot = {
  success: true;
  professional: PublicProfessional;
};

export async function searchPublicProfessionals(
  params: {
    query?: string;
    near?: { lat: number; lng: number } | null;
    /** City page, as `slug` in the public directory. */
    city?: string;
    openNow?: boolean;
    emergencies?: boolean;
    limit?: number;
    offset?: number;
  },
  options?: RequestInit,
): Promise<PublicProfessionalsSearchSnapshot> {
  const query = new URLSearchParams();

  if (params.near) {
    // About 1 km: the exact position never leaves the device.
    query.set("lat", params.near.lat.toFixed(2));
    query.set("lng", params.near.lng.toFixed(2));
  }

  if (params.query?.trim()) {
    query.set("q", params.query.trim());
  }

  if (params.city) query.set("city", params.city);
  if (params.openNow) query.set("open", "1");
  if (params.emergencies) query.set("emergencies", "1");

  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }

  const qs = query.toString();

  return apiFetch<PublicProfessionalsSearchSnapshot>(
    `/api/public/professionals/search${qs ? `?${qs}` : ""}`,
    options,
  );
}

export type PublicDirectoryCity = {
  slug: string;
  name: string;
  province: string | null;
  count: number;
};

export type PublicDirectorySnapshot = {
  success: true;
  cities: PublicDirectoryCity[];
  clinics: Array<{ clinicId: number; citySlug: string; updatedAt: string }>;
};

/** Every city with clinics and every published clinic, for city pages and the sitemap. */
export async function getPublicDirectory(
  options?: RequestInit,
): Promise<PublicDirectorySnapshot> {
  return apiFetch<PublicDirectorySnapshot>("/api/public/guide/directory", options);
}

export type GuideEvent =
  | { event: "search" | "nearby" | "nearby_empty" }
  | { event: "search_empty"; query: string }
  | { event: "city_view"; city: string }
  | {
      event: "profile_view" | "contact_whatsapp" | "contact_phone" | "contact_email" | "contact_map";
      clinicId: number;
    };

/**
 * Adds one to a daily counter: no cookie, no identifier. A count that fails must
 * not bother the visitor, and one made by a crawler says nothing.
 */
export function countGuideEvent(event: GuideEvent) {
  if (/bot|crawl|spider/i.test(navigator.userAgent)) return;

  apiFetch<void>("/api/public/guide/events", {
    method: "POST",
    keepalive: true,
    credentials: "omit",
    body: JSON.stringify(event),
  }).catch(() => undefined);
}

export async function getPublicProfessional(
  clinicId: number,
  options?: RequestInit,
): Promise<PublicProfessionalDetailSnapshot> {
  return apiFetch<PublicProfessionalDetailSnapshot>(
    `/api/public/professionals/${clinicId}`,
    options,
  );
}

export type SealedReportSummary = {
  clinicName: string;
  studyType: string | null;
  issuedAt: string;
  /** SHA-256 of the file as the laboratory delivered it. */
  sha256: string;
};

/** Confirms a report by the code printed next to its QR. `null` when no report has that code. */
export async function getSealedReport(
  code: string,
  options?: RequestInit,
): Promise<SealedReportSummary | null> {
  try {
    const { report } = await apiFetch<{ success: true; report: SealedReportSummary }>(
      `/api/public/report-seals/${encodeURIComponent(code)}`,
      { ...options, credentials: "omit" },
    );
    return report;
  } catch (error) {
    if (error instanceof ApiResponseError && error.status === 404) return null;
    throw error;
  }
}

function getPushPath(surface: "clinic" | "particular") {
  return surface === "clinic" ? "/api/clinic/push" : "/api/particular/push";
}

/** `null` when the portal does not offer notices to the installed app. */
export async function getPushPublicKey(
  surface: "clinic" | "particular",
  options?: RequestInit,
): Promise<string | null> {
  return (
    await apiFetch<{ success: true; publicKey: string | null }>(getPushPath(surface), options)
  ).publicKey;
}

/** Whether this browser gets the notices of the account that is signed in. */
export async function isPushSubscriptionActive(
  surface: "clinic" | "particular",
  endpoint: string,
): Promise<boolean> {
  return (
    await apiFetch<{ success: true; isOn: boolean }>(`${getPushPath(surface)}/status`, {
      method: "POST",
      body: JSON.stringify({ endpoint }),
    })
  ).isOn;
}

export async function savePushSubscription(
  surface: "clinic" | "particular",
  subscription: PushSubscriptionJSON,
): Promise<void> {
  await apiFetch(getPushPath(surface), { method: "POST", body: JSON.stringify(subscription) });
}

export async function deletePushSubscription(
  surface: "clinic" | "particular",
  endpoint: string,
): Promise<void> {
  await apiFetch(getPushPath(surface), { method: "DELETE", body: JSON.stringify({ endpoint }) });
}
