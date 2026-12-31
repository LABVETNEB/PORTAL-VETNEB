import {
  bigint,
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  uniqueIndex,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql, type InferInsertModel, type InferSelectModel } from "drizzle-orm";

export const CLINIC_USER_ROLES = ["clinic_owner", "clinic_staff"] as const;
export type ClinicUserRole = (typeof CLINIC_USER_ROLES)[number];

export const REPORT_STATUSES = [
  "uploaded",
  "processing",
  "ready",
  "delivered",
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_WORKFLOW_STAGES = [
  "sample_received",
  "processing",
  "evaluation",
  "report_development",
  "delivered",
] as const;
export type ReportWorkflowStage = (typeof REPORT_WORKFLOW_STAGES)[number];
export const FIELD_VISIT_SOURCE_TYPES = [
  "report",
  "study_tracking_case",
  "manual",
] as const;
export type FieldVisitSourceType = (typeof FIELD_VISIT_SOURCE_TYPES)[number];

export const FIELD_VISIT_STATUSES = [
  "pending",
  "scheduled",
  "in_progress",
  "done",
  "canceled",
  "no_show",
] as const;
export type FieldVisitStatus = (typeof FIELD_VISIT_STATUSES)[number];

export const VISIT_LOCATION_GEO_QUALITIES = [
  "exact",
  "approx",
  "missing",
  "ambiguous",
] as const;
export type VisitLocationGeoQuality =
  (typeof VISIT_LOCATION_GEO_QUALITIES)[number];
export const ROUTE_PLAN_STATUSES = [
  "draft",
  "planned",
  "released",
  "in_progress",
  "completed",
  "canceled",
] as const;
export type RoutePlanStatus = (typeof ROUTE_PLAN_STATUSES)[number];

export const ROUTE_PLANNING_MODES = ["manual", "heuristic"] as const;
export type RoutePlanningMode = (typeof ROUTE_PLANNING_MODES)[number];

export const ROUTE_PLAN_OBJECTIVES = ["distance", "time", "sla"] as const;
export type RoutePlanObjective = (typeof ROUTE_PLAN_OBJECTIVES)[number];

export const ROUTE_PLAN_CREATED_BY_TYPES = [
  "system",
  "admin",
  "clinic",
] as const;
export type RoutePlanCreatedByType =
  (typeof ROUTE_PLAN_CREATED_BY_TYPES)[number];

export const ROUTE_STOP_STATUSES = [
  "pending",
  "arrived",
  "departed",
  "skipped",
  "done",
  "no_show",
  "canceled",
] as const;
export type RouteStopStatus = (typeof ROUTE_STOP_STATUSES)[number];
export const ROUTE_EVENT_TYPES = [
  "route.created",
  "route.released",
  "route.started",
  "stop.arrived",
  "stop.departed",
  "stop.skipped",
  "stop.no_show",
  "route.completed",
  "route.canceled",
  "route.replanned",
] as const;
export type RouteEventType = (typeof ROUTE_EVENT_TYPES)[number];

export const ROUTE_EVENT_SOURCES = [
  "system",
  "admin",
  "clinic",
  "mobile",
] as const;
export type RouteEventSource = (typeof ROUTE_EVENT_SOURCES)[number];

export type RouteEventPayload = Record<string, unknown>;
export const SLA_POLICY_SCOPES = ["global", "clinic"] as const;
export type SlaPolicyScope = (typeof SLA_POLICY_SCOPES)[number];

export const SLA_TARGET_TYPES = [
  "field_visit",
  "route_plan",
  "route_stop",
  "study_tracking_case",
] as const;
export type SlaTargetType = (typeof SLA_TARGET_TYPES)[number];

export const SLA_INSTANCE_STATUSES = [
  "active",
  "paused",
  "breached",
  "resolved",
  "canceled",
] as const;
export type SlaInstanceStatus = (typeof SLA_INSTANCE_STATUSES)[number];
export const AUDIT_ACTOR_TYPES = [
  "system",
  "admin_user",
  "clinic_user",
  "public_report_access_token",
  "particular_token",
] as const;
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export const AUDIT_EVENTS = [
  "auth.admin.login.succeeded",
  "auth.clinic.login.succeeded",
  "auth.particular.login.succeeded",
  "auth.admin.logout",
  "auth.admin.mfa.enrolled",
  "auth.admin.mfa.verified",
  "auth.admin.mfa.failed",
  "auth.admin.mfa.revoked",
  "auth.admin.mfa.recovery_used",
  "auth.admin.mfa.recovery_regenerated",
  "auth.admin.mfa.break_glass",
  "auth.clinic.logout",
  "auth.particular.logout",
  "auth.session.revoked",
  "clinic.created",
  "clinic.updated",
  "clinic.deleted",
  "clinic_user.created",
  "clinic_user.credentials.updated",
  "clinic_user.role.changed",
  "admin_user.disabled",
  "admin_user.enabled",
  "clinic_user.disabled",
  "clinic_user.enabled",
  "clinic.disabled",
  "clinic.enabled",
  "admin.pricing.update",
  "report.status.changed",
  "report.uploaded",
  "report.workflow_stage.changed",
  "report.special_stain.changed",
  "study_tracking.case.created",
  "study_tracking.case.updated",
  "study_tracking.notification.created",
  "report_access_token.created",
  "report_access_token.revoked",
  "particular_token.created",
  "particular_token.report_changed",
  "particular_token.deleted",
  "report.public_accessed",
  "report.particular_url_issued",
  "report.url_issued",
  "logistics.route_plan.lifecycle_changed",
  "logistics.route_event.created",
] as const;
export type AuditEvent = (typeof AUDIT_EVENTS)[number];

export const LOGIN_FAILED_ATTEMPT_SURFACES = [
  "admin",
  "clinic",
  "particular",
] as const;
export type LoginFailedAttemptSurface =
  (typeof LOGIN_FAILED_ATTEMPT_SURFACES)[number];

export const LOGIN_FAILED_ATTEMPT_REASONS = [
  "missing_credentials",
  "invalid_credentials",
  "rate_limited",
] as const;
export type LoginFailedAttemptReason =
  (typeof LOGIN_FAILED_ATTEMPT_REASONS)[number];


export const ACCOUNT_DISABLE_REASON_CODES = [
  "security_incident",
  "offboarding",
  "billing",
  "requested",
  "other",
] as const;
export type AccountDisableReasonCode =
  (typeof ACCOUNT_DISABLE_REASON_CODES)[number];

export const clinics = pgTable("clinics", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  contactEmail: varchar("contact_email", { length: 255 }),
  contactPhone: varchar("contact_phone", { length: 50 }),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  disabledAt: timestamp("disabled_at", { mode: "date" }),
  disabledByAdminUserId: integer("disabled_by_admin_user_id").references(
    (): AnyPgColumn => adminUsers.id,
    { onDelete: "set null" },
  ),
  disabledReasonCode: varchar("disabled_reason_code", { length: 32 }).$type<AccountDisableReasonCode>(),
});

export const clinicUsers = pgTable(
  "clinic_users",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    username: varchar("username", { length: 100 }).notNull().unique(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    authProId: varchar("auth_pro_id", { length: 100 }),
    role: varchar("role", { length: 32 })
      .$type<ClinicUserRole>()
      .notNull()
      .default("clinic_staff"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
    disabledAt: timestamp("disabled_at", { mode: "date" }),
    disabledByAdminUserId: integer("disabled_by_admin_user_id").references(
      (): AnyPgColumn => adminUsers.id,
      { onDelete: "set null" },
    ),
    disabledReasonCode: varchar("disabled_reason_code", { length: 32 }).$type<AccountDisableReasonCode>(),
  },
  (table) => ({
    clinicIdIdx: index("clinic_users_clinic_id_idx").on(table.clinicId),
    clinicIdRoleIdx: index("clinic_users_clinic_id_role_idx").on(
      table.clinicId,
      table.role,
    ),
  }),
);

export const adminUsers = pgTable("admin_users", {
  id: serial("id").primaryKey(),
  username: varchar("username", { length: 100 }).notNull().unique(),
  email: varchar("email", { length: 255 }),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  disabledAt: timestamp("disabled_at", { mode: "date" }),
  disabledByAdminUserId: integer("disabled_by_admin_user_id").references(
    (): AnyPgColumn => adminUsers.id,
    { onDelete: "set null" },
  ),
  disabledReasonCode: varchar("disabled_reason_code", { length: 32 }).$type<AccountDisableReasonCode>(),
});

export const reports = pgTable(
  "reports",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    uploadDate: timestamp("upload_date", { mode: "date" }),
    studyType: varchar("study_type", { length: 100 }),
    patientName: varchar("patient_name", { length: 255 }),
    fileName: varchar("file_name", { length: 255 }),
    storagePath: varchar("storage_path", { length: 255 }).notNull().unique(),
    previewUrl: text("preview_url"),
    downloadUrl: text("download_url"),
    currentStatus: varchar("current_status", { length: 32 })
      .$type<ReportStatus>()
      .notNull()
      .default("uploaded"),
    statusChangedAt: timestamp("status_changed_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    statusChangedByClinicUserId: integer("status_changed_by_clinic_user_id").references(
      () => clinicUsers.id,
      { onDelete: "set null" },
    ),
    statusChangedByAdminUserId: integer("status_changed_by_admin_user_id").references(
      () => adminUsers.id,
      { onDelete: "set null" },
    ),
    workflowStage: text("workflow_stage")
      .$type<ReportWorkflowStage>()
      .notNull()
      .default("sample_received"),
    specialStainRequested: boolean("special_stain_requested").default(false).notNull(),
    specialStainAt: timestamp("special_stain_at", {
      mode: "date",
      withTimezone: true,
    }),
    workflowUpdatedAt: timestamp("workflow_updated_at", {
      mode: "date",
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    clinicIdIdx: index("reports_clinic_id_idx").on(table.clinicId),
    clinicUploadDateIdx: index("reports_clinic_upload_date_idx").on(
      table.clinicId,
      table.uploadDate,
    ),
    clinicStudyTypeIdx: index("reports_clinic_study_type_idx").on(
      table.clinicId,
      table.studyType,
    ),
    clinicCurrentStatusIdx: index("reports_clinic_current_status_idx").on(
      table.clinicId,
      table.currentStatus,
    ),
    statusChangedAtIdx: index("reports_status_changed_at_idx").on(
      table.statusChangedAt,
    ),
  }),
);

export const reportStatusHistory = pgTable(
  "report_status_history",
  {
    id: serial("id").primaryKey(),
    reportId: integer("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 32 }).$type<ReportStatus>(),
    toStatus: varchar("to_status", { length: 32 })
      .$type<ReportStatus>()
      .notNull(),
    changedByClinicUserId: integer("changed_by_clinic_user_id").references(
      () => clinicUsers.id,
      { onDelete: "set null" },
    ),
    changedByAdminUserId: integer("changed_by_admin_user_id").references(
      () => adminUsers.id,
      { onDelete: "set null" },
    ),
    note: text("note"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    reportIdCreatedAtIdx: index("report_status_history_report_id_created_at_idx").on(
      table.reportId,
      table.createdAt,
    ),
    toStatusIdx: index("report_status_history_to_status_idx").on(table.toStatus),
  }),
);

export const reportAccessTokens = pgTable(
  "report_access_tokens",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    reportId: integer("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    createdByClinicUserId: integer("created_by_clinic_user_id").references(
      () => clinicUsers.id,
      { onDelete: "set null" },
    ),
    createdByAdminUserId: integer("created_by_admin_user_id").references(
      () => adminUsers.id,
      { onDelete: "set null" },
    ),
    revokedByClinicUserId: integer("revoked_by_clinic_user_id").references(
      () => clinicUsers.id,
      { onDelete: "set null" },
    ),
    revokedByAdminUserId: integer("revoked_by_admin_user_id").references(
      () => adminUsers.id,
      { onDelete: "set null" },
    ),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    tokenLast4: varchar("token_last4", { length: 4 }).notNull(),
    accessCount: integer("access_count").default(0).notNull(),
    lastAccessAt: timestamp("last_access_at", { mode: "date" }),
    expiresAt: timestamp("expires_at", { mode: "date" }),
    revokedAt: timestamp("revoked_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    tokenHashIdx: index("report_access_tokens_token_hash_idx").on(table.tokenHash),
    clinicIdIdx: index("report_access_tokens_clinic_id_idx").on(table.clinicId),
    reportIdIdx: index("report_access_tokens_report_id_idx").on(table.reportId),
    clinicReportCreatedAtIdx: index(
      "report_access_tokens_clinic_report_created_at_idx",
    ).on(table.clinicId, table.reportId, table.createdAt),
    expiresAtIdx: index("report_access_tokens_expires_at_idx").on(table.expiresAt),
    revokedAtIdx: index("report_access_tokens_revoked_at_idx").on(table.revokedAt),
  }),
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    event: varchar("event", { length: 120 }).$type<AuditEvent>().notNull(),
    actorType: varchar("actor_type", { length: 40 })
      .$type<AuditActorType>()
      .notNull()
      .default("system"),
    actorAdminUserId: integer("actor_admin_user_id").references(
      () => adminUsers.id,
      { onDelete: "set null" },
    ),
    actorClinicUserId: integer("actor_clinic_user_id").references(
      () => clinicUsers.id,
      { onDelete: "set null" },
    ),
    actorReportAccessTokenId: integer("actor_report_access_token_id").references(
      () => reportAccessTokens.id,
      { onDelete: "set null" },
    ),
    clinicId: integer("clinic_id").references(() => clinics.id, {
      onDelete: "set null",
    }),
    reportId: integer("report_id").references(() => reports.id, {
      onDelete: "set null",
    }),
    targetAdminUserId: integer("target_admin_user_id").references(
      () => adminUsers.id,
      { onDelete: "set null" },
    ),
    targetClinicUserId: integer("target_clinic_user_id").references(
      () => clinicUsers.id,
      { onDelete: "set null" },
    ),
    targetReportAccessTokenId: integer("target_report_access_token_id").references(
      () => reportAccessTokens.id,
      { onDelete: "set null" },
    ),
    requestId: varchar("request_id", { length: 64 }),
    requestMethod: varchar("request_method", { length: 16 }),
    requestPath: text("request_path"),
    ipAddress: varchar("ip_address", { length: 64 }),
    userAgent: text("user_agent"),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    eventIdx: index("audit_log_event_idx").on(table.event),
    createdAtIdx: index("audit_log_created_at_idx").on(table.createdAt),
    actorTypeIdx: index("audit_log_actor_type_idx").on(table.actorType),
    actorAdminUserIdIdx: index("audit_log_actor_admin_user_id_idx").on(
      table.actorAdminUserId,
    ),
    actorClinicUserIdIdx: index("audit_log_actor_clinic_user_id_idx").on(
      table.actorClinicUserId,
    ),
    actorReportAccessTokenIdIdx: index(
      "audit_log_actor_report_access_token_id_idx",
    ).on(table.actorReportAccessTokenId),
    clinicIdIdx: index("audit_log_clinic_id_idx").on(table.clinicId),
    reportIdIdx: index("audit_log_report_id_idx").on(table.reportId),
    targetReportAccessTokenIdIdx: index(
      "audit_log_target_report_access_token_id_idx",
    ).on(table.targetReportAccessTokenId),
  }),
);

export const loginFailedAttempts = pgTable(
  "login_failed_attempts",
  {
    id: serial("id").primaryKey(),
    surface: varchar("surface", { length: 32 })
      .$type<LoginFailedAttemptSurface>()
      .notNull(),
    username: varchar("username", { length: 100 }),
    reason: varchar("reason", { length: 64 })
      .$type<LoginFailedAttemptReason>()
      .notNull(),
    ipAddress: varchar("ip_address", { length: 64 }),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    surfaceCreatedAtIdx: index(
      "login_failed_attempts_surface_created_at_idx",
    ).on(table.surface, table.createdAt),
    ipCreatedAtIdx: index("login_failed_attempts_ip_created_at_idx").on(
      table.ipAddress,
      table.createdAt,
    ),
    reasonCreatedAtIdx: index(
      "login_failed_attempts_reason_created_at_idx",
    ).on(table.reason, table.createdAt),
  }),
);

export const loginRateLimits = pgTable(
  "login_rate_limits",
  {
    keyHash: text("key_hash").primaryKey(),
    surface: varchar("surface", { length: 32 }),
    identifierHash: text("identifier_hash"),
    ipHash: text("ip_hash"),
    keyVersion: varchar("key_version", { length: 16 }),
    count: integer("count").notNull(),
    resetAt: timestamp("reset_at", { mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    resetAtIdx: index("login_rate_limits_reset_at_idx").on(table.resetAt),
    surfaceIdentifierIdx: index(
      "login_rate_limits_surface_identifier_idx",
    ).on(table.surface, table.identifierHash),
    surfaceIdentifierIpIdx: index(
      "login_rate_limits_surface_identifier_ip_idx",
    ).on(table.surface, table.identifierHash, table.ipHash),
  }),
);

export const pricingItems = pgTable(
  "pricing_items",
  {
    id: serial("id").primaryKey(),
    category: varchar("category", { length: 80 }).notNull(),
    studyName: varchar("study_name", { length: 160 }).notNull(),
    priceLabel: varchar("price_label", { length: 80 }),
    displayOrder: integer("display_order").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    activeCategoryDisplayOrderIdx: index(
      "pricing_items_active_category_display_order_idx",
    ).on(table.isActive, table.category, table.displayOrder),
  }),
);

export const activeSessions = pgTable(
  "active_sessions",
  {
    id: serial("id").primaryKey(),
    clinicUserId: integer("clinic_user_id")
      .notNull()
      .references(() => clinicUsers.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    lastAccess: timestamp("last_access", { mode: "date" }),
    expiresAt: timestamp("expires_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    tokenHashIdx: index("active_sessions_token_hash_idx").on(table.tokenHash),
    clinicUserIdIdx: index("active_sessions_clinic_user_id_idx").on(
      table.clinicUserId,
    ),
  }),
);

export const ADMIN_AUTH_CHALLENGE_PURPOSES = [
  "login",
  "register",
  "step_up",
  "recovery",
  "operator_enrollment",
] as const;
export type AdminAuthChallengePurpose =
  (typeof ADMIN_AUTH_CHALLENGE_PURPOSES)[number];

export const adminMfaCredentials = pgTable(
  "admin_mfa_credentials",
  {
    id: serial("id").primaryKey(),
    adminUserId: integer("admin_user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(),
    signCount: bigint("sign_count", { mode: "number" }).default(0).notNull(),
    transports: varchar("transports", { length: 120 }),
    backupEligible: boolean("backup_eligible").default(false).notNull(),
    backupState: boolean("backup_state").default(false).notNull(),
    label: varchar("label", { length: 100 }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at", { mode: "date" }),
    revokedAt: timestamp("revoked_at", { mode: "date" }),
  },
  (table) => ({
    adminUserIdIdx: index("admin_mfa_credentials_admin_user_id_idx").on(
      table.adminUserId,
    ),
    signCountCheck: check(
      "admin_mfa_credentials_sign_count_check",
      sql`${table.signCount} >= 0 AND ${table.signCount} <= 4294967295`,
    ),
  }),
);

export const adminMfaRecoveryCodes = pgTable(
  "admin_mfa_recovery_codes",
  {
    id: serial("id").primaryKey(),
    adminUserId: integer("admin_user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    codeDigest: varchar("code_digest", { length: 64 }).notNull().unique(),
    batchId: uuid("batch_id").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    usedAt: timestamp("used_at", { mode: "date" }),
  },
  (table) => ({
    adminUserIdIdx: index("admin_mfa_recovery_codes_admin_user_id_idx").on(
      table.adminUserId,
    ),
  }),
);

export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: serial("id").primaryKey(),
    adminUserId: integer("admin_user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    lastAccess: timestamp("last_access", { mode: "date" }),
    expiresAt: timestamp("expires_at", { mode: "date" }),
    mfaVerifiedAt: timestamp("mfa_verified_at", { mode: "date" }),
    mfaCredentialId: integer("mfa_credential_id").references(
      () => adminMfaCredentials.id,
      { onDelete: "set null" },
    ),
    stepUpAt: timestamp("step_up_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    tokenHashIdx: index("admin_sessions_token_hash_idx").on(table.tokenHash),
    adminUserIdIdx: index("admin_sessions_admin_user_id_idx").on(
      table.adminUserId,
    ),
  }),
);

export const adminAuthChallenges = pgTable(
  "admin_auth_challenges",
  {
    id: serial("id").primaryKey(),
    tokenDigest: varchar("token_digest", { length: 64 }).notNull().unique(),
    adminUserId: integer("admin_user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    purpose: varchar("purpose", { length: 24 })
      .$type<AdminAuthChallengePurpose>()
      .notNull(),
    challenge: text("challenge").notNull(),
    sessionId: integer("session_id").references(() => adminSessions.id, {
      onDelete: "cascade",
    }),
    attempts: integer("attempts").default(0).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    consumedAt: timestamp("consumed_at", { mode: "date" }),
  },
  (table) => ({
    adminUserIdIdx: index("admin_auth_challenges_admin_user_id_idx").on(
      table.adminUserId,
    ),
    expiresAtIdx: index("admin_auth_challenges_expires_at_idx").on(
      table.expiresAt,
    ),
    purposeCheck: check(
      "admin_auth_challenges_purpose_check",
      sql`${table.purpose} IN ('login', 'register', 'step_up', 'recovery', 'operator_enrollment')`,
    ),
    attemptsCheck: check(
      "admin_auth_challenges_attempts_check",
      sql`${table.attempts} >= 0`,
    ),
  }),
);

export const globalSearchStates = pgTable(
  "global_search_states",
  {
    id: uuid("id").primaryKey(),
    surface: varchar("surface", { length: 16 }).$type<"clinic" | "admin">().notNull(),
    clinicSessionTokenHash: varchar("clinic_session_token_hash", { length: 64 }).references(
      () => activeSessions.tokenHash,
      { onDelete: "cascade" },
    ),
    adminSessionTokenHash: varchar("admin_session_token_hash", { length: 64 }).references(
      () => adminSessions.tokenHash,
      { onDelete: "cascade" },
    ),
    queryText: varchar("query_text", { length: 200 }).notNull(),
    kinds: varchar("kinds", { length: 120 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
  },
  (table) => ({
    clinicSessionIdx: index("global_search_states_clinic_session_idx").on(
      table.clinicSessionTokenHash,
      table.createdAt,
    ),
    adminSessionIdx: index("global_search_states_admin_session_idx").on(
      table.adminSessionTokenHash,
      table.createdAt,
    ),
    expiresAtIdx: index("global_search_states_expires_at_idx").on(table.expiresAt),
    surfaceOwnerCheck: check(
      "global_search_states_surface_owner_check",
      sql`(surface = 'clinic' AND clinic_session_token_hash IS NOT NULL AND admin_session_token_hash IS NULL) OR (surface = 'admin' AND admin_session_token_hash IS NOT NULL AND clinic_session_token_hash IS NULL)`,
    ),
  }),
);

export const particularTokens = pgTable(
  "particular_tokens",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    reportId: integer("report_id").references(() => reports.id, {
      onDelete: "set null",
    }),
    createdByAdminId: integer("created_by_admin_id").references(
      () => adminUsers.id,
      {
        onDelete: "set null",
      },
    ),
    createdByClinicUserId: integer("created_by_clinic_user_id").references(
      () => clinicUsers.id,
      {
        onDelete: "set null",
      },
    ),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    tokenLast4: varchar("token_last4", { length: 4 }).notNull(),
    tutorLastName: varchar("tutor_last_name", { length: 255 }).notNull(),
    petName: varchar("pet_name", { length: 255 }).notNull(),
    petAge: varchar("pet_age", { length: 100 }).notNull(),
    petBreed: varchar("pet_breed", { length: 255 }).notNull(),
    petSex: varchar("pet_sex", { length: 50 }).notNull(),
    petSpecies: varchar("pet_species", { length: 100 }).notNull(),
    sampleLocation: text("sample_location").notNull(),
    sampleEvolution: text("sample_evolution").notNull(),
    detailsLesion: text("details_lesion"),
    extractionDate: timestamp("extraction_date", { mode: "date" }).notNull(),
    shippingDate: timestamp("shipping_date", { mode: "date" }).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    lastLoginAt: timestamp("last_login_at", { mode: "date" }),
    expiresAt: timestamp("expires_at", { mode: "date" }),
    revokedAt: timestamp("revoked_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    tokenHashIdx: index("particular_tokens_token_hash_idx").on(table.tokenHash),
    clinicIdIdx: index("particular_tokens_clinic_id_idx").on(table.clinicId),
    reportIdIdx: index("particular_tokens_report_id_idx").on(table.reportId),
    clinicCreatedAtIdx: index("particular_tokens_clinic_created_at_idx").on(
      table.clinicId,
      table.createdAt,
    ),
  }),
);

export const clinicPublicProfiles = pgTable(
  "clinic_public_profiles",
  {
    clinicId: integer("clinic_id")
      .primaryKey()
      .references(() => clinics.id, { onDelete: "cascade" }),
    displayName: varchar("display_name", { length: 255 }),
    avatarStoragePath: varchar("avatar_storage_path", { length: 512 }),
    aboutText: text("about_text"),
    specialtyText: text("specialty_text"),
    servicesText: text("services_text"),
    email: varchar("email", { length: 255 }),
    phone: varchar("phone", { length: 50 }),
    publicAddress: varchar("public_address", { length: 160 }),
    mapLink: varchar("map_link", { length: 2048 }),
    locality: varchar("locality", { length: 255 }),
    country: varchar("country", { length: 255 }),
    isPublic: boolean("is_public").default(false).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    isPublicIdx: index("clinic_public_profiles_is_public_idx").on(
      table.isPublic,
    ),
    countryIdx: index("clinic_public_profiles_country_idx").on(table.country),
    localityIdx: index("clinic_public_profiles_locality_idx").on(table.locality),
  }),
);

export const clinicPublicSearch = pgTable(
  "clinic_public_search",
  {
    clinicId: integer("clinic_id")
      .primaryKey()
      .references(() => clinics.id, { onDelete: "cascade" }),
    displayName: varchar("display_name", { length: 255 }).notNull(),
    avatarStoragePath: varchar("avatar_storage_path", { length: 512 }),
    aboutText: text("about_text"),
    specialtyText: text("specialty_text"),
    servicesText: text("services_text"),
    email: varchar("email", { length: 255 }),
    phone: varchar("phone", { length: 50 }),
    publicAddress: varchar("public_address", { length: 160 }),
    mapLink: varchar("map_link", { length: 2048 }),
    locality: varchar("locality", { length: 255 }),
    country: varchar("country", { length: 255 }),
    isPublic: boolean("is_public").default(false).notNull(),
    hasRequiredPublicFields: boolean("has_required_public_fields")
      .default(false)
      .notNull(),
    isSearchEligible: boolean("is_search_eligible").default(false).notNull(),
    profileQualityScore: integer("profile_quality_score").default(0).notNull(),
    searchText: text("search_text").notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    isPublicIdx: index("clinic_public_search_is_public_idx").on(table.isPublic),
    isSearchEligibleIdx: index("clinic_public_search_is_search_eligible_idx").on(
      table.isSearchEligible,
    ),
    qualityScoreIdx: index("clinic_public_search_profile_quality_score_idx").on(
      table.profileQualityScore,
    ),
    updatedAtIdx: index("clinic_public_search_updated_at_idx").on(
      table.updatedAt,
    ),
  }),
);

export type ClinicOpeningSlot = { day: number; open: string; close: string };
export type ClinicStaffMember = { name: string; specialty: string };

export const clinicPublicAttention = pgTable("clinic_public_attention", {
  clinicId: integer("clinic_id")
    .primaryKey()
    .references(() => clinics.id, { onDelete: "cascade" }),
  province: varchar("province", { length: 60 }),
  openingHours: jsonb("opening_hours").$type<ClinicOpeningSlot[]>().default([]).notNull(),
  handlesEmergencies: boolean("handles_emergencies").default(false).notNull(),
  isOpen24h: boolean("is_open_24h").default(false).notNull(),
  emergencyPhone: varchar("emergency_phone", { length: 50 }),
  staff: jsonb("staff").$type<ClinicStaffMember[]>().default([]).notNull(),
});

export const publicGuideDailyMetrics = pgTable(
  "public_guide_daily_metrics",
  {
    day: date("day").notNull(),
    event: varchar("event", { length: 24 }).notNull(),
    subject: varchar("subject", { length: 160 }).default("").notNull(),
    count: integer("count").default(0).notNull(),
  },
  (table) => ({
    pk: primaryKey({
      name: "public_guide_daily_metrics_pk",
      columns: [table.day, table.event, table.subject],
    }),
  }),
);

export const reportSeals = pgTable("report_seals", {
  reportId: integer("report_id")
    .primaryKey()
    .references(() => reports.id, { onDelete: "cascade" }),
  code: varchar("code", { length: 20 }).notNull().unique(),
  sha256: varchar("sha256", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
});

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    endpoint: varchar("endpoint", { length: 1000 }).notNull().unique(),
    p256dh: varchar("p256dh", { length: 120 }).notNull(),
    auth: varchar("auth", { length: 40 }).notNull(),
    clinicUserId: integer("clinic_user_id").references(() => clinicUsers.id, {
      onDelete: "cascade",
    }),
    particularTokenId: integer("particular_token_id").references(() => particularTokens.id, {
      onDelete: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    singleOwner: check(
      "push_subscriptions_single_owner_chk",
      sql`num_nonnulls(${table.clinicUserId}, ${table.particularTokenId}) = 1`,
    ),
    clinicUserIdIdx: index("push_subscriptions_clinic_user_id_idx").on(table.clinicUserId),
    particularTokenIdIdx: index("push_subscriptions_particular_token_id_idx").on(
      table.particularTokenId,
    ),
  }),
);

export const studyTrackingCases = pgTable(
  "study_tracking_cases",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    reportId: integer("report_id")
      .unique()
      .references(() => reports.id, { onDelete: "set null" }),
    particularTokenId: integer("particular_token_id")
      .unique()
      .references(() => particularTokens.id, { onDelete: "set null" }),
    createdByAdminId: integer("created_by_admin_id").references(
      () => adminUsers.id,
      {
        onDelete: "set null",
      },
    ),
    createdByClinicUserId: integer("created_by_clinic_user_id").references(
      () => clinicUsers.id,
      {
        onDelete: "set null",
      },
    ),
    receptionAt: timestamp("reception_at", { mode: "date" }).notNull(),
    estimatedDeliveryAt: timestamp("estimated_delivery_at", {
      mode: "date",
    }).notNull(),
    estimatedDeliveryAutoCalculatedAt: timestamp(
      "estimated_delivery_auto_calculated_at",
      { mode: "date" },
    ).notNull(),
    estimatedDeliveryWasManuallyAdjusted: boolean(
      "estimated_delivery_was_manually_adjusted",
    )
      .default(false)
      .notNull(),
    currentStage: varchar("current_stage", { length: 40 })
      .default("reception")
      .notNull(),
    processingAt: timestamp("processing_at", { mode: "date" }),
    evaluationAt: timestamp("evaluation_at", { mode: "date" }),
    reportDevelopmentAt: timestamp("report_development_at", {
      mode: "date",
    }),
    deliveredAt: timestamp("delivered_at", { mode: "date" }),
    specialStainRequired: boolean("special_stain_required")
      .default(false)
      .notNull(),
    specialStainNotifiedAt: timestamp("special_stain_notified_at", {
      mode: "date",
    }),
    paymentUrl: text("payment_url"),
    adminContactEmail: varchar("admin_contact_email", { length: 255 }),
    adminContactPhone: varchar("admin_contact_phone", { length: 50 }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    clinicIdIdx: index("study_tracking_cases_clinic_id_idx").on(table.clinicId),
    currentStageIdx: index("study_tracking_cases_current_stage_idx").on(
      table.currentStage,
    ),
    estimatedDeliveryIdx: index(
      "study_tracking_cases_estimated_delivery_at_idx",
    ).on(table.estimatedDeliveryAt),
    createdAtIdx: index("study_tracking_cases_created_at_idx").on(
      table.createdAt,
    ),
  }),
);

export const studyTrackingNotifications = pgTable(
  "study_tracking_notifications",
  {
    id: serial("id").primaryKey(),
    studyTrackingCaseId: integer("study_tracking_case_id")
      .notNull()
      .references(() => studyTrackingCases.id, { onDelete: "cascade" }),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    reportId: integer("report_id").references(() => reports.id, {
      onDelete: "set null",
    }),
    particularTokenId: integer("particular_token_id").references(
      () => particularTokens.id,
      {
        onDelete: "set null",
      },
    ),
    type: varchar("type", { length: 80 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    message: text("message").notNull(),
    isRead: boolean("is_read").default(false).notNull(),
    readAt: timestamp("read_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    studyTrackingCaseIdIdx: index(
      "study_tracking_notifications_case_id_idx",
    ).on(table.studyTrackingCaseId),
    clinicIdIdx: index("study_tracking_notifications_clinic_id_idx").on(
      table.clinicId,
    ),
    particularTokenIdIdx: index(
      "study_tracking_notifications_particular_token_id_idx",
    ).on(table.particularTokenId),
    unreadIdx: index("study_tracking_notifications_unread_idx").on(
      table.isRead,
      table.createdAt,
    ),
  }),
);

export const fieldVisits = pgTable(
  "field_visits",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    sourceType: varchar("source_type", { length: 40 })
      .$type<FieldVisitSourceType>()
      .notNull()
      .default("manual"),
    sourceId: integer("source_id"),
    status: varchar("status", { length: 32 })
      .$type<FieldVisitStatus>()
      .notNull()
      .default("pending"),
    priority: integer("priority").default(0).notNull(),
    criticality: varchar("criticality", { length: 32 }),
    serviceDurationMin: integer("service_duration_min").default(0).notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    clinicIdIdx: index("field_visits_clinic_id_idx").on(table.clinicId),
    clinicStatusIdx: index("field_visits_clinic_status_idx").on(
      table.clinicId,
      table.status,
    ),
    clinicPriorityCreatedAtIdx: index(
      "field_visits_clinic_priority_created_at_idx",
    ).on(table.clinicId, table.priority, table.createdAt),
    clinicSourceIdx: index("field_visits_clinic_source_idx").on(
      table.clinicId,
      table.sourceType,
      table.sourceId,
    ),
    createdAtIdx: index("field_visits_created_at_idx").on(table.createdAt),
  }),
);

export const visitLocations = pgTable(
  "visit_locations",
  {
    id: serial("id").primaryKey(),
    fieldVisitId: integer("field_visit_id")
      .notNull()
      .references(() => fieldVisits.id, { onDelete: "cascade" }),
    addressRaw: text("address_raw").notNull(),
    addressNormalized: text("address_normalized"),
    locality: varchar("locality", { length: 255 }),
    country: varchar("country", { length: 255 }),
    lat: real("lat"),
    lng: real("lng"),
    geoQuality: varchar("geo_quality", { length: 32 })
      .$type<VisitLocationGeoQuality>()
      .notNull()
      .default("missing"),
    geocodeSource: varchar("geocode_source", { length: 100 }),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    fieldVisitIdIdx: index("visit_locations_field_visit_id_idx").on(
      table.fieldVisitId,
    ),
    geoQualityIdx: index("visit_locations_geo_quality_idx").on(
      table.geoQuality,
    ),
    localityCountryIdx: index("visit_locations_locality_country_idx").on(
      table.locality,
      table.country,
    ),
  }),
);
export const timeWindows = pgTable(
  "time_windows",
  {
    id: serial("id").primaryKey(),
    fieldVisitId: integer("field_visit_id")
      .notNull()
      .references(() => fieldVisits.id, { onDelete: "cascade" }),
    windowStart: timestamp("window_start", { mode: "date" }).notNull(),
    windowEnd: timestamp("window_end", { mode: "date" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull().default("UTC"),
    isHard: boolean("is_hard").default(true).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    fieldVisitIdIdx: index("time_windows_field_visit_id_idx").on(
      table.fieldVisitId,
    ),
    windowStartIdx: index("time_windows_window_start_idx").on(
      table.windowStart,
    ),
    windowEndIdx: index("time_windows_window_end_idx").on(table.windowEnd),
    fieldVisitWindowStartIdx: index(
      "time_windows_field_visit_window_start_idx",
    ).on(table.fieldVisitId, table.windowStart),
  }),
);
export const routePlans = pgTable(
  "route_plans",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    serviceDate: timestamp("service_date", { mode: "date" }).notNull(),
    status: varchar("status", { length: 32 })
      .$type<RoutePlanStatus>()
      .notNull()
      .default("draft"),
    planningMode: varchar("planning_mode", { length: 32 })
      .$type<RoutePlanningMode>()
      .notNull()
      .default("manual"),
    objective: varchar("objective", { length: 32 })
      .$type<RoutePlanObjective>()
      .notNull()
      .default("distance"),
    totalPlannedKm: real("total_planned_km").default(0).notNull(),
    totalPlannedMin: integer("total_planned_min").default(0).notNull(),
    createdByType: varchar("created_by_type", { length: 32 })
      .$type<RoutePlanCreatedByType>()
      .notNull()
      .default("system"),
    createdById: integer("created_by_id"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    clinicIdIdx: index("route_plans_clinic_id_idx").on(table.clinicId),
    clinicServiceDateIdx: index("route_plans_clinic_service_date_idx").on(
      table.clinicId,
      table.serviceDate,
    ),
    clinicStatusIdx: index("route_plans_clinic_status_idx").on(
      table.clinicId,
      table.status,
    ),
    clinicPlanningModeIdx: index("route_plans_clinic_planning_mode_idx").on(
      table.clinicId,
      table.planningMode,
    ),
  }),
);

export const routeStops = pgTable(
  "route_stops",
  {
    id: serial("id").primaryKey(),
    routePlanId: integer("route_plan_id")
      .notNull()
      .references(() => routePlans.id, { onDelete: "cascade" }),
    fieldVisitId: integer("field_visit_id")
      .notNull()
      .references(() => fieldVisits.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    etaStart: timestamp("eta_start", { mode: "date" }),
    etaEnd: timestamp("eta_end", { mode: "date" }),
    plannedKmFromPrev: real("planned_km_from_prev").default(0).notNull(),
    plannedMinFromPrev: integer("planned_min_from_prev").default(0).notNull(),
    actualArrival: timestamp("actual_arrival", { mode: "date" }),
    actualDeparture: timestamp("actual_departure", { mode: "date" }),
    actualKmFromPrev: real("actual_km_from_prev"),
    status: varchar("status", { length: 32 })
      .$type<RouteStopStatus>()
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    routePlanIdIdx: index("route_stops_route_plan_id_idx").on(
      table.routePlanId,
    ),
    routePlanSequenceIdx: uniqueIndex("route_stops_route_plan_sequence_idx").on(
      table.routePlanId,
      table.sequence,
    ),
    fieldVisitIdIdx: index("route_stops_field_visit_id_idx").on(
      table.fieldVisitId,
    ),
    routePlanStatusIdx: index("route_stops_route_plan_status_idx").on(
      table.routePlanId,
      table.status,
    ),
  }),
);
export const routeEvents = pgTable(
  "route_events",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    routePlanId: integer("route_plan_id").references(() => routePlans.id, {
      onDelete: "cascade",
    }),
    routeStopId: integer("route_stop_id").references(() => routeStops.id, {
      onDelete: "cascade",
    }),
    eventType: varchar("event_type", { length: 64 })
      .$type<RouteEventType>()
      .notNull(),
    eventTime: timestamp("event_time", { mode: "date" }).notNull(),
    payload: jsonb("payload").$type<RouteEventPayload>(),
    lat: real("lat"),
    lng: real("lng"),
    source: varchar("source", { length: 32 })
      .$type<RouteEventSource>()
      .notNull()
      .default("system"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    clinicIdIdx: index("route_events_clinic_id_idx").on(table.clinicId),
    clinicEventTimeIdx: index("route_events_clinic_event_time_idx").on(
      table.clinicId,
      table.eventTime,
    ),
    clinicRoutePlanEventTimeIdx: index(
      "route_events_clinic_route_plan_event_time_idx",
    ).on(table.clinicId, table.routePlanId, table.eventTime),
    routeStopEventTimeIdx: index("route_events_route_stop_event_time_idx").on(
      table.routeStopId,
      table.eventTime,
    ),
    eventTypeIdx: index("route_events_event_type_idx").on(table.eventType),
  }),
);
export const slaPolicies = pgTable(
  "sla_policies",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id").references(() => clinics.id, {
      onDelete: "cascade",
    }),
    name: varchar("name", { length: 255 }).notNull(),
    scope: varchar("scope", { length: 32 })
      .$type<SlaPolicyScope>()
      .notNull()
      .default("global"),
    targetType: varchar("target_type", { length: 64 })
      .$type<SlaTargetType>()
      .notNull(),
    dueMinutes: integer("due_minutes").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    clinicIdIdx: index("sla_policies_clinic_id_idx").on(table.clinicId),
    scopeTargetTypeIdx: index("sla_policies_scope_target_type_idx").on(
      table.scope,
      table.targetType,
    ),
    clinicTargetTypeIdx: index("sla_policies_clinic_target_type_idx").on(
      table.clinicId,
      table.targetType,
    ),
    activeIdx: index("sla_policies_active_idx").on(table.isActive),
  }),
);

export const slaInstances = pgTable(
  "sla_instances",
  {
    id: serial("id").primaryKey(),
    clinicId: integer("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    policyId: integer("policy_id").references(() => slaPolicies.id, {
      onDelete: "set null",
    }),
    targetType: varchar("target_type", { length: 64 })
      .$type<SlaTargetType>()
      .notNull(),
    targetId: integer("target_id").notNull(),
    status: varchar("status", { length: 32 })
      .$type<SlaInstanceStatus>()
      .notNull()
      .default("active"),
    startedAt: timestamp("started_at", { mode: "date" }).notNull(),
    dueAt: timestamp("due_at", { mode: "date" }).notNull(),
    pausedAt: timestamp("paused_at", { mode: "date" }),
    breachedAt: timestamp("breached_at", { mode: "date" }),
    resolvedAt: timestamp("resolved_at", { mode: "date" }),
    canceledAt: timestamp("canceled_at", { mode: "date" }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    clinicIdIdx: index("sla_instances_clinic_id_idx").on(table.clinicId),
    clinicStatusIdx: index("sla_instances_clinic_status_idx").on(
      table.clinicId,
      table.status,
    ),
    clinicDueAtIdx: index("sla_instances_clinic_due_at_idx").on(
      table.clinicId,
      table.dueAt,
    ),
    clinicTargetIdx: index("sla_instances_clinic_target_idx").on(
      table.clinicId,
      table.targetType,
      table.targetId,
    ),
    policyIdIdx: index("sla_instances_policy_id_idx").on(table.policyId),
  }),
);
export const particularSessions = pgTable(
  "particular_sessions",
  {
    id: serial("id").primaryKey(),
    particularTokenId: integer("particular_token_id")
      .notNull()
      .references(() => particularTokens.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    lastAccess: timestamp("last_access", { mode: "date" }),
    expiresAt: timestamp("expires_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    tokenHashIdx: index("particular_sessions_token_hash_idx").on(
      table.tokenHash,
    ),
    particularTokenIdIdx: index("particular_sessions_particular_token_id_idx").on(
      table.particularTokenId,
    ),
  }),
);

export type Clinic = InferSelectModel<typeof clinics>;
export type NewClinic = InferInsertModel<typeof clinics>;

export type ClinicUser = InferSelectModel<typeof clinicUsers>;
export type NewClinicUser = InferInsertModel<typeof clinicUsers>;

export type AdminUser = InferSelectModel<typeof adminUsers>;
export type NewAdminUser = InferInsertModel<typeof adminUsers>;

export type Report = InferSelectModel<typeof reports>;
export type NewReport = InferInsertModel<typeof reports>;

export type ReportStatusHistory = InferSelectModel<typeof reportStatusHistory>;
export type NewReportStatusHistory = InferInsertModel<typeof reportStatusHistory>;

export type ReportAccessToken = InferSelectModel<typeof reportAccessTokens>;
export type NewReportAccessToken = InferInsertModel<typeof reportAccessTokens>;

export type AuditLog = InferSelectModel<typeof auditLog>;
export type NewAuditLog = InferInsertModel<typeof auditLog>;

export type LoginRateLimit = InferSelectModel<typeof loginRateLimits>;
export type NewLoginRateLimit = InferInsertModel<typeof loginRateLimits>;

export type ActiveSession = InferSelectModel<typeof activeSessions>;
export type NewActiveSession = InferInsertModel<typeof activeSessions>;

export type AdminSession = InferSelectModel<typeof adminSessions>;
export type NewAdminSession = InferInsertModel<typeof adminSessions>;
export type AdminMfaCredential = InferSelectModel<typeof adminMfaCredentials>;
export type NewAdminMfaCredential = InferInsertModel<typeof adminMfaCredentials>;
export type AdminMfaRecoveryCode = InferSelectModel<typeof adminMfaRecoveryCodes>;
export type NewAdminMfaRecoveryCode = InferInsertModel<typeof adminMfaRecoveryCodes>;
export type AdminAuthChallenge = InferSelectModel<typeof adminAuthChallenges>;
export type NewAdminAuthChallenge = InferInsertModel<typeof adminAuthChallenges>;

export type ParticularToken = InferSelectModel<typeof particularTokens>;
export type NewParticularToken = InferInsertModel<typeof particularTokens>;
export type FieldVisit = InferSelectModel<typeof fieldVisits>;
export type NewFieldVisit = InferInsertModel<typeof fieldVisits>;

export type VisitLocation = InferSelectModel<typeof visitLocations>;
export type NewVisitLocation = InferInsertModel<typeof visitLocations>;
export type TimeWindow = InferSelectModel<typeof timeWindows>;
export type NewTimeWindow = InferInsertModel<typeof timeWindows>;
export type RoutePlan = InferSelectModel<typeof routePlans>;
export type NewRoutePlan = InferInsertModel<typeof routePlans>;

export type RouteStop = InferSelectModel<typeof routeStops>;
export type NewRouteStop = InferInsertModel<typeof routeStops>;
export type RouteEvent = InferSelectModel<typeof routeEvents>;
export type NewRouteEvent = InferInsertModel<typeof routeEvents>;
export type SlaPolicy = InferSelectModel<typeof slaPolicies>;
export type NewSlaPolicy = InferInsertModel<typeof slaPolicies>;

export type SlaInstance = InferSelectModel<typeof slaInstances>;
export type NewSlaInstance = InferInsertModel<typeof slaInstances>;

export type ClinicPublicProfile = InferSelectModel<typeof clinicPublicProfiles>;
export type NewClinicPublicProfile = InferInsertModel<typeof clinicPublicProfiles>;

export type ClinicPublicSearch = InferSelectModel<typeof clinicPublicSearch>;
export type NewClinicPublicSearch = InferInsertModel<typeof clinicPublicSearch>;

export type ClinicPublicAttention = InferSelectModel<typeof clinicPublicAttention>;
export type NewClinicPublicAttention = InferInsertModel<typeof clinicPublicAttention>;

export type StudyTrackingCase = InferSelectModel<typeof studyTrackingCases>;
export type NewStudyTrackingCase = InferInsertModel<typeof studyTrackingCases>;

export type StudyTrackingNotification = InferSelectModel<
  typeof studyTrackingNotifications
>;
export type NewStudyTrackingNotification = InferInsertModel<
  typeof studyTrackingNotifications
>;

export type ParticularSession = InferSelectModel<typeof particularSessions>;
export type NewParticularSession = InferInsertModel<typeof particularSessions>;

export type PricingItem = InferSelectModel<typeof pricingItems>;
export type NewPricingItem = InferInsertModel<typeof pricingItems>;
