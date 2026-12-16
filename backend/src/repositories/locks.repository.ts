import { pool } from '../db/client.js';

/**
 * Runs `task` only if this process wins the Postgres advisory lock `key`; resolves to undefined
 * otherwise. Session-level, so the lock is held on one dedicated connection and released after.
 * Keeps work such as opening channels single-instance when several API processes share a database.
 */
export const withAdvisoryLock = async <T>(key: number, task: () => Promise<T>): Promise<T | undefined> => {
  const client = await pool.connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>('select pg_try_advisory_lock($1) as locked', [
      key,
    ]);
    if (!rows[0]?.locked) return undefined;
    try {
      return await task();
    } finally {
      await client.query('select pg_advisory_unlock($1)', [key]);
    }
  } finally {
    client.release();
  }
};
