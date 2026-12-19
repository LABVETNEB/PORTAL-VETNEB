import { and, eq, gt, gte, isNull, lt, sql } from "drizzle-orm";

import { db } from "../../../db.ts";
import {
  adminAuthChallenges,
  adminMfaCredentials,
  adminUsers,
} from "../../../../drizzle/schema.ts";
import type { AdminMfaRepository } from "../application/admin-mfa-service.ts";

export const adminMfaRepository: AdminMfaRepository = {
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
