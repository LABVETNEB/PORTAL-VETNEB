import { createServer } from "node:http";

// PR-TRUNC · Deliberately long text dataset (additive, opt-in, test-only).
// The truncation audit must observe what a LONG clinical value does to the
// clinic report surfaces, and those two (/dashboard and /dashboard/informes)
// are rendered by SERVER components: their payload never leaves the Next
// process, so Playwright's `page.route` cannot substitute it. The admin
// particular-tokens, report-workflow and users-roles lists take the same
// values from here too, so this file is their only payload owner (LIMPIEZA E2E
// R-02 §23). The gates are `hasLongTextDataset` and `hasAdminLongTextDataset`
// below, strictly conjunctive like the A03 one.
import {
  LONG_TEXT_CLINIC_REPORT,
  LONG_TEXT_COOKIE_NAME,
  LONG_TEXT_COOKIE_VALUE,
  LONG_TEXT_TOKEN,
  LONG_TEXT_USER_ROLE,
} from "../helpers/long-text-dataset.mjs";
import {
  VISUAL_STRESS_COOKIE_NAME,
  VISUAL_STRESS_COOKIE_VALUE,
} from "./visual-stress-dataset.mjs";

const HOST = "127.0.0.1";
const PORT = 3107;
const POPULATED_ADMIN_SESSION = "e2e_populated_admin_session";
const POPULATED_CLINIC_SESSION = "e2e_populated_clinic_session";

// ─────────────────────────────────────────────────────────────────────────────
// A03 · Adaptive pagination dataset (additive, opt-in, test-only).
//
// The historical logistics fixtures answer with exactly three records and
// ignore limit/offset, so no logistics consumer can ever reach a COMPLETE
// second page — the observation point the A03 baseline requires (audit §20.3
// and §20.4). Those routes are rendered by SERVER components, so Playwright's
// `page.route` cannot substitute their payload: the fetch leaves the Next
// process, never the browser.
//
// This opt-in branch is the only way to make that observation point reachable
// without touching `frontend/src/**`. Each route requires BOTH its populated
// role session AND the auxiliary cookie below, so every existing consumer keeps
// receiving byte-identical historical payloads. Presence of the auxiliary
// cookie alone never activates it.
// ─────────────────────────────────────────────────────────────────────────────
const A03_ADAPTIVE_COOKIE_NAME = "e2e_a03_adaptive_pagination";
const A03_ADAPTIVE_COOKIE_VALUE = "1";
const C17_REPORT_ERROR_COOKIE_NAME = "e2e_c17_report_error";
const ADMIN_TOKENS_DATASET_COOKIE_NAME = "e2e_admin_tokens_dataset";
const ADMIN_TOKENS_SHORT_DATASET_COOKIE_VALUE = "short";
const ADMIN_TOKENS_TOOLBAR_DATASET_COOKIE_VALUE = "toolbar-adaptive";
const A03_DATASET_SIZE = 256;
const A03_ADMIN_DATASET_SIZE = 40;

const CLINIC_REPORT_STATUSES = [
  "uploaded",
  "processing",
  "ready",
  "delivered",
];
const CLINIC_REPORT_STUDY_TYPES = [
  "Histopatología",
  "Citología",
  "Inmunohistoquímica",
  "Biopsia de piel",
  "Necropsia",
];

const LEGACY_CLINIC_REPORTS = [
  {
    id: 8401,
    clinicId: 77,
    clinicName: "Clínica E2E Informes Mobile",
    patientName: "Mora",
    studyType:
      "Histopatología dermatológica con evaluación de márgenes quirúrgicos ampliados",
    status: "uploaded",
    uploadDate: "2026-06-18T12:00:00.000Z",
    hasFile: true,
    createdAt: "2026-06-18T12:00:00.000Z",
    updatedAt: "2026-06-18T14:30:00.000Z",
  },
  {
    id: 8402,
    clinicId: 77,
    clinicName: "Clínica E2E Informes Mobile",
    patientName:
      "Paciente con nombre clínico extraordinariamente extenso para validar el detalle mobile",
    studyType: "Citología",
    status: "processing",
    uploadDate: "2026-06-17T11:30:00.000Z",
    hasFile: false,
    createdAt: "2026-06-17T11:30:00.000Z",
    updatedAt: "2026-06-18T13:15:00.000Z",
  },
  {
    id: 8403,
    clinicId: 77,
    clinicName: "Clínica E2E Informes Mobile",
    patientName: "Simón",
    studyType: "Inmunohistoquímica",
    status: "delivered",
    uploadDate: "2026-06-16T09:45:00.000Z",
    hasFile: true,
    createdAt: "2026-06-16T09:45:00.000Z",
    updatedAt: "2026-06-18T10:00:00.000Z",
  },
];

function isoDaysBefore(baseDate, daysBefore, hour) {
  const date = new Date(baseDate);
  date.setUTCDate(date.getUTCDate() - daysBefore);
  date.setUTCHours(hour, 0, 0, 0);
  return date.toISOString();
}

function createSyntheticClinicReport(index) {
  const id = 8400 + index;
  const status =
    CLINIC_REPORT_STATUSES[(index - 1) % CLINIC_REPORT_STATUSES.length];
  const studyType =
    CLINIC_REPORT_STUDY_TYPES[
      (index - 1) % CLINIC_REPORT_STUDY_TYPES.length
    ];
  const uploadDate = isoDaysBefore("2026-06-18T12:00:00.000Z", index - 1, 12);

  return {
    id,
    clinicId: 77,
    clinicName: "Clínica E2E Informes Mobile",
    patientName: `Paciente E2E ${String(index).padStart(4, "0")}`,
    studyType,
    status,
    currentStatus: status,
    uploadDate,
    fileName:
      status === "uploaded" || status === "delivered"
        ? `informe-${id}.pdf`
        : null,
    hasFile: status === "uploaded" || status === "delivered",
    createdAt: uploadDate,
    updatedAt: isoDaysBefore("2026-06-18T14:30:00.000Z", index - 1, 14),
  };
}

const CLINIC_REPORTS = [
  ...LEGACY_CLINIC_REPORTS,
  ...Array.from({ length: 997 }, (_, index) =>
    createSyntheticClinicReport(index + LEGACY_CLINIC_REPORTS.length + 1),
  ),
];

const CLINIC_FIELD_VISITS = [
  {
    id: 8501,
    clinicId: 77,
    clinicName: "Clínica Veterinaria Palermo Norte",
    status: "scheduled",
    scheduledAt: "2026-06-20T13:30:00.000Z",
    completedAt: null,
    address: "Avenida Santa Fe 3250, Palermo, Ciudad Autónoma de Buenos Aires",
    notes: "Retiro programado de muestras para anatomía patológica.",
    createdAt: "2026-06-18T10:00:00.000Z",
    updatedAt: "2026-06-19T09:15:00.000Z",
  },
  {
    id: 8502,
    clinicId: 78,
    clinicName:
      "Centro Veterinario Integral de Diagnóstico y Seguimiento Los Arrayanes",
    status: "in_progress",
    scheduledAt: "2026-06-19T15:45:00.000Z",
    completedAt: null,
    address:
      "Avenida de los Diagnósticos Veterinarios Integrales 4850, Torre Norte, Piso 12, Consultorio 1204, Ciudad Autónoma de Buenos Aires",
    notes:
      "Entrega de resultados y retiro de material refrigerado con trazabilidad prioritaria.",
    createdAt: "2026-06-17T11:20:00.000Z",
    updatedAt: "2026-06-19T15:50:00.000Z",
  },
  {
    id: 8503,
    clinicId: 79,
    clinicName: "Hospital Veterinario del Parque",
    status: "done",
    scheduledAt: "2026-06-18T12:00:00.000Z",
    completedAt: "2026-06-18T13:10:00.000Z",
    address: "Calle 14 865, La Plata, Provincia de Buenos Aires",
    notes: "Visita completada con recepción conforme.",
    createdAt: "2026-06-16T08:30:00.000Z",
    updatedAt: "2026-06-18T13:10:00.000Z",
  },
];

// R-13 (updated for the premium hub redesign): served for every populated
// clinic session request, with or without limit/offset. The unconditional
// call sites (getDashboardStats, dashboard/logistica hub) now resolve, so the
// clinic hub/command center exercise their HEALTHY state under this fixture;
// dashboard-clinic-module-state-parity.spec.ts asserts that healthy path and
// the default (non-populated) session keeps covering the degraded states.
const CLINIC_ROUTE_PLANS = [
  {
    id: 8601,
    name: "Ruta Zona Norte",
    status: "released",
    plannedDate: "2026-06-21T09:00:00.000Z",
    totalStops: 8,
    completedStops: 3,
    createdAt: "2026-06-17T10:00:00.000Z",
    updatedAt: "2026-06-19T11:00:00.000Z",
  },
  {
    id: 8602,
    name: "Ruta Zona Sur",
    status: "in_progress",
    plannedDate: "2026-06-20T08:30:00.000Z",
    totalStops: 5,
    completedStops: 2,
    createdAt: "2026-06-16T09:00:00.000Z",
    updatedAt: "2026-06-19T14:20:00.000Z",
  },
  {
    id: 8603,
    name: "Ruta Zona Oeste",
    status: "completed",
    plannedDate: "2026-06-18T07:45:00.000Z",
    totalStops: 10,
    completedStops: 10,
    createdAt: "2026-06-15T08:00:00.000Z",
    updatedAt: "2026-06-18T13:30:00.000Z",
  },
];

// R-14 exception: additive-only, keyed by CLINIC_ROUTE_PLANS id. Serves
// GET /api/logistics/route-plans/:id/metrics so metricas/page.tsx (which now
// requests limit/offset and therefore matches the route-plans handler above)
// can resolve its per-page-visible-plan metrics fan-out end to end. Does not
// touch the route-plans or field-visits handlers or their gating.
const CLINIC_ROUTE_METRICS_BY_PLAN_ID = {
  8601: {
    routePlanId: 8601,
    totalStops: 8,
    completedStops: 3,
    skippedStops: 1,
    noShowStops: 0,
    complianceRate: 90,
    averageDurationMinutes: 42,
  },
  8602: {
    routePlanId: 8602,
    totalStops: 5,
    completedStops: 2,
    skippedStops: 1,
    noShowStops: 1,
    complianceRate: 65,
    averageDurationMinutes: 55,
  },
  8603: {
    routePlanId: 8603,
    totalStops: 10,
    completedStops: 10,
    skippedStops: 0,
    noShowStops: 0,
    complianceRate: 100,
    averageDurationMinutes: null,
  },
};

// ── A03 datasets ─────────────────────────────────────────────────────────────
// Deterministic by construction: fixed ISO timestamps, index-derived values,
// no Date.now(), no randomness, no execution-order dependency. The three
// historical records stay at indexes 0..2 so the A03 dataset is a strict
// superset of the historical one and the first page keeps rendering the same
// leading rows; synthetic records extend it to A03_DATASET_SIZE.

const A03_FIXED_SCHEDULED_AT = "2026-06-22T09:00:00.000Z";
const A03_FIXED_COMPLETED_AT = "2026-06-22T10:30:00.000Z";
const A03_FIXED_CREATED_AT = "2026-06-15T08:00:00.000Z";
const A03_FIXED_UPDATED_AT = "2026-06-20T12:00:00.000Z";
const A03_FIXED_PLANNED_DATE = "2026-06-23T07:30:00.000Z";
const A03_VISIT_STATUSES = ["pending", "scheduled", "in_progress", "done"];
const A03_ROUTE_PLAN_STATUSES = [
  "draft",
  "released",
  "in_progress",
  "completed",
];

const pad3 = (value) => String(value).padStart(3, "0");

function createA03FieldVisit(index) {
  const ordinal = pad3(index + 1);

  return {
    id: 20000 + index,
    clinicId: 900 + (index % 24),
    clinicName: `Clinica Adaptativa E2E ${ordinal}`,
    status: A03_VISIT_STATUSES[index % A03_VISIT_STATUSES.length],
    scheduledAt: A03_FIXED_SCHEDULED_AT,
    completedAt:
      A03_VISIT_STATUSES[index % A03_VISIT_STATUSES.length] === "done"
        ? A03_FIXED_COMPLETED_AT
        : null,
    address: `Avenida Sintetica ${1000 + index}, Buenos Aires`,
    notes: `Visita sintetica determinista ${ordinal}.`,
    createdAt: A03_FIXED_CREATED_AT,
    updatedAt: A03_FIXED_UPDATED_AT,
  };
}

function createA03RoutePlan(index) {
  const ordinal = pad3(index + 1);
  const totalStops = 4 + (index % 9);

  return {
    id: 30000 + index,
    name: `Ruta Adaptativa E2E ${ordinal}`,
    status: A03_ROUTE_PLAN_STATUSES[index % A03_ROUTE_PLAN_STATUSES.length],
    plannedDate: A03_FIXED_PLANNED_DATE,
    totalStops,
    completedStops: index % (totalStops + 1),
    createdAt: A03_FIXED_CREATED_AT,
    updatedAt: A03_FIXED_UPDATED_AT,
  };
}

const A03_FIELD_VISITS = [
  ...CLINIC_FIELD_VISITS,
  ...Array.from({ length: A03_DATASET_SIZE - CLINIC_FIELD_VISITS.length }, (_, index) =>
    createA03FieldVisit(index),
  ),
];

const A03_ROUTE_PLANS = [
  ...CLINIC_ROUTE_PLANS,
  ...Array.from({ length: A03_DATASET_SIZE - CLINIC_ROUTE_PLANS.length }, (_, index) =>
    createA03RoutePlan(index),
  ),
];

/**
 * Metrics for every A03 plan, historical ids included. The historical map is
 * never mutated: its three entries are copied in first and win, so a request
 * without the A03 cookie keeps resolving through `CLINIC_ROUTE_METRICS_BY_PLAN_ID`
 * exactly as before.
 */
const A03_ROUTE_METRICS_BY_PLAN_ID = Object.fromEntries(
  A03_ROUTE_PLANS.map((plan) => {
    const historical = CLINIC_ROUTE_METRICS_BY_PLAN_ID[plan.id];
    if (historical) {
      return [plan.id, historical];
    }

    const completedStops = plan.completedStops;
    const skippedStops = plan.totalStops - completedStops > 0 ? 1 : 0;

    return [
      plan.id,
      {
        routePlanId: plan.id,
        totalStops: plan.totalStops,
        completedStops,
        skippedStops,
        noShowStops: 0,
        complianceRate: Math.round((completedStops / plan.totalStops) * 100),
        averageDurationMinutes: 30 + (plan.id % 30),
      },
    ];
  }),
);

const A03_ADMIN_REPORT_STAGES = [
  "sample_received",
  "processing",
  "delivered",
];

// Informes needs two complete pages at its largest adaptive limit: since the
// admin desktop/tablet space pass returned the header band, 1920x1080 measures
// 22 rows, which 40 reports could no longer fill twice. 80 keeps the dataset
// "sized far beyond any viewport's capacity" without touching limit/offset.
const A03_ADMIN_REPORTS_DATASET_SIZE = 80;

const A03_ADMIN_REPORTS = Array.from(
  { length: A03_ADMIN_REPORTS_DATASET_SIZE },
  (_, index) => {
    const id = 7400 + index;
    return {
      id,
      clinicId: 20 + index,
      clinicName: `Clínica Informe ${index + 1}`,
      patientName: `Paciente ${index + 1}`,
      studyType: "histopatologia",
      workflowStage:
        A03_ADMIN_REPORT_STAGES[index % A03_ADMIN_REPORT_STAGES.length],
      specialStainRequested: index % 4 === 0,
      fileName: index % 2 === 0 ? `informe-${id}.pdf` : null,
      uploadDate: "2026-06-10T10:00:00.000Z",
      createdAt: "2026-06-09T10:00:00.000Z",
      workflowUpdatedAt: "2026-06-11T10:00:00.000Z",
    };
  },
);

const A03_ADMIN_TOKENS = Array.from(
  { length: A03_ADMIN_DATASET_SIZE },
  (_, index) => ({
    id: 9300 + index,
    clinicId: 30 + index,
    reportId: index % 3 === 0 ? 7400 + index : null,
    tokenLast4: String(5100 + index),
    tutorLastName: ["Gómez", "Pérez", "Luna"][index % 3],
    petName: ["Mora", "Simón", "Lola", "Bruno", "Kira", "Toby", "Nina", "Rocco", "Uma"][
      index % 9
    ],
    petAge: `${2 + index} años`,
    petBreed: index % 2 === 0 ? "Mestizo" : "Labrador",
    petSex: index % 2 === 0 ? "Hembra" : "Macho",
    petSpecies: index % 2 === 0 ? "Caninos" : "Felinos",
    sampleLocation: "Piel",
    sampleEvolution: `${3 + index} semanas`,
    detailsLesion: "Lesión nodular para evaluación anatomopatológica.",
    extractionDate: "2026-06-10T10:00:00.000Z",
    shippingDate: "2026-06-11T10:00:00.000Z",
    isActive: index !== 7,
    lastLoginAt: index % 2 === 0 ? "2026-06-17T16:20:00.000Z" : null,
    createdAt: "2026-06-12T09:15:00.000Z",
    updatedAt: "2026-06-17T16:20:00.000Z",
    createdByAdminId: 41,
    createdByClinicUserId: null,
    hasLinkedReport: index % 3 === 0,
  }),
);

// PR-R06: audit is RF debounced (high-volume, no over-fetch superset), so the
// mobile adaptive list can request a limit up to ADMIN_AUDIT_LIMIT_CAP (32).
// The base 11 hand-authored entries are cycled to reach the fixture's
// declared unfiltered total (47) so any adaptive offset/limit within that
// range slices real rows instead of running off the end of the array.
const AUDIT_EVENTS_TOTAL = 47;

const AUDIT_EVENTS_BASE = [
  {
    event: "auth.admin.login.succeeded",
    action: "Inicio de sesión administrativo",
    entity: "admin_user",
    entityId: 41,
    actorType: "admin_user",
    actorAdminUserId: 41,
    metadata: { surface: "admin_dashboard", result: "success" },
  },
  {
    event: "clinic_user.role.changed",
    action: "Rol de clínica actualizado",
    entity: "clinic_user",
    entityId: 202,
    actorType: "admin_user",
    actorAdminUserId: 41,
    targetClinicUserId: 202,
    clinicId: 12,
    metadata: {
      username: "owner_palermo",
      clinicName: "Clínica Palermo Norte",
      previousRole: "clinic_staff",
      newRole: "clinic_owner",
    },
  },
  {
    event: "report.uploaded",
    action: "Informe cargado",
    entity: "report",
    entityId: 7302,
    actorType: "admin_user",
    actorAdminUserId: 41,
    clinicId: 12,
    reportId: 7302,
    metadata: { studyType: "Histopatología", patient: "Mora" },
  },
  {
    event: "study_tracking.notification.created",
    action: "Notificación de seguimiento creada",
    entity: "study_tracking_case",
    entityId: 8804,
    actorType: "system",
    metadata: { channel: "portal", stage: "evaluation" },
  },
  {
    event: "report.workflow_stage.changed",
    action: "Etapa de informe actualizada",
    entity: "report",
    entityId: 7305,
    actorType: "admin_user",
    actorAdminUserId: 42,
    clinicId: 15,
    reportId: 7305,
    metadata: { previousStage: "processing", newStage: "evaluation" },
  },
  {
    event: "report_access_token.created",
    action: "Token particular creado",
    entity: "report_access_token",
    entityId: 9106,
    actorType: "admin_user",
    actorAdminUserId: 41,
    clinicId: 16,
    targetReportAccessTokenId: 9106,
    metadata: { petName: "Simón", linkedReport: true },
  },
  {
    event: "clinic.updated",
    action: "Datos de clínica actualizados",
    entity: "clinic",
    entityId: 17,
    actorType: "admin_user",
    actorAdminUserId: 42,
    clinicId: 17,
    metadata: { field: "contactPhone", result: "updated" },
  },
  {
    event: "report.special_stain.changed",
    action: "Tinción especial solicitada",
    entity: "report",
    entityId: 7308,
    actorType: "clinic_user",
    actorClinicUserId: 308,
    clinicId: 18,
    reportId: 7308,
    metadata: { requested: true, stainType: "PAS" },
  },
  {
    event: "auth.session.revoked",
    action: "Sesión revocada",
    entity: "admin_session",
    entityId: 5209,
    actorType: "admin_user",
    actorAdminUserId: 41,
    metadata: { reason: "operator_request" },
  },
  {
    event: "clinic_user.credentials.updated",
    action: "Credenciales de clínica actualizadas",
    entity: "clinic_user",
    entityId: 309,
    actorType: "clinic_user",
    actorClinicUserId: 309,
    clinicId: 18,
    metadata: { field: "password", result: "updated" },
  },
  {
    event: "study_tracking.case.updated",
    action: "Caso de seguimiento actualizado",
    entity: "study_tracking_case",
    entityId: 8805,
    actorType: "admin_user",
    actorAdminUserId: 42,
    clinicId: 15,
    metadata: { stage: "report_development" },
  },
  {
    event: "report_access_token.revoked",
    action: "Token particular revocado",
    entity: "report_access_token",
    entityId: 9107,
    actorType: "admin_user",
    actorAdminUserId: 41,
    clinicId: 16,
    targetReportAccessTokenId: 9107,
    metadata: { reason: "operator_request" },
  },
  {
    event: "report.status.changed",
    action: "Estado de informe actualizado",
    entity: "report",
    entityId: 7309,
    actorType: "clinic_user",
    actorClinicUserId: 310,
    clinicId: 12,
    reportId: 7309,
    metadata: { previousStatus: "pending", newStatus: "delivered" },
  },
];

const AUDIT_EVENTS = Array.from({ length: AUDIT_EVENTS_TOTAL }, (_, index) => ({
  id: 9900 - index,
  action: null,
  entity: null,
  entityId: null,
  actorType: null,
  actorAdminUserId: null,
  actorClinicUserId: null,
  actorReportAccessTokenId: null,
  clinicId: null,
  reportId: null,
  targetAdminUserId: null,
  targetClinicUserId: null,
  targetReportAccessTokenId: null,
  requestId: null,
  requestMethod: "GET",
  requestPath: "/api/admin/e2e-fixture",
  ipAddress: null,
  userAgent: null,
  metadata: null,
  createdAt: new Date(Date.UTC(2026, 5, 18, 14 - index, 30)).toISOString(),
  ...AUDIT_EVENTS_BASE[index % AUDIT_EVENTS_BASE.length],
}));

const TOKENS = Array.from({ length: 9 }, (_, index) => ({
  id: 9101 + index,
  clinicId: 12 + index,
  reportId: index % 3 === 0 ? 7301 + index : null,
  tokenLast4: String(4201 + index),
  tutorLastName: ["Gómez", "Pérez", "Luna"][index % 3],
  petName: ["Mora", "Simón", "Lola", "Bruno", "Kira", "Toby", "Nina", "Rocco", "Uma"][index],
  petAge: `${2 + index} años`,
  petBreed: index % 2 === 0 ? "Mestizo" : "Labrador",
  petSex: index % 2 === 0 ? "female" : "male",
  petSpecies: index % 2 === 0 ? "canine" : "feline",
  sampleLocation: "Piel",
  sampleEvolution: `${3 + index} semanas`,
  detailsLesion: "Lesión nodular para evaluación anatomopatológica.",
  extractionDate: "2026-06-10T10:00:00.000Z",
  shippingDate: "2026-06-11T10:00:00.000Z",
  isActive: index !== 7,
  lastLoginAt: index % 2 === 0 ? "2026-06-17T16:20:00.000Z" : null,
  createdAt: "2026-06-12T09:15:00.000Z",
  updatedAt: "2026-06-17T16:20:00.000Z",
  createdByAdminId: 41,
  createdByClinicUserId: null,
  hasLinkedReport: index % 3 === 0,
}));

const SHORT_ADMIN_TOKENS = TOKENS.slice(0, 6);
const ADMIN_TOKENS_TOOLBAR_TOKENS = A03_ADMIN_TOKENS.map((token, index) => ({
  ...token,
  clinicId: index === 0 ? 12 : token.clinicId,
  petName: `A03PET${String(index).padStart(4, "0")}`,
}));

const ADMIN_TOKENS_CLINIC_USERS = [
  {
    userType: "clinic",
    userId: 601,
    username: "clinica.doce",
    role: "clinic_owner",
    status: "active",
    clinicId: 12,
    clinicName: "Clínica Doce",
    clinicLocality: "Buenos Aires",
    createdAt: "2026-05-01T10:00:00.000Z",
    updatedAt: "2026-05-01T10:00:00.000Z",
  },
  {
    userType: "clinic",
    userId: 501,
    username: "clinica.norte",
    role: "clinic_owner",
    status: "active",
    clinicId: 77,
    clinicName: "Clínica Norte",
    clinicLocality: "Rosario",
    createdAt: "2026-05-01T10:00:00.000Z",
    updatedAt: "2026-05-01T10:00:00.000Z",
  },
];

const REPORT_STAGES = [
  "sample_received",
  "processing",
  "evaluation",
  "report_development",
  "delivered",
];

const REPORTS = Array.from({ length: 9 }, (_, index) => ({
  id: 7301 + index,
  clinicId: 12 + index,
  clinicName: `Clínica E2E ${String(index + 1).padStart(2, "0")}`,
  patientName: ["Mora", "Simón", "Lola", "Bruno", "Kira", "Toby", "Nina", "Rocco", "Uma"][index],
  fileName: `informe-e2e-${7301 + index}.pdf`,
  studyType: index % 2 === 0 ? "histopatologia" : "citologia",
  uploadDate: `2026-06-${String(17 - index).padStart(2, "0")}T12:00:00.000Z`,
  createdAt: "2026-06-08T09:00:00.000Z",
  workflowStage: REPORT_STAGES[index % REPORT_STAGES.length],
  specialStainRequested: index === 2 || index === 6,
  specialStainAt: index === 2 || index === 6 ? "2026-06-17T10:00:00.000Z" : null,
  workflowUpdatedAt: "2026-06-18T11:00:00.000Z",
}));

const ADMIN_USERS_TARGET_TOTAL = 5000;
const ADMIN_USER_STATUSES = ["active", "inactive", "locked"];
const ADMIN_USER_LOCALITIES = [
  "CABA",
  "Buenos Aires",
  "Córdoba",
  "Rosario",
  "Mendoza",
];

const LEGACY_USERS = Array.from({ length: 9 }, (_, index) =>
  index === 0
    ? {
        userType: "admin",
        userId: 41,
        username: "admin_operaciones",
        role: "admin",
        status: "active",
        clinicId: null,
        clinicName: null,
        createdAt: "2025-11-10T10:00:00.000Z",
        updatedAt: "2026-06-18T09:00:00.000Z",
      }
    : {
        userType: "clinic",
        userId: 200 + index,
        username: `usuario_clinica_${String(index).padStart(2, "0")}`,
        role: index % 2 === 0 ? "clinic_owner" : "clinic_staff",
        status: ADMIN_USER_STATUSES[(index - 1) % ADMIN_USER_STATUSES.length],
        clinicId: 11 + index,
        clinicName: `Clínica E2E ${String(index).padStart(2, "0")}`,
        clinicLocality: index % 2 === 0 ? "CABA" : "Buenos Aires",
        createdAt: "2026-01-15T10:00:00.000Z",
        updatedAt: "2026-06-17T15:30:00.000Z",
      },
);

function createSyntheticAdminUser(index) {
  const createdAt = isoDaysBefore("2026-06-18T10:00:00.000Z", index % 365, 10);
  const updatedAt = isoDaysBefore("2026-06-18T15:30:00.000Z", index % 90, 15);

  return {
    userType: "admin",
    userId: 10_000 + index,
    username: `admin_fixture_${String(index).padStart(4, "0")}`,
    role: "admin",
    status: ADMIN_USER_STATUSES[index % ADMIN_USER_STATUSES.length],
    clinicId: null,
    clinicName: null,
    createdAt,
    updatedAt,
  };
}

function createSyntheticClinicUser(index) {
  const clinicId = 20_000 + index;
  const createdAt = isoDaysBefore("2026-06-18T10:00:00.000Z", index % 365, 10);
  const updatedAt = isoDaysBefore("2026-06-18T15:30:00.000Z", index % 90, 15);

  return {
    userType: "clinic",
    userId: 30_000 + index,
    username: `usuario_clinica_fixture_${String(index).padStart(4, "0")}`,
    role: index % 2 === 0 ? "clinic_owner" : "clinic_staff",
    status: ADMIN_USER_STATUSES[index % ADMIN_USER_STATUSES.length],
    clinicId,
    clinicName: `Clínica Fixture ${String(index).padStart(4, "0")}`,
    clinicLocality: ADMIN_USER_LOCALITIES[index % ADMIN_USER_LOCALITIES.length],
    createdAt,
    updatedAt,
  };
}

const SYNTHETIC_ADMIN_USERS = Array.from({ length: 249 }, (_, index) =>
  createSyntheticAdminUser(index + 1),
);

const SYNTHETIC_CLINIC_USERS = Array.from(
  {
    length:
      ADMIN_USERS_TARGET_TOTAL -
      LEGACY_USERS.length -
      SYNTHETIC_ADMIN_USERS.length,
  },
  (_, index) => createSyntheticClinicUser(index + 1),
);

const USERS = [
  ...LEGACY_USERS,
  ...SYNTHETIC_ADMIN_USERS,
  ...SYNTHETIC_CLINIC_USERS,
];

function readAdminUsersPagination(url, total) {
  const rawLimit = Number(url.searchParams.get("limit"));
  const rawOffset = Number(url.searchParams.get("offset"));
  const hasLimit = url.searchParams.has("limit");
  const limit =
    hasLimit && Number.isInteger(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, 100)
      : Math.min(total, 9);
  const offset =
    Number.isInteger(rawOffset) && rawOffset > 0 ? rawOffset : 0;

  return { limit, offset };
}

function includesAdminUserText(value, query) {
  return String(value ?? "").toLowerCase().includes(query);
}

// CAP-A1 (5000-user dataset) is opt-in via ?dataset=high-volume. Requests
// without it — i.e. the real AdminUsersRolesReadOnlyCard component, whose
// adaptive server-page-size can exceed 9 on tall viewports — keep resolving
// against the 9-user LEGACY_USERS pool, preserving the pre-CAP-A1 no-scroll
// contract (`expectNinePopulatedRows`) that relies on the dataset itself
// capping the response at 9 rows regardless of the requested limit.
function isHighVolumeAdminUsersRequest(url) {
  return url.searchParams.get("dataset") === "high-volume";
}

function adminUsersPool(url) {
  const dataset = url.searchParams.get("dataset");
  if (isHighVolumeAdminUsersRequest(url)) return USERS;
  if (dataset === "admin-tokens-clinics") return ADMIN_TOKENS_CLINIC_USERS;
  return LEGACY_USERS;
}

function filterAdminUsers(url) {
  const query = (url.searchParams.get("search") ?? "").trim().toLowerCase();
  const userType = url.searchParams.get("userType")?.trim() ?? "";
  const role = url.searchParams.get("role")?.trim() ?? "";
  const pool = adminUsersPool(url);

  return pool.filter((user) => {
    const matchesQuery =
      !query ||
      includesAdminUserText(user.userId, query) ||
      includesAdminUserText(user.username, query) ||
      includesAdminUserText(user.role, query) ||
      includesAdminUserText(user.status, query) ||
      includesAdminUserText(user.clinicId, query) ||
      includesAdminUserText(user.clinicName, query) ||
      includesAdminUserText(user.clinicLocality, query);
    const matchesUserType = !userType || user.userType === userType;
    const matchesRole = !role || user.role === role;
    return matchesQuery && matchesUserType && matchesRole;
  });
}

function countAdminUsersByType(users) {
  return users.reduce(
    (totals, user) => {
      if (user.userType === "admin") {
        totals.adminUsers += 1;
      } else {
        totals.clinicUsers += 1;
      }

      return totals;
    },
    { adminUsers: 0, clinicUsers: 0 },
  );
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(body));
}

function readClinicReportsPagination(url, total) {
  const rawLimit = Number(url.searchParams.get("limit"));
  const rawOffset = Number(url.searchParams.get("offset"));
  const hasLimit = url.searchParams.has("limit");
  const limit =
    hasLimit && Number.isInteger(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, 100)
      : total;
  const offset =
    Number.isInteger(rawOffset) && rawOffset > 0 ? rawOffset : 0;

  return { limit, offset };
}

function paginateClinicReports(reports, url) {
  const total = reports.length;
  const { limit, offset } = readClinicReportsPagination(url, total);
  const totalPages = limit > 0 ? Math.ceil(total / limit) : 0;

  return {
    reports: reports.slice(offset, offset + limit),
    total,
    totalPages,
    pagination: { limit, offset },
  };
}

function includesClinicReportText(value, query) {
  return String(value ?? "").toLowerCase().includes(query);
}

function filterClinicReportsByStatus(url) {
  const status = url.searchParams.get("status")?.trim() ?? "";

  return CLINIC_REPORTS.filter((report) => !status || report.status === status);
}

function filterClinicReports(url) {
  const query = url.searchParams.get("query")?.trim().toLowerCase() ?? "";
  const studyType =
    url.searchParams.get("studyType")?.trim().toLowerCase() ?? "";

  return filterClinicReportsByStatus(url).filter((report) => {
    const matchesQuery =
      !query ||
      includesClinicReportText(report.id, query) ||
      includesClinicReportText(report.patientName, query) ||
      includesClinicReportText(report.studyType, query) ||
      includesClinicReportText(report.status, query) ||
      includesClinicReportText(report.clinicName, query);
    const matchesStudyType =
      !studyType || includesClinicReportText(report.studyType, studyType);

    return matchesQuery && matchesStudyType;
  });
}

function hasPopulatedAdminSession(request) {
  return (request.headers.cookie ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .includes(`admin_session_id=${POPULATED_ADMIN_SESSION}`);
}

function hasPopulatedClinicSession(request) {
  return (request.headers.cookie ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .includes(`app_session_id=${POPULATED_CLINIC_SESSION}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// E2E-GLOBAL-03 · Simulated auth boundary (additive, test-only, opt-in).
//
// LIMPIEZA E2E P0-1/R-01: before this block, every cookie value other than the
// two POPULATED_* literals above fell through to the SAME 404 ("E2E populated
// session required"), so the fixture could not distinguish "no session" from
// "invalid session" from "expired session" from "wrong role" — it never
// emitted 401 or 403. BOUNDARY_SESSIONS below is the explicit
// value -> { role, expiresAt } model LIMPIEZA E2E asks for, strictly for the
// new boundary specs under frontend/e2e/platform/auth/. None of these cookie
// values or the /api/e2e/session-boundary path are ever sent by an existing
// catalog consumer, so every one of the 23 specs that declare
// fixture: "admin-populated-api-server" keeps receiving byte-identical
// responses. This still models the fixture's SIMULATED identity, not the
// real Fastify session store (server/**), which this phase does not start;
// closing the authoritative boundary is E2E-GLOBAL-03B.
//
// Expiry is evaluated against BOUNDARY_NOW, a fixed synthetic instant (not
// Date.now()) so "expired" is a deterministic property of the fixed dataset
// below, never a function of wall-clock time or how long a run takes.
// expiresAt === null means "never expires"; otherwise it is compared once,
// by simple ISO ordering, against BOUNDARY_NOW.
// ─────────────────────────────────────────────────────────────────────────────
const BOUNDARY_NOW = Date.parse("2026-06-18T12:00:00.000Z");
const BOUNDARY_ADMIN_SESSION = "e2e_boundary_admin_session";
const BOUNDARY_CLINIC_SESSION = "e2e_boundary_clinic_session";
const BOUNDARY_EXPIRED_CLINIC_SESSION = "e2e_boundary_expired_clinic_session";

const BOUNDARY_SESSIONS = new Map([
  [BOUNDARY_ADMIN_SESSION, { role: "admin", expiresAt: null }],
  [BOUNDARY_CLINIC_SESSION, { role: "clinic", expiresAt: null }],
  [
    BOUNDARY_EXPIRED_CLINIC_SESSION,
    { role: "clinic", expiresAt: "2026-06-17T12:00:00.000Z" },
  ],
]);

// Every path getDashboardStats() loads concurrently via Promise.all
// (getReports, getLogisticsFieldVisits, getRoutePlans): all three must reject
// with 401 so the boundary spec never races a 401 against an unrelated 404.
const BOUNDARY_PROTECTED_CLINIC_PATHS = new Set([
  "/api/reports",
  "/api/logistics/field-visits",
  "/api/logistics/route-plans",
]);

function readCookieValue(request, name) {
  const match = (request.headers.cookie ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${name}=`));

  return match ? match.slice(name.length + 1) : null;
}

function isBoundarySessionExpired(record) {
  return record.expiresAt !== null && Date.parse(record.expiresAt) <= BOUNDARY_NOW;
}

/**
 * Resolves the E2E-GLOBAL-03 boundary identity from either session cookie
 * against the value -> { role, expiresAt } table above. Absent, unrecognized
 * and expired values are all unauthenticated (401); `expired` distinguishes
 * the third case for callers that want to assert on it specifically.
 *
 * The cookie NAME binds an expected role, not just the cookie VALUE: a
 * BOUNDARY_SESSIONS value only authenticates when it arrives under the
 * cookie name matching its own role (admin_session_id -> role "admin",
 * app_session_id -> role "clinic"). Without this check, a value from one
 * role's table entry sent under the other cookie name (e.g.
 * app_session_id=e2e_boundary_admin_session) would resolve as that value's
 * role regardless of which cookie carried it — a cross-cookie role mismatch
 * that a real session store would never accept.
 */
function resolveBoundaryIdentity(request) {
  const adminValue = readCookieValue(request, "admin_session_id");
  const clinicValue = readCookieValue(request, "app_session_id");

  const candidate = adminValue
    ? { value: adminValue, expectedRole: "admin" }
    : clinicValue
      ? { value: clinicValue, expectedRole: "clinic" }
      : null;

  if (!candidate) {
    return { authenticated: false, expired: false };
  }

  const record = BOUNDARY_SESSIONS.get(candidate.value);
  if (!record || record.role !== candidate.expectedRole) {
    return { authenticated: false, expired: false };
  }

  if (isBoundarySessionExpired(record)) {
    return { authenticated: false, expired: true, role: record.role };
  }

  return { authenticated: true, expired: false, role: record.role };
}

/**
 * Narrow, additive check used only to gate the real clinic data-loading paths
 * (BOUNDARY_PROTECTED_CLINIC_PATHS): true only for the exact recognized-but-
 * expired clinic session, derived from the same BOUNDARY_SESSIONS table.
 */
function hasExpiredClinicSession(request) {
  const value = readCookieValue(request, "app_session_id");
  if (!value) {
    return false;
  }

  const record = BOUNDARY_SESSIONS.get(value);
  return Boolean(record) && record.role === "clinic" && isBoundarySessionExpired(record);
}

/**
 * A03 opt-in gate. Deliberately conjunctive: the auxiliary cookie ALONE never
 * activates the dataset, so an unauthenticated or non-populated caller can
 * never reach it, and the historical path stays byte-identical for every
 * request that does not carry the exact cookie value.
 */
function hasA03AdaptiveDataset(request) {
  if (!hasPopulatedClinicSession(request)) {
    return false;
  }

  return (request.headers.cookie ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .includes(`${A03_ADAPTIVE_COOKIE_NAME}=${A03_ADAPTIVE_COOKIE_VALUE}`);
}

function hasA03AdaptiveAdminDataset(request) {
  return (
    hasPopulatedAdminSession(request) &&
    (request.headers.cookie ?? "")
      .split(";")
      .map((cookie) => cookie.trim())
      .includes(`${A03_ADAPTIVE_COOKIE_NAME}=${A03_ADAPTIVE_COOKIE_VALUE}`)
  );
}

function hasShortAdminTokensDataset(request) {
  return (
    hasPopulatedAdminSession(request) &&
    readCookieValue(request, ADMIN_TOKENS_DATASET_COOKIE_NAME) ===
      ADMIN_TOKENS_SHORT_DATASET_COOKIE_VALUE
  );
}

function hasToolbarAdminTokensDataset(request) {
  return (
    hasPopulatedAdminSession(request) &&
    readCookieValue(request, ADMIN_TOKENS_DATASET_COOKIE_NAME) ===
      ADMIN_TOKENS_TOOLBAR_DATASET_COOKIE_VALUE
  );
}

function hasLongTextCookie(request) {
  return (request.headers.cookie ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .includes(`${LONG_TEXT_COOKIE_NAME}=${LONG_TEXT_COOKIE_VALUE}`);
}

/**
 * PR-TRUNC opt-in gates. Conjunctive exactly like {@link hasA03AdaptiveDataset}:
 * the auxiliary cookie ALONE never activates the long-text dataset; each gate
 * also requires the populated session of the role that owns its routes.
 */
function hasLongTextDataset(request) {
  return hasPopulatedClinicSession(request) && hasLongTextCookie(request);
}

function hasAdminLongTextDataset(request) {
  return hasPopulatedAdminSession(request) && hasLongTextCookie(request);
}

function hasVisualStressCookie(request) {
  return (
    readCookieValue(request, VISUAL_STRESS_COOKIE_NAME) ===
    VISUAL_STRESS_COOKIE_VALUE
  );
}

function hasAdminVisualStressDataset(request) {
  return hasPopulatedAdminSession(request) && hasVisualStressCookie(request);
}

/**
 * Admin counterpart of {@link withLongClinicReportText}: under the admin gate,
 * the FIRST record of a page matching `isTarget` takes the long synthetic
 * values and keeps every other field. Without the gate the page is returned
 * untouched, so the default payload stays byte-identical.
 */
function withAdminLongText(request, records, longText, isTarget = () => true) {
  const target = hasAdminLongTextDataset(request) ? records.findIndex(isTarget) : -1;

  if (target === -1) {
    return records;
  }

  return records.map((record, index) =>
    index === target ? { ...record, ...longText } : record,
  );
}

/**
 * Rewrites the FIRST report of a page with the long synthetic values. Only the
 * first item changes, so row count, pagination totals and every adaptive
 * capacity the A03 baseline measures stay exactly as they are: this dataset
 * makes text long, never longer lists.
 */
function withLongClinicReportText(page) {
  if (!Array.isArray(page.reports) || page.reports.length === 0) {
    return page;
  }

  const [first, ...rest] = page.reports;

  return {
    ...page,
    reports: [
      {
        ...first,
        patientName: LONG_TEXT_CLINIC_REPORT.patientName,
        studyType: LONG_TEXT_CLINIC_REPORT.studyType,
        clinicName: LONG_TEXT_CLINIC_REPORT.clinicName,
        fileName: LONG_TEXT_CLINIC_REPORT.fileName,
        hasFile: true,
      },
      ...rest,
    ],
  };
}

/**
 * Pagination semantics of the A03 datasets, mirroring what the real logistics
 * endpoints do (`server/routes/logistics-field-visits.fastify.ts`:
 * `parsePositiveInt(request.query.limit, 50, 100)`):
 *
 * - no `limit` and no `offset` → the FULL dataset, so `client-slice` consumers
 *   page over a set wide enough to hold a complete second page;
 * - `limit` present → positive integer, capped at `maxLimit` (never above 100);
 *   a non-integer or non-positive value falls back to `defaultLimit`, it is not
 *   silently coerced into whatever the caller sent;
 * - `offset` present → non-negative integer; anything else normalizes to 0;
 * - the slice is exactly `slice(offset, offset + limit)`, and the response
 *   shape is unchanged (no `total`, which the runtime endpoints do not expose).
 */
function sliceA03Dataset(url, items, defaultLimit, maxLimit) {
  const hasLimit = url.searchParams.has("limit");
  const hasOffset = url.searchParams.has("offset");

  if (!hasLimit && !hasOffset) {
    return items;
  }

  const rawLimit = Number(url.searchParams.get("limit"));
  const limit =
    hasLimit && Number.isInteger(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, maxLimit)
      : defaultLimit;

  const rawOffset = Number(url.searchParams.get("offset"));
  const offset =
    hasOffset && Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

  return items.slice(offset, offset + limit);
}

function auditSnapshot(url) {
  const event = url.searchParams.get("event");
  const limit = Number(url.searchParams.get("limit") ?? 9);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const filteredItems = event
    ? AUDIT_EVENTS.filter((entry) => entry.event === event)
    : AUDIT_EVENTS;
  const total = event === "clinic_user.role.changed"
    ? 6
    : event === "study_tracking.notification.created"
      ? 4
      : AUDIT_EVENTS_TOTAL;

  return {
    success: true,
    count: Math.min(filteredItems.length, limit),
    items: filteredItems.slice(offset, offset + limit),
    pagination: { limit, offset, total },
    filters: event ? { event } : {},
  };
}

function handlePopulatedRequest(request, response, url) {
  const reportPreviewMatch = url.pathname.match(/^\/api\/admin\/reports\/(\d+)\/preview-url$/);
  if (request.method === "GET" && reportPreviewMatch && url.searchParams.get("viewer") === "1") {
    if (readCookieValue(request, "e2e_c17_unverifiable") === "1") {
      sendJson(response, 422, { success: false, error: "Documento no verificable para visualizacion" });
      return;
    }
    const reportId = Number(reportPreviewMatch[1]);
    const report = [...REPORTS, ...A03_ADMIN_REPORTS].find((item) => item.id === reportId);
    if (!report) { sendJson(response, 404, { success: false, error: "Informe no encontrado" }); return; }
    response.setHeader("Cache-Control", "no-store");
    sendJson(response, 200, {
      success: true,
      previewUrl: `https://example.supabase.co/storage/v1/object/sign/e2e-${reportId}?token=synthetic`,
      mimeType: readCookieValue(request, "e2e_c17_pdf") === "1" ? "application/pdf" : "image/png",
      trustedOrigin: "https://example.supabase.co",
      expiresInSeconds: 60,
    });
    return;
  }
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "Method not allowed in E2E fixture" });
    return;
  }

  if (url.pathname === "/api/admin/audit-log") {
    sendJson(response, 200, auditSnapshot(url));
    return;
  }

  if (url.pathname === "/api/admin/study-tracking/notifications") {
    const limit = Number(url.searchParams.get("limit") ?? 20);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    if (
      hasPopulatedAdminSession(request) &&
      readCookieValue(request, "e2e_admin_notification_dataset") === "1"
    ) {
      sendJson(response, 200, {
        success: true,
        count: 1,
        notifications: [
          {
            id: 9001,
            studyTrackingCaseId: 0,
            clinicId: 1,
            reportId: null,
            particularTokenId: null,
            type: "audit",
            title: "Evento de auditoría",
            message: "Sintético",
            isRead: true,
            readAt: "2026-01-01T00:00:00.000Z",
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        pagination: { limit, offset },
      });
      return;
    }
    sendJson(response, 200, {
      success: true,
      count: hasAdminVisualStressDataset(request) ? 6 : 0,
      notifications: [],
      pagination: hasAdminVisualStressDataset(request)
        ? { limit, offset, total: 6 }
        : { limit, offset },
    });
    return;
  }

  if (url.pathname === "/api/admin/system/health") {
    sendJson(response, 200, {
      success: true,
      status: "ok",
      version: "2.1.0-e2e",
      checkedBy: { adminUserId: 41, username: "admin_operaciones" },
      services: {
        database: "up",
        storage: "configured",
        email_transport: "gmail_api",
        gmail_api: "configured",
        smtp: "not_configured",
        contact_email: "configured",
        contact_email_recipients: ["qa-fixture@example.test"],
        contact_to_configured: true,
        smtp_from_configured: true,
        cors: "configured",
        cors_origins: ["http://127.0.0.1:3000"],
        cors_has_local_or_lan_origins: true,
        node_env: "e2e",
      },
      runtime: {
        uptimeSeconds: 172800,
        memory: {
          rssMb: 128,
          heapTotalMb: 96,
          heapUsedMb: 64,
          externalMb: 8,
          arrayBuffersMb: 2,
        },
      },
      health: { timestamp: "2026-06-18T14:30:00.000Z" },
    });
    return;
  }

  if (url.pathname === "/api/admin/particular-tokens") {
    const limit = Number(url.searchParams.get("limit") ?? 9);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const clinicIdValue = url.searchParams.get("clinicId");
    const clinicId = clinicIdValue ? Number(clinicIdValue) : null;
    const tokenDataset = hasShortAdminTokensDataset(request)
      ? SHORT_ADMIN_TOKENS
      : hasToolbarAdminTokensDataset(request)
        ? ADMIN_TOKENS_TOOLBAR_TOKENS
        : hasA03AdaptiveAdminDataset(request)
          ? A03_ADMIN_TOKENS
          : TOKENS;
    const filteredTokens = clinicId
      ? tokenDataset.filter((token) => token.clinicId === clinicId)
      : tokenDataset;
    const particularTokens = withAdminLongText(
      request,
      filteredTokens.slice(offset, offset + limit),
      LONG_TEXT_TOKEN,
    );

    sendJson(response, 200, {
      success: true,
      count: particularTokens.length,
      particularTokens,
      pagination: { limit, offset },
      filters: { clinicId },
    });
    return;
  }

  // GLOBAL-SEARCH-3A · one workflow item by report id (Fastify
  // GET /api/admin/report-workflow/:id): every admin dataset, so a deep link
  // can target a report that the loaded queue page does not hold.
  const workflowItemMatch = url.pathname.match(/^\/api\/admin\/report-workflow\/(\d+)$/);
  if (workflowItemMatch) {
    const reportId = Number(workflowItemMatch[1]);
    const report = [...REPORTS, ...A03_ADMIN_REPORTS].find((item) => item.id === reportId);
    if (!report) {
      sendJson(response, 404, { success: false, error: "Informe no encontrado" });
      return;
    }
    sendJson(response, 200, { success: true, report });
    return;
  }

  if (url.pathname === "/api/admin/report-workflow") {
    if (hasPopulatedAdminSession(request) && readCookieValue(request, C17_REPORT_ERROR_COOKIE_NAME) === "1") {
      sendJson(response, 503, { error: "synthetic unavailable" });
      return;
    }
    const limit = Number(url.searchParams.get("limit") ?? 9);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const reportDataset = hasA03AdaptiveAdminDataset(request)
      ? A03_ADMIN_REPORTS
      : REPORTS;
    sendJson(response, 200, {
      success: true,
      reports: withAdminLongText(
        request,
        reportDataset.slice(offset, offset + limit),
        LONG_TEXT_CLINIC_REPORT,
      ),
      pagination: {
        limit,
        offset,
        hasMore: offset + limit < reportDataset.length,
      },
    });
    return;
  }

  if (url.pathname === "/api/admin/users-roles") {
    const filteredUsers = filterAdminUsers(url);
    const total = filteredUsers.length;
    const { limit, offset } = readAdminUsersPagination(url, total);
    const totalPages = limit > 0 ? Math.ceil(total / limit) : 0;

    sendJson(response, 200, {
      success: true,
      // Admin users carry no clinic, so the long clinic user is the page's
      // first clinic user.
      users: withAdminLongText(
        request,
        filteredUsers.slice(offset, offset + limit),
        LONG_TEXT_USER_ROLE,
        (user) => user.userType === "clinic",
      ).map((user) => ({ ...user, disabledAt: null, disabledReasonCode: null })),
      total,
      limit,
      offset,
      totals: countAdminUsersByType(filteredUsers),
      checkedBy: { adminUserId: 41, username: "admin_operaciones" },
    });
    return;
  }

  sendJson(response, 404, { error: "E2E fixture route not found" });
}

const PUBLIC_PROFESSIONAL = {
  clinicId: 123,
  displayName: "Clínica Pública E2E",
  avatarUrl: null,
  specialtyText: "Histopatología",
  servicesText: "Biopsias",
  email: "public-profile@example.com",
  phone: "3411234567",
  publicAddress: "Dirección pública E2E 123",
  mapLink: "https://example.com/map",
  locality: "ROSARIO",
  country: "AR",
  aboutText: "Perfil público controlado para validación E2E.",
  attention: {
    province: "Santa Fe",
    openingHours: [
      { day: 1, open: "08:00", close: "12:00" },
      { day: 1, open: "16:00", close: "20:00" },
    ],
    handlesEmergencies: true,
    isOpen24h: true,
    emergencyPhone: "341 555 0000",
    staff: [{ name: "Ana Prueba", specialty: "Cardiología" }],
  },
  updatedAt: "2026-09-19T00:00:00.000Z",
  relevance: { rank: 0.4, similarity: 0.3, score: 0.7 },
  profileQualityScore: 0.9,
};

// Served only by id: the listings keep their clinics.
const PUBLIC_PROFESSIONAL_WITH_PHOTO = {
  ...PUBLIC_PROFESSIONAL,
  clinicId: 150,
  avatarUrl: "https://example.supabase.co/storage/v1/object/sign/e2e-photo?token=synthetic",
};

// Around the Obelisco, in an order the page has to correct with the exact position.
const MANY_PROFESSIONALS = Array.from({ length: 25 }, (_, index) => ({
  ...PUBLIC_PROFESSIONAL,
  clinicId: 200 + index,
  displayName: `Veterinaria ${index + 1} E2E`,
}));

const PUBLIC_DIRECTORY = {
  success: true,
  cities: [
    { slug: "rosario-santa-fe", name: "ROSARIO", province: "Santa Fe", count: 1 },
    { slug: "villa-maria-cordoba", name: "Villa María", province: "Córdoba", count: 1 },
  ],
  clinics: [
    { clinicId: 123, citySlug: "rosario-santa-fe", updatedAt: "2026-09-19T00:00:00.000Z" },
    { clinicId: 124, citySlug: "villa-maria-cordoba", updatedAt: "2026-09-20T00:00:00.000Z" },
  ],
};

const NEARBY_PROFESSIONALS = [
  { ...PUBLIC_PROFESSIONAL, clinicId: 124, displayName: "Veterinaria Lejana E2E", mapPoint: { lat: -34.63, lng: -58.381592 } },
  { ...PUBLIC_PROFESSIONAL, displayName: "Veterinaria Cercana E2E", mapPoint: { lat: -34.605, lng: -58.381592 } },
];

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://${HOST}:${PORT}`);

  if (url.pathname === "/__e2e/health") {
    sendJson(response, 200, { ok: true });
    return;
  }

  // Public, unauthenticated — mirrors server/routes/app-version.fastify.ts so
  // AppVersionGate's production-only check (frontend/src/components/app-version/AppVersionGate.tsx)
  // resolves instead of 404ing under `next start`. forceUpdate stays false so
  // E2E never sees the update-required overlay.
  if (url.pathname === "/api/app-version") {
    response.writeHead(200, {
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
      "Content-Type": "application/json; charset=utf-8",
    });
    response.end(
      JSON.stringify({
        success: true,
        appVersion: "e2e-app-version",
        clientMinVersion: "e2e-app-version",
        forceUpdate: false,
        displayVersion: "Portal VETNEB v2.1.0",
      }),
    );
    return;
  }

  // E2E-GLOBAL-03 · dedicated, additive boundary probe. Mirrors no production
  // endpoint — it exists only to prove the fixture CAN emit 401 (absent,
  // unrecognized or expired session) and 403 (recognized, non-expired
  // session, insufficient role) deterministically. See the BOUNDARY_* block
  // above hasPopulatedClinicSession.
  if (url.pathname === "/api/e2e/session-boundary") {
    const identity = resolveBoundaryIdentity(request);

    if (!identity.authenticated) {
      sendJson(response, 401, {
        error: identity.expired
          ? "Unauthorized: session expired"
          : "Unauthorized: missing or unrecognized session",
      });
      return;
    }

    if (identity.role !== "admin") {
      sendJson(response, 403, {
        error: "Forbidden: insufficient role",
        role: identity.role,
      });
      return;
    }

    sendJson(response, 200, { ok: true, role: identity.role });
    return;
  }

  // E2E-GLOBAL-03 · additive opt-in: only the exact recognized-but-expired
  // BOUNDARY_EXPIRED_CLINIC_SESSION marker reaches this branch (derived from
  // the same BOUNDARY_SESSIONS table as /api/e2e/session-boundary above), so
  // every existing consumer's cookie values fall through unchanged to the
  // checks below. This is LIMPIEZA E2E's case (c): a session that stops being
  // valid mid-navigation, on the real paths the clinic dashboard loads.
  if (
    hasExpiredClinicSession(request) &&
    BOUNDARY_PROTECTED_CLINIC_PATHS.has(url.pathname)
  ) {
    sendJson(response, 401, { error: "Unauthorized: session expired" });
    return;
  }

  if (hasPopulatedClinicSession(request) && url.pathname === "/api/reports") {
    const reports = url.searchParams.has("status")
      ? filterClinicReportsByStatus(url)
      : CLINIC_REPORTS;
    const page = paginateClinicReports(reports, url);
    sendJson(
      response,
      200,
      hasLongTextDataset(request) ? withLongClinicReportText(page) : page,
    );
    return;
  }

  // GLOBAL-SEARCH-3A · one report of the session's clinic by id (Fastify
  // GET /api/reports/:reportId). Read by the Informes server component, so
  // page.route cannot serve it. Ids outside the clinic dataset are the same 404.
  const clinicReportMatch = url.pathname.match(/^\/api\/reports\/(\d+)$/);
  if (hasPopulatedClinicSession(request) && clinicReportMatch) {
    const reportId = Number(clinicReportMatch[1]);
    const report = CLINIC_REPORTS.find((item) => item.id === reportId);
    if (!report) {
      sendJson(response, 404, { success: false, error: "Informe no encontrado" });
      return;
    }
    sendJson(response, 200, { success: true, report });
    return;
  }

  if (
    hasPopulatedClinicSession(request) &&
    url.pathname === "/api/reports/search"
  ) {
    const searchPage = paginateClinicReports(filterClinicReports(url), url);
    sendJson(
      response,
      200,
      hasLongTextDataset(request)
        ? withLongClinicReportText(searchPage)
        : searchPage,
    );
    return;
  }

  // A03 branches are evaluated first and are strictly narrower than the
  // historical ones (they additionally require the auxiliary cookie), so a
  // request without it falls through to the untouched historical payload.
  if (
    hasA03AdaptiveDataset(request) &&
    url.pathname === "/api/logistics/field-visits"
  ) {
    sendJson(response, 200, {
      fieldVisits: sliceA03Dataset(url, A03_FIELD_VISITS, 50, 100),
    });
    return;
  }

  if (
    hasA03AdaptiveDataset(request) &&
    url.pathname === "/api/logistics/route-plans"
  ) {
    sendJson(response, 200, {
      routePlans: sliceA03Dataset(url, A03_ROUTE_PLANS, 50, 100),
    });
    return;
  }

  if (
    hasPopulatedClinicSession(request) &&
    url.pathname === "/api/logistics/field-visits"
  ) {
    sendJson(response, 200, { fieldVisits: CLINIC_FIELD_VISITS });
    return;
  }

  if (
    hasPopulatedClinicSession(request) &&
    url.pathname === "/api/logistics/route-plans"
  ) {
    sendJson(response, 200, { routePlans: CLINIC_ROUTE_PLANS });
    return;
  }

  // Cities and published clinics (Fastify GET /api/public/guide/directory), read by
  // the frontend server for the city pages and the sitemap.
  if (url.pathname === "/api/public/guide/directory") {
    sendJson(response, 200, PUBLIC_DIRECTORY);
    return;
  }

  // Anonymous counters (Fastify POST /api/public/guide/events).
  if (request.method === "POST" && url.pathname === "/api/public/guide/events") {
    sendJson(response, 200, { success: true });
    return;
  }

  // One sealed report (Fastify GET /api/public/report-seals/:code). Its digest is the
  // one of the bytes that public-trust-pages.spec.ts attaches.
  const reportSealMatch = url.pathname.match(/^\/api\/public\/report-seals\/([^/]+)$/);
  if (request.method === "GET" && reportSealMatch) {
    if (reportSealMatch[1] === "0123456789ABCDEFGHJK") {
      sendJson(response, 200, {
        success: true,
        report: {
          clinicName: "Clínica Pública E2E",
          studyType: "Histopatología",
          issuedAt: "2026-12-01T15:00:00.000Z",
          sha256: "56bdc02a04f0c2982dfa8ff01af3c2526062817adf0748a576bb4d7c10454c70",
        },
      });
      return;
    }
    sendJson(response, 404, { success: false, error: "Código no encontrado" });
    return;
  }

  // Failures reported by the pages (Fastify POST /api/public/page-errors).
  if (request.method === "POST" && url.pathname === "/api/public/page-errors") {
    sendJson(response, 202, { success: true });
    return;
  }

  // Notices of the installed app (Fastify /api/clinic/push).
  if (
    request.method === "GET" &&
    hasPopulatedClinicSession(request) &&
    url.pathname === "/api/clinic/push"
  ) {
    sendJson(response, 200, { success: true, publicKey: "clave-publica-e2e" });
    return;
  }
  if (
    request.method === "POST" &&
    hasPopulatedClinicSession(request) &&
    url.pathname === "/api/clinic/push"
  ) {
    sendJson(response, 201, { success: true });
    return;
  }
  if (
    request.method === "DELETE" &&
    hasPopulatedClinicSession(request) &&
    url.pathname === "/api/clinic/push"
  ) {
    sendJson(response, 200, { success: true });
    return;
  }

  // Public search (Fastify GET /api/public/professionals/search): nearby results
  // only in Buenos Aires, one clinic for the plain listing and for any text, 25 for
  // "Muchas" and another clinic in Villa María.
  if (url.pathname === "/api/public/professionals/search") {
    const query = url.searchParams.get("q");
    const isNearby = url.searchParams.get("lat") === "-34.60";
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const found = isNearby
      ? NEARBY_PROFESSIONALS
      : query === "Muchas"
        ? MANY_PROFESSIONALS
        : url.searchParams.has("lat")
          ? []
          : url.searchParams.get("city") === "villa-maria-cordoba"
            ? [NEARBY_PROFESSIONALS[0]]
            : [PUBLIC_PROFESSIONAL];
    const professionals = found.slice(offset, offset + 20);
    sendJson(response, 200, {
      success: true,
      count: professionals.length,
      total: found.length,
      professionals,
      filters: { query, locality: null, country: null },
      pagination: { limit: 20, offset },
    });
    return;
  }

  // Public profile by id (Fastify GET /api/public/professionals/:clinicId). The
  // page checks on the server that the profile exists, so page.route cannot
  // serve it. 500 stands for an API failure; any other id does not exist.
  const professionalMatch = url.pathname.match(/^\/api\/public\/professionals\/(\d+)$/);
  if (professionalMatch) {
    const clinicId = Number(professionalMatch[1]);
    if (clinicId === 500) {
      sendJson(response, 500, { success: false, error: "Error interno" });
      return;
    }
    const professional = [PUBLIC_PROFESSIONAL, PUBLIC_PROFESSIONAL_WITH_PHOTO, ...NEARBY_PROFESSIONALS].find(
      (candidate) => candidate.clinicId === clinicId,
    );
    if (!professional) {
      sendJson(response, 404, { success: false, error: "Perfil publico no encontrado" });
      return;
    }
    sendJson(response, 200, { success: true, professional });
    return;
  }

  const routePlanMetricsMatch = url.pathname.match(
    /^\/api\/logistics\/route-plans\/(\d+)\/metrics$/,
  );
  if (hasPopulatedClinicSession(request) && routePlanMetricsMatch) {
    const planId = Number(routePlanMetricsMatch[1]);
    const metrics = hasA03AdaptiveDataset(request)
      ? A03_ROUTE_METRICS_BY_PLAN_ID[planId]
      : CLINIC_ROUTE_METRICS_BY_PLAN_ID[planId];
    if (metrics) {
      sendJson(response, 200, { metrics });
    } else {
      sendJson(response, 404, { error: "route plan metrics not found" });
    }
    return;
  }

  if (!hasPopulatedAdminSession(request)) {
    sendJson(response, 404, { error: "E2E populated session required" });
    return;
  }

  handlePopulatedRequest(request, response, url);
});

// Node closes an idle keep-alive socket after 5s. Next's API proxy can reuse it at
// that very moment and the request dies with "socket hang up". The fixture never
// closes an idle socket; `shutdown` below closes them all.
server.keepAliveTimeout = 0;

server.listen(PORT, HOST);

// Teardown contract: the process must always exit and free port 3107, even
// with keep-alive sockets still open. `closeAllConnections` prevents
// `server.close` from waiting on idle agents, and the unref'd failsafe timer
// guarantees exit if anything else keeps the event loop alive.
let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  server.close(() => process.exit(0));
  server.closeAllConnections();

  setTimeout(() => process.exit(0), 2_000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
