import { pathToFileURL } from 'node:url';
import { errorCode, type ApiResponse } from './http.js';

const SECRET_KEYS = new Set([
  'accessToken',
  'token',
  'authorization',
  'code',
  'invoice',
  'invoice_address',
  'qrData',
  'destination',
  'payment_preimage',
]);

const MAX_DETAIL_LENGTH = 1500;

const counts = { pass: 0, fail: 0, skip: 0 };
const failed: string[] = [];
const skipped: string[] = [];
let currentSection = '';

/** Error bodies keep `code`; everything that could carry a JWT, OTP or full invoice is masked. */
const redact = (value: unknown, parentKey = ''): unknown => {
  if (Array.isArray(value)) return value.map((item) => redact(item, parentKey));
  if (value instanceof Error) return { error: value.message };
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => {
        const keepErrorCode = key === 'code' && parentKey === 'error';
        return [key, SECRET_KEYS.has(key) && !keepErrorCode ? '<redacted>' : redact(item, key)];
      }),
    );
  }
  return value;
};

const formatDetails = (details: unknown): string => {
  const redacted = redact(details);
  const text =
    typeof redacted === 'string'
      ? redacted
      : JSON.stringify(redacted, (_key, value: unknown) =>
          typeof value === 'bigint' ? value.toString() : value,
        );
  return text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH)}...` : text;
};

const label = (name: string): string => (currentSection ? `${currentSection} > ${name}` : name);

export const section = (title: string): void => {
  currentSection = title;
  console.log(`\n== ${title}`);
};

export const beginScript = (name: string): void => {
  currentSection = name;
  console.log(`\n######## ${name} ########`);
};

export const note = (message: string): void => {
  console.log(`   .. ${message}`);
};

export const check = (name: string, condition: boolean, details?: unknown): boolean => {
  if (condition) {
    counts.pass += 1;
    console.log(`  PASS ${name}`);
    return true;
  }
  counts.fail += 1;
  failed.push(label(name));
  console.log(`  FAIL ${name}${details === undefined ? '' : `\n       ${formatDetails(details)}`}`);
  return false;
};

export const skip = (name: string, reason: string): void => {
  counts.skip += 1;
  skipped.push(`${label(name)} (${reason})`);
  console.log(`  SKIP ${name} -- ${reason}`);
};

export const crash = (name: string, err: unknown): void => {
  check(`${name} ran to completion`, false, err instanceof Error ? err.message : err);
};

export const expectStatus = (name: string, res: ApiResponse, status: number, code?: string): boolean =>
  check(name, res.status === status && (code === undefined || errorCode(res) === code), {
    expected: code === undefined ? status : `${status} ${code}`,
    status: res.status,
    body: res.body,
  });

export const summary = (): void => {
  console.log('\n================ SUMMARY ================');
  console.log(`PASS ${counts.pass}  FAIL ${counts.fail}  SKIPPED ${counts.skip}`);
  if (skipped.length > 0) {
    console.log('\nSkipped:');
    for (const item of skipped) console.log(`  - ${item}`);
  }
  if (failed.length > 0) {
    console.log('\nFailed:');
    for (const item of failed) console.log(`  - ${item}`);
  }
  console.log(counts.fail > 0 ? '\nRESULT: FAIL' : '\nRESULT: PASS');
  if (counts.fail > 0) process.exitCode = 1;
};

export const isMain = (moduleUrl: string): boolean => {
  const entry = process.argv[1];
  return entry !== undefined && moduleUrl === pathToFileURL(entry).href;
};
