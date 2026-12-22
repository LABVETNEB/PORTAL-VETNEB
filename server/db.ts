import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, getTableColumns, isNull, lt, lte, or, sql } from "drizzle-orm";
import {
  activeSessions,
  adminSessions,
  adminUsers,
  clinicUsers,
  clinics,
  loginFailedAttempts,
  loginRateLimits,
  type ClinicUserRole,
  type LoginFailedAttemptReason,
  type LoginFailedAttemptSurface,
} from "../drizzle/schema.ts";
import { ENV } from "./lib/env.ts";
import { normalizeClinicUserRole } from "./lib/permissions.ts";

const client = postgres(ENV.databaseUrl, {
  prepare: false,
  max: ENV.databaseMaxConnections,
});

export const pgClient = client;
export const db = drizzle(client);

export async function closeDbConnection(): Promise<void> {
  await client.end();
}

/* ========================= CLINICS ========================= */

export async function getClinicById(id: number) {
  const result = await db
    .select()
    .from(clinics)
    .where(eq(clinics.id, id))
    .limit(1);

  return result[0];
}

/* ========================= CLINIC USERS ========================= */

// Una cuenta deshabilitada, o de una clínica deshabilitada, no existe para el
// login ni para la sesión: el estado de la clínica se deriva, no se copia a sus
// usuarios (ADR PR-SEC-19, 5.1 y 5.2). Toda lectura de identidad pasa por acá.
const clinicUserIsActive = and(
  isNull(clinicUsers.disabledAt),
  isNull(clinics.disabledAt),
);

export async function getClinicUserById(id: number) {
  const result = await db
    .select(getTableColumns(clinicUsers))
    .from(clinicUsers)
    .innerJoin(clinics, eq(clinicUsers.clinicId, clinics.id))
    .where(and(eq(clinicUsers.id, id), clinicUserIsActive))
    .limit(1);

  return result[0];
}

export async function getClinicUserByUsername(username: string) {
  const result = await db
    .select(getTableColumns(clinicUsers))
    .from(clinicUsers)
    .innerJoin(clinics, eq(clinicUsers.clinicId, clinics.id))
    .where(and(eq(clinicUsers.username, username.trim()), clinicUserIsActive))
    .limit(1);

  return result[0];
}

function normalizeLoginIdentifierForLookup(identifier: string) {
  const trimmedIdentifier = identifier.trim();
  const normalizedEmail = trimmedIdentifier.toLowerCase();
  const canMatchEmail = normalizedEmail.includes("@");

  return {
    trimmedIdentifier,
    normalizedEmail,
    canMatchEmail,
  };
}

export async function getClinicUserByIdentifier(identifier: string) {
  const { trimmedIdentifier, normalizedEmail, canMatchEmail } =
    normalizeLoginIdentifierForLookup(identifier);

  if (!trimmedIdentifier) {
    return undefined;
  }

  const whereClauses = [eq(clinicUsers.username, trimmedIdentifier)];

  if (canMatchEmail) {
    whereClauses.push(
      sql`lower(trim(${clinics.contactEmail})) = ${normalizedEmail}`,
    );
  }

  const result = await db
    .select({
      id: clinicUsers.id,
      clinicId: clinicUsers.clinicId,
      username: clinicUsers.username,
      passwordHash: clinicUsers.passwordHash,
      authProId: clinicUsers.authProId,
      role: clinicUsers.role,
    })
    .from(clinicUsers)
    .innerJoin(clinics, eq(clinicUsers.clinicId, clinics.id))
    .where(and(or(...whereClauses)!, clinicUserIsActive))
    .orderBy(
      sql`CASE WHEN ${clinicUsers.username} = ${trimmedIdentifier} THEN 0 ELSE 1 END`,
      clinicUsers.id,
    )
    .limit(1);

  return result[0];
}

export async function upsertClinicUser(user: {
  clinicId: number;
  username: string;
  passwordHash: string;
  authProId?: string | null;
  role?: ClinicUserRole;
}) {
  const now = new Date();
  const normalizedRole = normalizeClinicUserRole(user.role, "clinic_staff");

  const result = await db
    .insert(clinicUsers)
    .values({
      clinicId: user.clinicId,
      username: user.username.trim(),
      passwordHash: user.passwordHash,
      authProId: user.authProId ?? null,
      role: normalizedRole,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: clinicUsers.username,
      set: {
        clinicId: user.clinicId,
        passwordHash: user.passwordHash,
        authProId: user.authProId ?? null,
        role: normalizedRole,
        updatedAt: now,
      },
    })
    .returning();

  return result[0];
}

/* ========================= ADMIN USERS ========================= */

export async function getAdminUserById(id: number) {
  const result = await db
    .select()
    .from(adminUsers)
    .where(and(eq(adminUsers.id, id), isNull(adminUsers.disabledAt)))
    .limit(1);

  return result[0];
}

export async function getAdminUserByUsername(username: string) {
  const result = await db
    .select()
    .from(adminUsers)
    .where(
      and(
        eq(adminUsers.username, username.trim()),
        isNull(adminUsers.disabledAt),
      ),
    )
    .limit(1);

  return result[0];
}

export async function getAdminUserByIdentifier(identifier: string) {
  const { trimmedIdentifier, normalizedEmail, canMatchEmail } =
    normalizeLoginIdentifierForLookup(identifier);

  if (!trimmedIdentifier) {
    return undefined;
  }

  const whereClauses = [eq(adminUsers.username, trimmedIdentifier)];

  if (canMatchEmail) {
    whereClauses.push(
      sql`lower(trim(${adminUsers.email})) = ${normalizedEmail}`,
    );
  }

  const result = await db
    .select()
    .from(adminUsers)
    .where(and(or(...whereClauses)!, isNull(adminUsers.disabledAt)))
    .orderBy(
      sql`CASE WHEN ${adminUsers.username} = ${trimmedIdentifier} THEN 0 ELSE 1 END`,
      adminUsers.id,
    )
    .limit(1);

  return result[0];
}

/* ========================= LOGIN FAILED ATTEMPTS ========================= */

export async function recordLoginFailedAttempt(input: {
  surface: LoginFailedAttemptSurface;
  username?: string | null;
  reason: LoginFailedAttemptReason;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt?: Date;
}) {
  const result = await db
    .insert(loginFailedAttempts)
    .values({
      surface: input.surface,
      username: input.username ?? null,
      reason: input.reason,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      createdAt: input.createdAt ?? new Date(),
    })
    .returning();

  return result[0];
}

/* ========================= LOGIN RATE LIMITS ========================= */

export async function getLoginRateLimitEntry(keyHash: string) {
  const result = await db
    .select({
      count: loginRateLimits.count,
      resetAt: loginRateLimits.resetAt,
    })
    .from(loginRateLimits)
    .where(eq(loginRateLimits.keyHash, keyHash))
    .limit(1);

  return result[0];
}

export async function setLoginRateLimitEntry(input: {
  keyHash: string;
  count: number;
  resetAt: Date;
  now: Date;
  metadata?: {
    surface: string;
    identifierHash: string;
    ipHash: string;
    keyVersion: string;
  };
}) {
  const result = await db
    .insert(loginRateLimits)
    .values({
      keyHash: input.keyHash,
      surface: input.metadata?.surface ?? null,
      identifierHash: input.metadata?.identifierHash ?? null,
      ipHash: input.metadata?.ipHash ?? null,
      keyVersion: input.metadata?.keyVersion ?? null,
      count: input.count,
      resetAt: input.resetAt,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoUpdate({
      target: loginRateLimits.keyHash,
      set: {
        surface: input.metadata?.surface ?? null,
        identifierHash: input.metadata?.identifierHash ?? null,
        ipHash: input.metadata?.ipHash ?? null,
        keyVersion: input.metadata?.keyVersion ?? null,
        count: input.count,
        resetAt: input.resetAt,
        updatedAt: input.now,
      },
    })
    .returning({
      count: loginRateLimits.count,
      resetAt: loginRateLimits.resetAt,
    });

  return result[0];
}

// postgres@4 does not serialize a Date bound inside raw SQL: send the same
// UTC instant the column mapper writes, as text cast to the column type.
function rawTimestamp(value: Date) {
  return sql`${value.toISOString()}::timestamp`;
}

export async function incrementLoginRateLimitEntry(input: {
  keyHash: string;
  count: number;
  resetAt: Date;
  now: Date;
  metadata?: {
    surface: string;
    identifierHash: string;
    ipHash: string;
    keyVersion: string;
  };
}) {
  const now = rawTimestamp(input.now);
  const resetAt = rawTimestamp(input.resetAt);

  const result = await db
    .insert(loginRateLimits)
    .values({
      keyHash: input.keyHash,
      surface: input.metadata?.surface ?? null,
      identifierHash: input.metadata?.identifierHash ?? null,
      ipHash: input.metadata?.ipHash ?? null,
      keyVersion: input.metadata?.keyVersion ?? null,
      count: input.count,
      resetAt: input.resetAt,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoUpdate({
      target: loginRateLimits.keyHash,
      set: {
        surface: input.metadata?.surface ?? null,
        identifierHash: input.metadata?.identifierHash ?? null,
        ipHash: input.metadata?.ipHash ?? null,
        keyVersion: input.metadata?.keyVersion ?? null,
        count: sql<number>`
          CASE
            WHEN ${loginRateLimits.resetAt} <= ${now} THEN ${input.count}
            ELSE ${loginRateLimits.count} + 1
          END
        `,
        resetAt: sql<Date>`
          CASE
            WHEN ${loginRateLimits.resetAt} <= ${now} THEN ${resetAt}
            ELSE ${loginRateLimits.resetAt}
          END
        `,
        updatedAt: input.now,
      },
    })
    .returning({
      count: loginRateLimits.count,
      resetAt: loginRateLimits.resetAt,
    });

  return result[0];
}

export async function consumeLoginRateLimitAttempt(input: {
  keyHash: string;
  resetAt: Date;
  now: Date;
  metadata?: {
    surface: string;
    identifierHash: string;
    ipHash: string;
    keyVersion: string;
  };
}) {
  const now = rawTimestamp(input.now);
  const resetAt = rawTimestamp(input.resetAt);

  const result = await db
    .insert(loginRateLimits)
    .values({
      keyHash: input.keyHash,
      surface: input.metadata?.surface ?? null,
      identifierHash: input.metadata?.identifierHash ?? null,
      ipHash: input.metadata?.ipHash ?? null,
      keyVersion: input.metadata?.keyVersion ?? null,
      count: 1,
      resetAt: input.resetAt,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoUpdate({
      target: loginRateLimits.keyHash,
      set: {
        surface: input.metadata?.surface ?? null,
        identifierHash: input.metadata?.identifierHash ?? null,
        ipHash: input.metadata?.ipHash ?? null,
        keyVersion: input.metadata?.keyVersion ?? null,
        count: sql<number>`
          CASE
            WHEN ${loginRateLimits.resetAt} <= ${now} THEN 1
            ELSE ${loginRateLimits.count} + 1
          END
        `,
        resetAt: sql<Date>`
          CASE
            WHEN ${loginRateLimits.resetAt} <= ${now} THEN ${resetAt}
            ELSE ${loginRateLimits.resetAt}
          END
        `,
        updatedAt: input.now,
      },
    })
    .returning({
      count: loginRateLimits.count,
      resetAt: loginRateLimits.resetAt,
    });

  return result[0];
}

/**
 * GLOBAL-SEARCH-3C: charges `units` to a fixed window in one atomic upsert.
 * The row lock of `ON CONFLICT` serializes concurrent charges from every
 * backend instance; the returned count already includes this charge.
 */
export async function consumeRateLimitUnits(input: {
  keyHash: string;
  resetAt: Date;
  now: Date;
  units?: number;
}) {
  const units = input.units ?? 1;

  if (!Number.isInteger(units) || units < 1) {
    throw new Error("Rate limit units must be a positive integer");
  }

  // postgres@4 does not serialize a Date bound inside raw SQL: send the same
  // UTC instant the column mapper writes, as text cast to the column type.
  const now = sql`${input.now.toISOString()}::timestamp`;
  const resetAt = sql`${input.resetAt.toISOString()}::timestamp`;

  const result = await db
    .insert(loginRateLimits)
    .values({
      keyHash: input.keyHash,
      count: units,
      resetAt: input.resetAt,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoUpdate({
      target: loginRateLimits.keyHash,
      set: {
        count: sql<number>`
          CASE
            WHEN ${loginRateLimits.resetAt} <= ${now} THEN ${units}::integer
            ELSE ${loginRateLimits.count} + ${units}::integer
          END
        `,
        resetAt: sql<Date>`
          CASE
            WHEN ${loginRateLimits.resetAt} <= ${now} THEN ${resetAt}
            ELSE ${loginRateLimits.resetAt}
          END
        `,
        updatedAt: input.now,
      },
    })
    .returning({
      count: loginRateLimits.count,
      resetAt: loginRateLimits.resetAt,
    });

  return result[0];
}

export async function deleteExpiredLoginRateLimitEntries(now: Date) {
  await db
    .delete(loginRateLimits)
    .where(lt(loginRateLimits.resetAt, now));
}

export async function deleteLoginRateLimitEntry(keyHash: string): Promise<void> {
  await db
    .delete(loginRateLimits)
    .where(eq(loginRateLimits.keyHash, keyHash));
}

/* ========================= CLINIC SESSIONS ========================= */

export async function createActiveSession(session: {
  clinicUserId: number;
  tokenHash: string;
  expiresAt: Date;
}) {
  const result = await db
    .insert(activeSessions)
    .values({
      clinicUserId: session.clinicUserId,
      tokenHash: session.tokenHash,
      expiresAt: session.expiresAt,
      lastAccess: new Date(),
    })
    .returning();

  return result[0];
}

export async function getActiveSessionByToken(tokenHash: string) {
  const result = await db
    .select()
    .from(activeSessions)
    .where(eq(activeSessions.tokenHash, tokenHash))
    .limit(1);

  return result[0];
}

export async function updateSessionLastAccess(tokenHash: string): Promise<void> {
  await db
    .update(activeSessions)
    .set({ lastAccess: new Date() })
    .where(eq(activeSessions.tokenHash, tokenHash));
}

export async function deleteActiveSession(tokenHash: string): Promise<void> {
  await db
    .delete(activeSessions)
    .where(eq(activeSessions.tokenHash, tokenHash));
}

export type PasswordChangeRevocationResult = {
  revokedSessionCount: number;
};

type PasswordChangeStatementRow = { updated: number; revoked: number };

function toPasswordChangeRevocationResult(
  rows: unknown,
): PasswordChangeRevocationResult | null {
  const row = (rows as PasswordChangeStatementRow[])[0];

  return row && Number(row.updated) === 1
    ? { revokedSessionCount: Number(row.revoked) }
    : null;
}

// One statement with data-modifying CTEs: PostgreSQL applies the credential
// write and the revocation of every other session of that identity atomically,
// so a new password never coexists with sessions opened under the old one.
export async function changeClinicUserPasswordAndRevokeOtherSessions(input: {
  clinicUserId: number;
  passwordHash: string;
  keepSessionTokenHash: string;
}): Promise<PasswordChangeRevocationResult | null> {
  const rows = await db.execute(sql`
    with updated as (
      update "clinic_users"
      set "password_hash" = ${input.passwordHash}, "updated_at" = now()
      where "id" = ${input.clinicUserId}
      returning "id"
    ),
    revoked as (
      delete from "active_sessions"
      where "clinic_user_id" in (select "id" from updated)
        and "token_hash" <> ${input.keepSessionTokenHash}
      returning "id"
    )
    select
      (select count(*) from updated)::int as "updated",
      (select count(*) from revoked)::int as "revoked"
  `);

  return toPasswordChangeRevocationResult(rows);
}

export async function deleteExpiredSessions(): Promise<number> {
  const now = new Date();

  const result = await db
    .delete(activeSessions)
    .where(lte(activeSessions.expiresAt, now))
    .returning({ id: activeSessions.id });

  return result.length;
}

/* ========================= ADMIN SESSIONS ========================= */

export async function createAdminSession(session: {
  adminUserId: number;
  tokenHash: string;
  expiresAt: Date;
  mfaVerifiedAt?: Date;
  mfaCredentialId?: number;
}) {
  const result = await db
    .insert(adminSessions)
    .values({
      adminUserId: session.adminUserId,
      tokenHash: session.tokenHash,
      expiresAt: session.expiresAt,
      mfaVerifiedAt: session.mfaVerifiedAt,
      mfaCredentialId: session.mfaCredentialId,
      lastAccess: new Date(),
    })
    .returning();

  return result[0];
}

export type AdminSessionWithUserRecord = {
  session: {
    id: number;
    adminUserId: number;
    tokenHash: string;
    lastAccess: Date | null;
    expiresAt: Date | null;
    createdAt: Date;
  };
  adminUser: {
    id: number;
    username: string;
  } | null;
};

export async function getAdminSessionWithUser(
  tokenHash: string,
): Promise<AdminSessionWithUserRecord | null> {
  const result = await db
    .select({
      session: {
        id: adminSessions.id,
        adminUserId: adminSessions.adminUserId,
        tokenHash: adminSessions.tokenHash,
        lastAccess: adminSessions.lastAccess,
        expiresAt: adminSessions.expiresAt,
        createdAt: adminSessions.createdAt,
      },
      adminUser: {
        id: adminUsers.id,
        username: adminUsers.username,
      },
    })
    .from(adminSessions)
    .leftJoin(
      adminUsers,
      and(
        eq(adminSessions.adminUserId, adminUsers.id),
        isNull(adminUsers.disabledAt),
      ),
    )
    .where(eq(adminSessions.tokenHash, tokenHash))
    .limit(1);

  return result[0] ?? null;
}

export async function getAdminSessionByToken(tokenHash: string) {
  const result = await db
    .select()
    .from(adminSessions)
    .where(eq(adminSessions.tokenHash, tokenHash))
    .limit(1);

  return result[0];
}

export async function markAdminSessionMfaVerified(input: {
  sessionId: number;
  mfaVerifiedAt: Date;
  mfaCredentialId: number;
}): Promise<void> {
  await db
    .update(adminSessions)
    .set({
      mfaVerifiedAt: input.mfaVerifiedAt,
      mfaCredentialId: input.mfaCredentialId,
    })
    .where(eq(adminSessions.id, input.sessionId));
}

export async function updateAdminSessionLastAccess(
  tokenHash: string,
): Promise<void> {
  await db
    .update(adminSessions)
    .set({ lastAccess: new Date() })
    .where(eq(adminSessions.tokenHash, tokenHash));
}

export async function deleteAdminSession(tokenHash: string): Promise<void> {
  await db
    .delete(adminSessions)
    .where(eq(adminSessions.tokenHash, tokenHash));
}

export async function changeAdminPasswordAndRevokeOtherSessions(input: {
  adminUserId: number;
  passwordHash: string;
  keepSessionTokenHash: string;
}): Promise<PasswordChangeRevocationResult | null> {
  const rows = await db.execute(sql`
    with updated as (
      update "admin_users"
      set "password_hash" = ${input.passwordHash}, "updated_at" = now()
      where "id" = ${input.adminUserId}
      returning "id"
    ),
    revoked as (
      delete from "admin_sessions"
      where "admin_user_id" in (select "id" from updated)
        and "token_hash" <> ${input.keepSessionTokenHash}
      returning "id"
    )
    select
      (select count(*) from updated)::int as "updated",
      (select count(*) from revoked)::int as "revoked"
  `);

  return toPasswordChangeRevocationResult(rows);
}

export async function deleteExpiredAdminSessions(): Promise<number> {
  const now = new Date();

  const result = await db
    .delete(adminSessions)
    .where(lte(adminSessions.expiresAt, now))
    .returning({ id: adminSessions.id });

  return result.length;
}
