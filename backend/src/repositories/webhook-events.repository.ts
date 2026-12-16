import { and, eq } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { webhookEvents } from '../db/schema.js';

/** True when the event is new; false when (provider, eventId) was already recorded. */
export const recordWebhookEvent = async (db: DbOrTx, provider: string, eventId: string): Promise<boolean> => {
  const rows = await db
    .insert(webhookEvents)
    .values({ provider, eventId })
    .onConflictDoNothing()
    .returning({ id: webhookEvents.id });
  return rows.length > 0;
};

export const markWebhookEventProcessed = async (
  db: DbOrTx,
  provider: string,
  eventId: string,
): Promise<void> => {
  await db
    .update(webhookEvents)
    .set({ processedAt: new Date() })
    .where(and(eq(webhookEvents.provider, provider), eq(webhookEvents.eventId, eventId)));
};
