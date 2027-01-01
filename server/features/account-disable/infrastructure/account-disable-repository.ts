import { sql } from "drizzle-orm";

import { db } from "../../../db.ts";
import { createAuditLogWithinTransaction } from "../../../db-audit.ts";
import { buildAuditLogInsert } from "../../../lib/audit.ts";
import type {
  AccountDisableRepository,
  AdminLockRow,
  DisableTarget,
  DisableTargetKind,
} from "../application/account-disable-service.ts";

type Row = Record<string, unknown>;

function rowsOf(result: unknown): Row[] {
  return Array.from(result as ArrayLike<Row>);
}

function toDate(value: unknown): Date | null {
  return value instanceof Date ? value : value ? new Date(String(value)) : null;
}

const TARGET_SELECT = {
  admin_user: sql`select id, disabled_at, disabled_reason_code, null::int as clinic_id, null::varchar as role from admin_users where id = `,
  clinic_user: sql`select id, disabled_at, disabled_reason_code, clinic_id, role from clinic_users where id = `,
  clinic: sql`select id, disabled_at, disabled_reason_code, id as clinic_id, null::varchar as role from clinics where id = `,
} as const;

const TARGET_TABLE = {
  admin_user: sql.raw('"admin_users"'),
  clinic_user: sql.raw('"clinic_users"'),
  clinic: sql.raw('"clinics"'),
} as const;

export const accountDisableRepository: AccountDisableRepository = {
  transact(scope, fn) {
    return db.transaction(async (tx) =>
      fn({
        async lockAdmins() {
          const result = await tx.execute(sql`
            select u.id,
                   u.disabled_at,
                   exists (
                     select 1 from admin_mfa_credentials c
                     where c.admin_user_id = u.id and c.revoked_at is null
                   ) as has_active_credential
            from admin_users u
            order by u.id
            for update of u
          `);

          return rowsOf(result).map(
            (row): AdminLockRow => ({
              id: Number(row.id),
              disabledAt: toDate(row.disabled_at),
              hasActiveCredential: row.has_active_credential === true,
            }),
          );
        },

        async findTarget(kind: DisableTargetKind, id: number) {
          const result = await tx.execute(
            sql`${TARGET_SELECT[kind]}${id} for update`,
          );
          const row = rowsOf(result)[0];

          return row
            ? ({
                id: Number(row.id),
                disabledAt: toDate(row.disabled_at),
                reasonCode:
                  typeof row.disabled_reason_code === "string"
                    ? row.disabled_reason_code
                    : null,
                clinicId: row.clinic_id === null ? null : Number(row.clinic_id),
                role: typeof row.role === "string" ? row.role : null,
              } satisfies DisableTarget)
            : null;
        },

        async countOtherActiveOwners(clinicId, excludeClinicUserId) {
          const result = await tx.execute(sql`
            select count(*)::int as n from clinic_users
            where clinic_id = ${clinicId}
              and role = 'clinic_owner'
              and id <> ${excludeClinicUserId}
              and disabled_at is null
          `);

          return Number(rowsOf(result)[0]?.n ?? 0);
        },

        async setState(kind, id, state) {
          await tx.execute(sql`
            update ${TARGET_TABLE[kind]}
            set disabled_at = ${state.disabledAt ? state.disabledAt.toISOString() : null}::timestamp,
                disabled_by_admin_user_id = ${state.byAdminUserId},
                disabled_reason_code = ${state.reasonCode}
            where id = ${id}
          `);
        },

        async revokeSessions(kind, id, now) {
          if (kind === "admin_user") {
            const deleted = await tx.execute(sql`
              delete from admin_sessions where admin_user_id = ${id} returning id
            `);

            // Un desafío pendiente de una cuenta deshabilitada no vale.
            await tx.execute(sql`
              update admin_auth_challenges set consumed_at = ${now.toISOString()}::timestamp
              where admin_user_id = ${id} and consumed_at is null
            `);

            return rowsOf(deleted).length;
          }

          const users =
            kind === "clinic_user"
              ? sql`(${id}::int)`
              : sql`(select id from clinic_users where clinic_id = ${id})`;
          const deleted = await tx.execute(sql`
            delete from active_sessions where clinic_user_id in ${users} returning id
          `);

          // Reactivar la cuenta no devuelve los avisos por equipo (RR-09).
          await tx.execute(sql`
            delete from push_subscriptions where clinic_user_id in ${users}
          `);

          return rowsOf(deleted).length;
        },

        async audit(input) {
          await createAuditLogWithinTransaction(
            tx,
            buildAuditLogInsert(
              scope.auditContext as Parameters<typeof buildAuditLogInsert>[0],
              {
                event: input.event,
                clinicId: input.clinicId,
                targetAdminUserId:
                  input.kind === "admin_user" ? input.targetId : null,
                targetClinicUserId:
                  input.kind === "clinic_user" ? input.targetId : null,
                metadata: input.metadata,
                actor: {
                  type: "admin_user",
                  adminUserId: scope.actorAdminUserId,
                },
              },
            ),
          );
        },
      }),
    );
  },
};
