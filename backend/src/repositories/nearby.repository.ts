import { and, desc, eq, isNull } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import {
  nearbyAuthorizations,
  userDeviceKeys,
  type EcPublicKeyJwk,
  type NearbyAuthorization,
  type NewNearbyAuthorization,
  type UserDeviceKey,
} from '../db/schema.js';

export const upsertDeviceKey = async (
  db: DbOrTx,
  input: {
    userId: string;
    publicKeyJwk: EcPublicKeyJwk;
    fingerprint: string;
    label: string;
  },
): Promise<UserDeviceKey> => {
  const [row] = await db
    .insert(userDeviceKeys)
    .values({
      userId: input.userId,
      publicKeyJwk: input.publicKeyJwk,
      fingerprint: input.fingerprint,
      label: input.label,
    })
    .onConflictDoUpdate({
      target: [userDeviceKeys.userId, userDeviceKeys.fingerprint],
      set: {
        label: input.label,
        revokedAt: null,
        updatedAt: new Date(),
      },
    })
    .returning();
  if (!row) throw new Error('Device key upsert returned no row');
  return row;
};

export const findActiveDeviceKeyById = async (
  db: DbOrTx,
  id: string,
): Promise<UserDeviceKey | undefined> => {
  const [row] = await db
    .select()
    .from(userDeviceKeys)
    .where(and(eq(userDeviceKeys.id, id), isNull(userDeviceKeys.revokedAt)))
    .limit(1);
  return row;
};

export const listActiveDeviceKeys = async (db: DbOrTx, userId: string): Promise<UserDeviceKey[]> =>
  db
    .select()
    .from(userDeviceKeys)
    .where(and(eq(userDeviceKeys.userId, userId), isNull(userDeviceKeys.revokedAt)))
    .orderBy(desc(userDeviceKeys.createdAt));

export const revokeDeviceKey = async (db: DbOrTx, userId: string, id: string): Promise<boolean> => {
  const rows = await db
    .update(userDeviceKeys)
    .set({ revokedAt: new Date(), updatedAt: new Date() })
    .where(
      and(eq(userDeviceKeys.id, id), eq(userDeviceKeys.userId, userId), isNull(userDeviceKeys.revokedAt)),
    )
    .returning({ id: userDeviceKeys.id });
  return rows.length > 0;
};

export const touchDeviceKeyUsed = async (db: DbOrTx, id: string): Promise<void> => {
  await db
    .update(userDeviceKeys)
    .set({ lastUsedAt: new Date(), updatedAt: new Date() })
    .where(eq(userDeviceKeys.id, id));
};

export const insertNearbyAuthorization = async (
  db: DbOrTx,
  values: NewNearbyAuthorization,
): Promise<NearbyAuthorization> => {
  const [row] = await db.insert(nearbyAuthorizations).values(values).returning();
  if (!row) throw new Error('Nearby authorization insert returned no row');
  return row;
};

export const attachNearbyAuthorizationTransfer = async (
  db: DbOrTx,
  id: string,
  transferId: string,
): Promise<void> => {
  await db
    .update(nearbyAuthorizations)
    .set({ transferId })
    .where(eq(nearbyAuthorizations.id, id));
};
