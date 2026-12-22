import type { AuditEvent } from "../../../../drizzle/schema.ts";

export const DISABLE_REASON_CODES = [
  "security_incident",
  "offboarding",
  "billing",
  "requested",
  "other",
] as const;
export type DisableReasonCode = (typeof DISABLE_REASON_CODES)[number];

export type DisableTargetKind = "admin_user" | "clinic_user" | "clinic";

export type DisableTarget = {
  id: number;
  disabledAt: Date | null;
  reasonCode: string | null;
  clinicId: number | null;
  role: string | null;
};

export type AdminLockRow = {
  id: number;
  disabledAt: Date | null;
  hasActiveCredential: boolean;
};

export type AccountDisableTransaction = {
  // Bloquea a todos los admins: dos admins no pueden deshabilitarse a la vez.
  lockAdmins(): Promise<AdminLockRow[]>;
  findTarget(
    kind: DisableTargetKind,
    id: number,
  ): Promise<DisableTarget | null>;
  countOtherActiveOwners(
    clinicId: number,
    excludeClinicUserId: number,
  ): Promise<number>;
  setState(
    kind: DisableTargetKind,
    id: number,
    state: {
      disabledAt: Date | null;
      byAdminUserId: number | null;
      reasonCode: DisableReasonCode | null;
    },
  ): Promise<void>;
  revokeSessions(
    kind: DisableTargetKind,
    id: number,
    now: Date,
  ): Promise<number>;
  audit(input: {
    event: AuditEvent;
    kind: DisableTargetKind;
    targetId: number;
    clinicId: number | null;
    metadata: Record<string, unknown>;
  }): Promise<void>;
};

export type AccountDisableRepository = {
  transact<T>(
    scope: { actorAdminUserId: number; auditContext: unknown },
    fn: (tx: AccountDisableTransaction) => Promise<T>,
  ): Promise<T>;
};

export type DisableResult =
  | { status: "not_found" }
  | { status: "already_disabled" }
  | { status: "self" }
  | { status: "last_admin" }
  | { status: "disabled"; sessionsRevoked: number; lastOwner: boolean };

export type EnableResult =
  | { status: "not_found" }
  | { status: "not_disabled" }
  | { status: "credentials_reset_required" }
  | { status: "enabled" };

const EVENTS = {
  admin_user: {
    disabled: "admin_user.disabled",
    enabled: "admin_user.enabled",
  },
  clinic_user: {
    disabled: "clinic_user.disabled",
    enabled: "clinic_user.enabled",
  },
  clinic: { disabled: "clinic.disabled", enabled: "clinic.enabled" },
} as const satisfies Record<
  DisableTargetKind,
  { disabled: AuditEvent; enabled: AuditEvent }
>;

export function isDisableReasonCode(value: unknown): value is DisableReasonCode {
  return (
    typeof value === "string" &&
    (DISABLE_REASON_CODES as readonly string[]).includes(value)
  );
}

export function createAccountDisableService(deps: {
  repository: AccountDisableRepository;
  // Con MFA obligatorio, sólo cuenta como admin utilizable quien tiene un
  // autenticador activo; si no, basta con estar activo.
  mfaRequired: boolean;
}) {
  const { repository, mfaRequired } = deps;

  return {
    async disable(input: {
      kind: DisableTargetKind;
      id: number;
      reasonCode: DisableReasonCode;
      actorAdminUserId: number;
      auditContext: unknown;
      now: Date;
    }): Promise<DisableResult> {
      if (input.kind === "admin_user" && input.id === input.actorAdminUserId) {
        return { status: "self" };
      }

      return repository.transact(
        {
          actorAdminUserId: input.actorAdminUserId,
          auditContext: input.auditContext,
        },
        async (tx) => {
          const admins =
            input.kind === "admin_user" ? await tx.lockAdmins() : [];
          const target = await tx.findTarget(input.kind, input.id);

          if (!target) {
            return { status: "not_found" } as const;
          }

          if (target.disabledAt) {
            return { status: "already_disabled" } as const;
          }

          if (input.kind === "admin_user") {
            const remaining = admins.filter(
              (admin) =>
                admin.id !== input.id &&
                !admin.disabledAt &&
                (!mfaRequired || admin.hasActiveCredential),
            );

            if (remaining.length === 0) {
              return { status: "last_admin" } as const;
            }
          }

          const lastOwner =
            input.kind === "clinic_user" &&
            target.role === "clinic_owner" &&
            target.clinicId !== null &&
            (await tx.countOtherActiveOwners(target.clinicId, target.id)) === 0;

          // Estado y revocación en la misma transacción: no hay ventana en la
          // que la cuenta figure deshabilitada y conserve sesiones.
          await tx.setState(input.kind, input.id, {
            disabledAt: input.now,
            byAdminUserId: input.actorAdminUserId,
            reasonCode: input.reasonCode,
          });
          const sessionsRevoked = await tx.revokeSessions(
            input.kind,
            input.id,
            input.now,
          );

          await tx.audit({
            event: EVENTS[input.kind].disabled,
            kind: input.kind,
            targetId: input.id,
            clinicId: target.clinicId,
            metadata: {
              reasonCode: input.reasonCode,
              sessionsRevoked,
              ...(lastOwner ? { lastOwner: true } : {}),
            },
          });

          return { status: "disabled", sessionsRevoked, lastOwner } as const;
        },
      );
    },

    async enable(input: {
      kind: DisableTargetKind;
      id: number;
      actorAdminUserId: number;
      auditContext: unknown;
      now: Date;
    }): Promise<EnableResult> {
      return repository.transact(
        {
          actorAdminUserId: input.actorAdminUserId,
          auditContext: input.auditContext,
        },
        async (tx) => {
          const target = await tx.findTarget(input.kind, input.id);

          if (!target) {
            return { status: "not_found" } as const;
          }

          if (!target.disabledAt) {
            return { status: "not_disabled" } as const;
          }

          // Tras un incidente la cuenta no vuelve sola: exige reseteo de
          // credenciales y, para admins, re-enrolamiento (ADR 5.1).
          if (
            target.reasonCode === "security_incident" &&
            input.kind !== "clinic"
          ) {
            return { status: "credentials_reset_required" } as const;
          }

          await tx.setState(input.kind, input.id, {
            disabledAt: null,
            byAdminUserId: null,
            reasonCode: null,
          });
          // Un login en carrera con la deshabilitación puede haber creado una
          // sesión después de revocar: no debe revivir al reactivar.
          await tx.revokeSessions(input.kind, input.id, input.now);
          await tx.audit({
            event: EVENTS[input.kind].enabled,
            kind: input.kind,
            targetId: input.id,
            clinicId: target.clinicId,
            metadata: { previousReasonCode: target.reasonCode },
          });

          return { status: "enabled" } as const;
        },
      );
    },
  };
}

export type AccountDisableService = ReturnType<
  typeof createAccountDisableService
>;
