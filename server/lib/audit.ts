import type { Request } from "./http-types.ts";
import type { AuditActorType, AuditEvent } from "../../drizzle/schema.ts";
import { sanitizeUrlForLogs } from "../middlewares/request-logger.ts";

export const AUDIT_EVENTS = {
  ADMIN_LOGIN_SUCCEEDED: "auth.admin.login.succeeded",
  CLINIC_LOGIN_SUCCEEDED: "auth.clinic.login.succeeded",
  PARTICULAR_LOGIN_SUCCEEDED: "auth.particular.login.succeeded",
  ADMIN_LOGOUT: "auth.admin.logout",
  ADMIN_MFA_ENROLLED: "auth.admin.mfa.enrolled",
  ADMIN_MFA_VERIFIED: "auth.admin.mfa.verified",
  ADMIN_MFA_FAILED: "auth.admin.mfa.failed",
  ADMIN_MFA_REVOKED: "auth.admin.mfa.revoked",
  ADMIN_MFA_RECOVERY_USED: "auth.admin.mfa.recovery_used",
  ADMIN_MFA_RECOVERY_REGENERATED: "auth.admin.mfa.recovery_regenerated",
  ADMIN_MFA_BREAK_GLASS: "auth.admin.mfa.break_glass",
  CLINIC_LOGOUT: "auth.clinic.logout",
  PARTICULAR_LOGOUT: "auth.particular.logout",
  CLINIC_CREATED: "clinic.created",
  CLINIC_UPDATED: "clinic.updated",
  CLINIC_DELETED: "clinic.deleted",
  CLINIC_USER_CREATED: "clinic_user.created",
  CLINIC_USER_CREDENTIALS_UPDATED: "clinic_user.credentials.updated",
  CLINIC_USER_ROLE_CHANGED: "clinic_user.role.changed",
  ADMIN_USER_DISABLED: "admin_user.disabled",
  ADMIN_USER_ENABLED: "admin_user.enabled",
  CLINIC_USER_DISABLED: "clinic_user.disabled",
  CLINIC_USER_ENABLED: "clinic_user.enabled",
  CLINIC_DISABLED: "clinic.disabled",
  CLINIC_ENABLED: "clinic.enabled",
  ADMIN_PRICING_UPDATED: "admin.pricing.update",
  REPORT_STATUS_CHANGED: "report.status.changed",
  REPORT_UPLOADED: "report.uploaded",
  REPORT_WORKFLOW_STAGE_CHANGED: "report.workflow_stage.changed",
  REPORT_SPECIAL_STAIN_CHANGED: "report.special_stain.changed",
  STUDY_TRACKING_CASE_CREATED: "study_tracking.case.created",
  STUDY_TRACKING_CASE_UPDATED: "study_tracking.case.updated",
  STUDY_TRACKING_NOTIFICATION_CREATED: "study_tracking.notification.created",
  REPORT_ACCESS_TOKEN_CREATED: "report_access_token.created",
  REPORT_ACCESS_TOKEN_REVOKED: "report_access_token.revoked",
  PARTICULAR_TOKEN_CREATED: "particular_token.created",
  PARTICULAR_TOKEN_REPORT_CHANGED: "particular_token.report_changed",
  PARTICULAR_TOKEN_DELETED: "particular_token.deleted",
  REPORT_PUBLIC_ACCESSED: "report.public_accessed",
  REPORT_URL_ISSUED: "report.url_issued",
  REPORT_PARTICULAR_URL_ISSUED: "report.particular_url_issued",
  LOGISTICS_ROUTE_PLAN_LIFECYCLE_CHANGED:
    "logistics.route_plan.lifecycle_changed",
  LOGISTICS_ROUTE_EVENT_CREATED: "logistics.route_event.created",
} as const satisfies Record<string, AuditEvent>;

export type AuditActor = {
  type: AuditActorType;
  adminUserId?: number | null;
  clinicUserId?: number | null;
  reportAccessTokenId?: number | null;
};

export type AuditWriteInput = {
  event: AuditEvent;
  clinicId?: number | null;
  reportId?: number | null;
  targetAdminUserId?: number | null;
  targetClinicUserId?: number | null;
  targetReportAccessTokenId?: number | null;
  metadata?: Record<string, unknown>;
  actor?: AuditActor;
};

type RequestWithContext = Request & {
  requestId?: string;
  auth?: {
    id: number;
    clinicId: number;
    username: string;
    role?: string;
  };
  adminAuth?: {
    id: number;
    username: string;
  };
  particularAuth?: {
    tokenId: number;
    clinicId: number;
    reportId: number | null;
  };
};

function normalizeScalar(value: unknown): unknown {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map((entry) => normalizeScalar(entry));
  }

  if (typeof value === "object") {
    const result: Record<string, unknown> = {};

    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === "undefined") {
        continue;
      }

      result[key] = normalizeScalar(entry);
    }

    return result;
  }

  return String(value);
}

export function normalizeAuditMetadata(
  metadata?: Record<string, unknown>,
): Record<string, unknown> | null {
  if (!metadata) {
    return null;
  }

  const normalized = normalizeScalar(metadata);

  if (!normalized || Array.isArray(normalized) || typeof normalized !== "object") {
    return null;
  }

  return normalized as Record<string, unknown>;
}

export function resolveAuditActorFromRequest(
  req: Pick<RequestWithContext, "auth" | "adminAuth">,
  override?: AuditActor,
): AuditActor {
  if (override) {
    return {
      type: override.type,
      adminUserId: override.adminUserId ?? null,
      clinicUserId: override.clinicUserId ?? null,
      reportAccessTokenId: override.reportAccessTokenId ?? null,
    };
  }

  if (req.adminAuth?.id) {
    return {
      type: "admin_user",
      adminUserId: req.adminAuth.id,
      clinicUserId: null,
      reportAccessTokenId: null,
    };
  }

  if (req.auth?.id) {
    return {
      type: "clinic_user",
      adminUserId: null,
      clinicUserId: req.auth.id,
      reportAccessTokenId: null,
    };
  }

  return {
    type: "system",
    adminUserId: null,
    clinicUserId: null,
    reportAccessTokenId: null,
  };
}

export function buildPublicReportAccessTokenActor(
  reportAccessTokenId: number,
): AuditActor {
  return {
    type: "public_report_access_token",
    adminUserId: null,
    clinicUserId: null,
    reportAccessTokenId,
  };
}

export function buildParticularTokenActor(): AuditActor {
  return {
    type: "particular_token",
    adminUserId: null,
    clinicUserId: null,
    reportAccessTokenId: null,
  };
}

export function buildAuditLogInsert(
  req: Pick<
    RequestWithContext,
    "method" | "originalUrl" | "ip" | "headers" | "requestId" | "auth" | "adminAuth"
  >,
  input: AuditWriteInput,
) {
  const actor = resolveAuditActorFromRequest(req, input.actor);

  return {
    event: input.event,
    actorType: actor.type,
    actorAdminUserId: actor.adminUserId ?? null,
    actorClinicUserId: actor.clinicUserId ?? null,
    actorReportAccessTokenId: actor.reportAccessTokenId ?? null,
    clinicId: input.clinicId ?? req.auth?.clinicId ?? null,
    reportId: input.reportId ?? null,
    targetAdminUserId: input.targetAdminUserId ?? null,
    targetClinicUserId: input.targetClinicUserId ?? null,
    targetReportAccessTokenId: input.targetReportAccessTokenId ?? null,
    requestId: req.requestId ?? null,
    requestMethod: req.method ?? null,
    requestPath: req.originalUrl ? sanitizeUrlForLogs(req.originalUrl) : null,
    ipAddress: req.ip ?? null,
    userAgent:
      typeof req.headers?.["user-agent"] === "string"
        ? req.headers["user-agent"]
        : null,
    metadata: normalizeAuditMetadata(input.metadata),
  };
}

type AuditLogInsert = ReturnType<typeof buildAuditLogInsert>;

type WriteAuditLogDeps = {
  createAuditLog: (payload: AuditLogInsert) => Promise<unknown>;
  logInfo: (message: string, data?: unknown) => void;
  logError: (message: string, data?: unknown) => void;
  serializeError: (error: unknown) => unknown;
};

let defaultWriteAuditLogDepsPromise: Promise<WriteAuditLogDeps> | undefined;

async function loadWriteAuditLogDeps(): Promise<WriteAuditLogDeps> {
  if (!defaultWriteAuditLogDepsPromise) {
    defaultWriteAuditLogDepsPromise = (async (): Promise<WriteAuditLogDeps> => {
      const dbAudit = await import("../db-audit.ts");
      const logger = await import("./logger.ts");

      return {
        createAuditLog: async (payload) => {
          await dbAudit.createAuditLog(payload);
        },
        logInfo: logger.logInfo,
        logError: logger.logError,
        serializeError: logger.serializeError,
      };
    })();
  }

  return defaultWriteAuditLogDepsPromise;
}

export function createWriteAuditLog(
  injectedDeps?: WriteAuditLogDeps,
) {
  return async function writeAuditLog(
    req: Request,
    input: AuditWriteInput,
  ): Promise<void> {
    const deps = injectedDeps ?? (await loadWriteAuditLogDeps());

    try {
      const payload = buildAuditLogInsert(req as RequestWithContext, input);

      await deps.createAuditLog(payload);

      deps.logInfo("AUDIT_LOG_WRITTEN", {
        event: payload.event,
        actorType: payload.actorType,
        clinicId: payload.clinicId,
        reportId: payload.reportId,
        targetReportAccessTokenId: payload.targetReportAccessTokenId,
      });
    } catch (error) {
      deps.logError("AUDIT_LOG_WRITE_ERROR", {
        event: input.event,
        error: deps.serializeError(error),
      });
    }
  };
}

export const writeAuditLog = createWriteAuditLog();
