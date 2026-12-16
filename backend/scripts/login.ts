import { argValue, hasFlag } from './verify/lib/args.js';
import { env } from './verify/lib/env.js';
import {
  cachedSession,
  loginWithOtp,
  requestOtp,
  tokenCachePath,
  verifyOtp,
  type Session,
} from './verify/lib/session.js';

const USAGE = `Usage: npm run login -- [--user=1|2 | --email=<address>] [--otp=<code> | --request] [--print-token]

  (no flags)      log in seed user 1: emails a code and asks for it in the terminal
  --user=2        seed user 2 (SEED_USER_2_EMAIL)
  --email=<a>     any other user
  --request       only email a code, then exit (finish with --otp=<code>)
  --otp=<code>    verify a code that was already emailed
  --fresh         ignore a saved token and log in again
  --print-token   also print the JWT (for curl); otherwise it is only saved

The token is saved to .local/verify-tokens.json. In any script:
  const { token } = await getSession(email);   // from scripts/verify/lib/session.ts`;

const pickEmail = (): string => {
  const explicit = argValue('email');
  if (explicit) return explicit.trim().toLowerCase();
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL } = env();
  return argValue('user') === '2' ? SEED_USER_2_EMAIL : SEED_USER_EMAIL;
};

const report = (session: Session, reused: boolean): void => {
  console.log(`${reused ? 'Already logged in' : 'Logged in'} as ${session.email}`);
  console.log(`  user id:    ${session.user.id}`);
  console.log(`  kyc status: ${session.user.kycStatus}`);
  console.log(`  token file: ${tokenCachePath()}`);
  if (hasFlag('print-token')) console.log(`\nexport TOKEN=${session.token}`);
};

const main = async (): Promise<void> => {
  if (hasFlag('help')) {
    console.log(USAGE);
    return;
  }
  const email = pickEmail();
  const otp = argValue('otp');

  if (otp !== undefined) {
    report(await verifyOtp(email, otp.trim()), false);
    return;
  }

  const existing = hasFlag('fresh') || hasFlag('request') ? undefined : await cachedSession(email);
  if (existing) {
    report(existing, true);
    return;
  }

  // Without a terminal there is nobody to type the code, so fall back to the two-step flow.
  if (hasFlag('request') || !process.stdin.isTTY) {
    await requestOtp(email);
    console.log(`Code emailed to ${email}. Finish with: npm run login -- --email=${email} --otp=<code>`);
    return;
  }

  report(await loginWithOtp(email), false);
};

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
