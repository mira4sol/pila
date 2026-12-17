import 'dotenv/config';
import { db, pool } from '../src/db/client.js';
import type { UserRole } from '../src/db/schema.js';
import { findUserByEmail, updateUserRole } from '../src/repositories/users.repository.js';

const VALID_ROLES = new Set<UserRole>(['user', 'admin']);

const usage = (): never => {
  console.error('Usage: npm run user:role -- <email> <user|admin>');
  process.exit(1);
};

const run = async (): Promise<void> => {
  const [, , emailArg, roleArg] = process.argv;
  if (!emailArg || !roleArg || !VALID_ROLES.has(roleArg as UserRole)) {
    return usage();
  }
  const role = roleArg as UserRole;

  const existing = await findUserByEmail(db, emailArg);
  if (!existing) {
    console.error(`User not found: ${emailArg}`);
    process.exitCode = 1;
    return;
  }

  const updated = await updateUserRole(db, existing.id, role);
  if (!updated) {
    console.error(`Failed to update role for ${emailArg}`);
    process.exitCode = 1;
    return;
  }

  console.log(`Updated ${updated.email} (${updated.id}): ${existing.role} -> ${updated.role}`);
};

try {
  await run();
} catch (err) {
  console.error('Failed to set user role:', err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
