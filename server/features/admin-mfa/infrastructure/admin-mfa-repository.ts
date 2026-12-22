import { and, eq, gt, gte, isNull, lt, sql } from "drizzle-orm";

import { db } from "../../../db.ts";
import {
  adminAuthChallenges,
  adminMfaCredentials,
  adminMfaRecoveryCodes,
  adminSessions,
  adminUsers,
} from "../../../../drizzle/schema.ts";
import type { AdminMfaRepository } from "../application/admin-mfa-service.ts";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Serializa las operaciones de credenciales y códigos de una misma cuenta.
async function lockAdmin(tx: Transaction, adminUserId: number) {
  await tx
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .where(eq(adminUsers.id, adminUserId))
    .for("no key update");
}

// Un desafío pendiente de una cuenta cuyas credenciales cambian no vale más.
async function burnPendingChallenges(
  tx: Transaction,
  adminUserId: number,
  now: Date,
) {
  await tx
    .update(adminAuthChallenges)
    .set({ consumedAt: now })
    .where(
      and(
        eq(adminAuthChallenges.adminUserId, adminUserId),
        isNull(adminAuthChallenges.consumedAt),
      ),
    );
}

async function replaceCodesWithin(
  tx: Transaction,
  input: { adminUserId: number; digests: string[]; batchId: string; now: Date },
) {
  await tx
    .update(adminMfaRecoveryCodes)
    .set({ usedAt: input.now })
    .where(
      and(
        eq(adminMfaRecoveryCodes.adminUserId, input.adminUserId),
        isNull(adminMfaRecoveryCodes.usedAt),
      ),
    );
  await tx.insert(adminMfaRecoveryCodes).values(
    input.digests.map((codeDigest) => ({
      adminUserId: input.adminUserId,
      codeDigest,
      batchId: input.batchId,
      createdAt: input.now,
    })),
  );
}

class RecoveryRollback extends Error {}

// Crea la sesión bajo el mismo bloqueo de cuenta que usan la revocación y la
// recuperación: un login ya verificado no sobrevive a la revocación de su
// credencial. Devuelve null si la credencial ya no está activa.
export async function createAdminSessionForActiveCredential(session: {
  adminUserId: number;
  tokenHash: string;
  expiresAt: Date;
  mfaVerifiedAt: Date;
  mfaCredentialId: number;
}) {
  return db.transaction(async (tx) => {
    await lockAdmin(tx, session.adminUserId);

    const active = await tx
      .select({ id: adminMfaCredentials.id })
      .from(adminMfaCredentials)
      .innerJoin(adminUsers, eq(adminUsers.id, adminMfaCredentials.adminUserId))
      .where(
        and(
          eq(adminMfaCredentials.id, session.mfaCredentialId),
          eq(adminMfaCredentials.adminUserId, session.adminUserId),
          isNull(adminMfaCredentials.revokedAt),
          isNull(adminUsers.disabledAt),
        ),
      );

    if (active.length === 0) {
      return null;
    }

    const rows = await tx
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

    return rows[0] ?? null;
  });
}

export const adminMfaRepository: AdminMfaRepository = {
  async countUnusedRecoveryCodes(adminUserId) {
    const rows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(adminMfaRecoveryCodes)
      .where(
        and(
          eq(adminMfaRecoveryCodes.adminUserId, adminUserId),
          isNull(adminMfaRecoveryCodes.usedAt),
        ),
      );

    return rows[0]?.count ?? 0;
  },

  async replaceRecoveryCodes(input) {
    await db.transaction(async (tx) => {
      await lockAdmin(tx, input.adminUserId);
      await replaceCodesWithin(tx, input);
    });
  },

  async consumeRecoveryCode(adminUserId, digest, now) {
    const rows = await db
      .update(adminMfaRecoveryCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(adminMfaRecoveryCodes.adminUserId, adminUserId),
          eq(adminMfaRecoveryCodes.codeDigest, digest),
          isNull(adminMfaRecoveryCodes.usedAt),
        ),
      )
      .returning({ id: adminMfaRecoveryCodes.id });

    return rows.length === 1;
  },

  async revokeCredential(input) {
    return db.transaction(async (tx) => {
      await lockAdmin(tx, input.adminUserId);

      const active = await tx
        .select({ id: adminMfaCredentials.id })
        .from(adminMfaCredentials)
        .where(
          and(
            eq(adminMfaCredentials.adminUserId, input.adminUserId),
            isNull(adminMfaCredentials.revokedAt),
          ),
        );

      if (!active.some((row) => row.id === input.credentialRowId)) {
        return "not_found" as const;
      }

      // Con una sola credencial activa, revocarla deja la cuenta a un solo
      // factor: eso se decide fuera de HTTP.
      if (active.length < 2) {
        return "last_credential" as const;
      }

      await tx
        .update(adminMfaCredentials)
        .set({ revokedAt: input.now })
        .where(eq(adminMfaCredentials.id, input.credentialRowId));
      await tx
        .delete(adminSessions)
        .where(eq(adminSessions.mfaCredentialId, input.credentialRowId));
      await burnPendingChallenges(tx, input.adminUserId, input.now);

      return "revoked" as const;
    });
  },

  async completeRecovery(input) {
    try {
      return await db.transaction(async (tx) => {
        await lockAdmin(tx, input.adminUserId);
        await tx
          .update(adminMfaCredentials)
          .set({ revokedAt: input.now })
          .where(
            and(
              eq(adminMfaCredentials.adminUserId, input.adminUserId),
              isNull(adminMfaCredentials.revokedAt),
            ),
          );
        await tx
          .delete(adminSessions)
          .where(eq(adminSessions.adminUserId, input.adminUserId));
        await burnPendingChallenges(tx, input.adminUserId, input.now);

        const inserted = await tx
          .insert(adminMfaCredentials)
          .values(input.credential)
          .onConflictDoNothing()
          .returning({ id: adminMfaCredentials.id });

        if (!inserted[0]) {
          throw new RecoveryRollback();
        }

        await replaceCodesWithin(tx, input);

        return inserted[0].id;
      });
    } catch (error) {
      if (error instanceof RecoveryRollback) {
        return null;
      }

      throw error;
    }
  },

  async listActiveCredentials(adminUserId) {
    return db
      .select({
        id: adminMfaCredentials.id,
        credentialId: adminMfaCredentials.credentialId,
        publicKey: adminMfaCredentials.publicKey,
        signCount: adminMfaCredentials.signCount,
        transports: adminMfaCredentials.transports,
        label: adminMfaCredentials.label,
        createdAt: adminMfaCredentials.createdAt,
        lastUsedAt: adminMfaCredentials.lastUsedAt,
      })
      .from(adminMfaCredentials)
      .where(
        and(
          eq(adminMfaCredentials.adminUserId, adminUserId),
          isNull(adminMfaCredentials.revokedAt),
        ),
      );
  },

  async insertCredential(credential) {
    const rows = await db
      .insert(adminMfaCredentials)
      .values(credential)
      .onConflictDoNothing()
      .returning({ id: adminMfaCredentials.id });

    return rows[0]?.id ?? null;
  },

  async markCredentialUsed(input) {
    await db
      .update(adminMfaCredentials)
      .set({
        signCount: input.signCount,
        backupState: input.backupState,
        lastUsedAt: input.usedAt,
      })
      .where(eq(adminMfaCredentials.id, input.id));
  },

  // El bloqueo de la fila del admin serializa conteo e inserción: sin él, dos
  // logins simultáneos leen el mismo total y superan el cupo.
  async createChallengeWithinLimit(challenge, limit) {
    return db.transaction(async (tx) => {
      await tx
        .select({ id: adminUsers.id })
        .from(adminUsers)
        .where(eq(adminUsers.id, challenge.adminUserId))
        .for("no key update");

      const rows = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(adminAuthChallenges)
        .where(
          and(
            eq(adminAuthChallenges.adminUserId, challenge.adminUserId),
            gte(adminAuthChallenges.createdAt, limit.since),
          ),
        );

      if ((rows[0]?.count ?? 0) >= limit.max) {
        return false;
      }

      await tx.insert(adminAuthChallenges).values(challenge);

      return true;
    });
  },

  async findLiveChallenge(input) {
    const rows = await db
      .select({
        id: adminAuthChallenges.id,
        adminUserId: adminAuthChallenges.adminUserId,
        sessionId: adminAuthChallenges.sessionId,
        challenge: adminAuthChallenges.challenge,
      })
      .from(adminAuthChallenges)
      .where(
        and(
          eq(adminAuthChallenges.tokenDigest, input.tokenDigest),
          eq(adminAuthChallenges.purpose, input.purpose),
          isNull(adminAuthChallenges.consumedAt),
          gt(adminAuthChallenges.expiresAt, input.now),
          lt(adminAuthChallenges.attempts, input.maxAttempts),
        ),
      )
      .limit(1);

    return rows[0] ?? null;
  },

  async registerChallengeAttempt(id, maxAttempts) {
    const rows = await db
      .update(adminAuthChallenges)
      .set({ attempts: sql`${adminAuthChallenges.attempts} + 1` })
      .where(
        and(
          eq(adminAuthChallenges.id, id),
          isNull(adminAuthChallenges.consumedAt),
          lt(adminAuthChallenges.attempts, maxAttempts),
        ),
      )
      .returning({ id: adminAuthChallenges.id });

    return rows.length === 1;
  },

  async consumeChallenge(id, consumedAt) {
    const rows = await db
      .update(adminAuthChallenges)
      .set({ consumedAt })
      .where(
        and(
          eq(adminAuthChallenges.id, id),
          isNull(adminAuthChallenges.consumedAt),
        ),
      )
      .returning({ id: adminAuthChallenges.id });

    return rows.length === 1;
  },
};
