import { config } from '../../config/index.js';
import { ensureSystemAccounts } from '../../modules/ledger/ledger.service.js';
import { findOrCreateUserByEmail } from '../../modules/users/users.service.js';
import { countSystemAccounts } from '../../repositories/accounts.repository.js';
import { updateUserKycStatus } from '../../repositories/users.repository.js';
import { db, pool } from '../client.js';

/** SEED ONLY: bypasses the Dojah KYC flow so local seed users can move money. Never call from app code. */
const markUserKycVerifiedForSeed = async (userId: string): Promise<void> => {
  await updateUserKycStatus(db, userId, 'verified');
};

const seedSystemAccounts = async (): Promise<void> => {
  const before = await countSystemAccounts(db);
  await ensureSystemAccounts(db);
  const after = await countSystemAccounts(db);
  console.log(`System accounts: ${after - before} created, ${before} existing`);
};

const seedUser = async (email: string): Promise<void> => {
  const { user, created } = await findOrCreateUserByEmail(email);
  console.log(`User ${email}: ${created ? 'created' : 'existing'} (${user.id})`);
  if (user.kycStatus === 'verified') {
    console.log(`User ${email}: KYC already verified`);
    return;
  }
  await markUserKycVerifiedForSeed(user.id);
  console.log(`User ${email}: KYC marked verified (seed only)`);
};

const run = async (): Promise<void> => {
  if (config.isProduction) throw new Error('Refusing to seed with NODE_ENV=production');
  await seedSystemAccounts();
  for (const email of config.seed.userEmails) await seedUser(email);
  console.log('Seed complete');
};

try {
  await run();
} catch (err) {
  console.error('Seed failed:', err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
