import { and, desc, eq, gt, inArray, isNull, or, type SQL } from "drizzle-orm";

import { db } from "../../../db.ts";
import {
  clinics,
  clinicUsers,
  particularTokens,
  pushSubscriptions,
} from "../../../../drizzle/schema.ts";
import type { PushSubscriptionKeys, PushSubscriptionOwner } from "../domain/index.ts";

const MAX_DEVICES_PER_OWNER = 10;
const MAX_RECIPIENTS_PER_REPORT = 200;

export type StoredPushSubscription = PushSubscriptionKeys & {
  id: number;
  audience: PushSubscriptionOwner["kind"];
};

function ownedBy(owner: PushSubscriptionOwner): SQL {
  return owner.kind === "clinic"
    ? eq(pushSubscriptions.clinicUserId, owner.clinicUserId)
    : eq(pushSubscriptions.particularTokenId, owner.particularTokenId);
}

/** Un navegador tiene un solo dueño: el último que pidió avisos en él. */
export async function savePushSubscription(
  owner: PushSubscriptionOwner,
  subscription: PushSubscriptionKeys,
): Promise<void> {
  const row = {
    ...subscription,
    clinicUserId: owner.kind === "clinic" ? owner.clinicUserId : null,
    particularTokenId: owner.kind === "particular" ? owner.particularTokenId : null,
    createdAt: new Date(),
  };

  await db.transaction(async (tx) => {
    await tx
      .insert(pushSubscriptions)
      .values(row)
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: row });

    const surplus = await tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(ownedBy(owner))
      .orderBy(desc(pushSubscriptions.createdAt), desc(pushSubscriptions.id))
      .offset(MAX_DEVICES_PER_OWNER);

    if (surplus.length > 0) {
      await tx.delete(pushSubscriptions).where(
        inArray(
          pushSubscriptions.id,
          surplus.map(({ id }) => id),
        ),
      );
    }
  });
}

export async function hasPushSubscription(
  owner: PushSubscriptionOwner,
  endpoint: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(and(ownedBy(owner), eq(pushSubscriptions.endpoint, endpoint)))
    .limit(1);

  return rows.length > 0;
}

export async function deletePushSubscription(
  owner: PushSubscriptionOwner,
  endpoint: string,
): Promise<void> {
  await db
    .delete(pushSubscriptions)
    .where(and(ownedBy(owner), eq(pushSubscriptions.endpoint, endpoint)));
}

export async function deletePushSubscriptionsById(ids: number[]): Promise<void> {
  if (ids.length > 0) {
    await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, ids));
  }
}

/** Los usuarios de la clínica y los particulares vinculados que hoy pueden ver el informe. */
export async function listReportPushSubscriptions(input: {
  clinicId: number;
  reportId: number;
  now: Date;
}): Promise<StoredPushSubscription[]> {
  const columns = {
    id: pushSubscriptions.id,
    endpoint: pushSubscriptions.endpoint,
    p256dh: pushSubscriptions.p256dh,
    auth: pushSubscriptions.auth,
  };
  const [clinicRows, particularRows] = await Promise.all([
    db
      .select(columns)
      .from(pushSubscriptions)
      .innerJoin(clinicUsers, eq(clinicUsers.id, pushSubscriptions.clinicUserId))
      .innerJoin(clinics, eq(clinics.id, clinicUsers.clinicId))
      .where(
        and(
          eq(clinicUsers.clinicId, input.clinicId),
          isNull(clinicUsers.disabledAt),
          isNull(clinics.disabledAt),
        ),
      )
      .limit(MAX_RECIPIENTS_PER_REPORT),
    db
      .select(columns)
      .from(pushSubscriptions)
      .innerJoin(particularTokens, eq(particularTokens.id, pushSubscriptions.particularTokenId))
      .where(
        and(
          eq(particularTokens.clinicId, input.clinicId),
          eq(particularTokens.reportId, input.reportId),
          eq(particularTokens.isActive, true),
          isNull(particularTokens.revokedAt),
          or(isNull(particularTokens.expiresAt), gt(particularTokens.expiresAt, input.now)),
        ),
      )
      .limit(MAX_RECIPIENTS_PER_REPORT),
  ]);

  return [
    ...clinicRows.map((row) => ({ ...row, audience: "clinic" as const })),
    ...particularRows.map((row) => ({ ...row, audience: "particular" as const })),
  ];
}
