import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

// Reads only DATABASE_URL so it can run right after `drizzle-kit push`, before the rest of the env is set.
const sql = await readFile(new URL('./sql/ledger-invariants.sql', import.meta.url), 'utf8');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query(sql);
  console.log('Ledger invariants applied');
} finally {
  await client.end();
}
