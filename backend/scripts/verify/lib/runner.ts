import { hasFlag } from './args.js';
import { beginScript, crash, summary } from './assert.js';
import { env } from './env.js';
import { requestOtp } from './session.js';

export interface VerifyScript {
  name: string;
  run: () => Promise<void>;
}

/** `--request-otps` only emails fresh codes, so a later run can take them via --otp1/--otp2/--otp3. */
const requestOtpsOnly = async (): Promise<void> => {
  const { SEED_USER_EMAIL, SEED_USER_2_EMAIL, VERIFY_UNVERIFIED_EMAIL } = env();
  const emails = [SEED_USER_EMAIL, SEED_USER_2_EMAIL, VERIFY_UNVERIFIED_EMAIL].flatMap((email) =>
    email === undefined ? [] : [email],
  );
  for (const email of emails) {
    await requestOtp(email);
    console.log(`Sign-in code requested for ${email}`);
  }
  console.log('Re-run with --otp1=<code> --otp2=<code> (and --otp3=<code> for VERIFY_UNVERIFIED_EMAIL).');
};

export const runScripts = async (scripts: VerifyScript[]): Promise<void> => {
  env();
  if (hasFlag('request-otps')) {
    await requestOtpsOnly();
    return;
  }
  for (const script of scripts) {
    beginScript(script.name);
    try {
      await script.run();
    } catch (err) {
      crash(script.name, err);
    }
  }
  summary();
};
