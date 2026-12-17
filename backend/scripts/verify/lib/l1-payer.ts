import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ccc } from '@ckb-ccc/core';
import { env } from './env.js';

/**
 * The "outside wallet" of the L1 scripts: a testnet key that sends deposits to Pila and receives
 * withdrawals back. Fund it once from https://faucet.nervos.org (testnet CKB only).
 */

const KEY_FILE = new URL('../../../.local/l1-test-payer.key', import.meta.url);

export const payerKeyPath = (): string => fileURLToPath(KEY_FILE);

let client: ccc.Client | undefined;

export const testnetClient = (): ccc.Client => {
  client ??= ccc.ClientPublicTestnet.open({ urls: [env().CKB_RPC_URL] } as never).value;
  return client;
};

const readKey = async (): Promise<string | undefined> => {
  const fromEnv = env().L1_TEST_PAYER_PRIVATE_KEY;
  if (fromEnv) return fromEnv.startsWith('0x') ? fromEnv : `0x${fromEnv}`;
  try {
    return (await readFile(KEY_FILE, 'utf8')).trim();
  } catch {
    return undefined;
  }
};

/** The test payer, or undefined when no key is configured (L1 end-to-end checks are then skipped). */
export const testPayer = async (): Promise<ccc.SignerCkbPrivateKey | undefined> => {
  const key = await readKey();
  return key ? new ccc.SignerCkbPrivateKey(testnetClient(), key) : undefined;
};

/** Creates .local/l1-test-payer.key if there is no payer key yet; returns the payer either way. */
export const ensureTestPayer = async (): Promise<ccc.SignerCkbPrivateKey> => {
  const existing = await testPayer();
  if (existing) return existing;
  await mkdir(new URL('.', KEY_FILE), { recursive: true });
  await writeFile(KEY_FILE, `0x${randomBytes(32).toString('hex')}`, { mode: 0o600 });
  const created = await testPayer();
  if (!created) throw new Error('Could not create the test payer key');
  return created;
};

export const payerAddress = async (payer: ccc.SignerCkbPrivateKey): Promise<string> =>
  payer.getRecommendedAddress();

/** Shannons the address holds in plain CKB cells. */
export const ckbBalanceOf = async (address: string): Promise<bigint> => {
  const { script } = await ccc.Address.fromString(address, testnetClient());
  return testnetClient().getBalance([script]);
};

/** Sends `shannons` of CKB from the payer to `address`; returns the transaction hash. */
export const sendCkb = async (
  payer: ccc.SignerCkbPrivateKey,
  address: string,
  shannons: bigint,
): Promise<string> => {
  const { script } = await ccc.Address.fromString(address, testnetClient());
  const tx = ccc.Transaction.from({ outputs: [{ lock: script, capacity: shannons }] });
  await tx.completeInputsByCapacity(payer);
  await tx.completeFeeBy(payer);
  return payer.sendTransaction(tx);
};

export const txStatus = async (hash: string): Promise<string> =>
  (await testnetClient().getTransaction(hash))?.status ?? 'unknown';
