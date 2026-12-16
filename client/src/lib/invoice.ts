import { ASSET_ORDER } from '#/lib/assets'
import { MINUTE } from '#/lib/format'
import {
  generateInvoice,
  hashString,
  randomHex,
  randomItem,
} from '#/lib/random'
import type { AssetSymbol, InvoiceMeta, Transaction } from '#/types/wallet'

/*
 * Fiber invoices: in production the server decodes them (parse_invoice) into
 * amount, token (from its UDT script), description, payee and expiry. This
 * module simulates that decoding.
 */

const DESCRIPTIONS = [
  'Hackathon merch order',
  'Design work, December',
  'Coffee at Kaffe Lagos',
  'Hosting for January',
  'Event ticket',
] as const

const HASH_ASSETS: readonly AssetSymbol[] = ['sUSD', 'rUSD', 'CKB', 'cWBTC']

const HASH_AMOUNTS: Record<AssetSymbol, readonly number[]> = {
  sUSD: [15, 30, 48.5, 120],
  rUSD: [20, 35, 60, 90],
  CKB: [800, 1500, 2500, 4000],
  cWBTC: [0.0004, 0.0008, 0.0015, 0.003],
}

const SAMPLE_AMOUNTS: Record<AssetSymbol, number> = {
  sUSD: 25,
  rUSD: 40,
  CKB: 1500,
  cWBTC: 0.0005,
}

/** Invoices we created as samples, so decoding returns what we generated. */
const knownInvoices = new Map<string, InvoiceMeta>()

export const decodeInvoice = (
  invoice: string,
  txs: readonly Transaction[],
): InvoiceMeta => {
  const known = knownInvoices.get(invoice)
  if (known) return known
  const now = Date.now()
  const own = txs.find((t) => t.kind === 'dep' && t.party === invoice)
  if (own)
    return {
      asset: own.asset,
      amount: own.amount,
      description: 'Your own invoice',
      payee: '',
      expiresAt: own.expiresAt ?? now + MINUTE,
      own: true,
    }
  const h = hashString(invoice)
  const asset = HASH_ASSETS[h % 4]
  const encoded = invoice.match(/^fib[bdt](\d+)1/i)
  const amount = encoded
    ? Number(encoded[1]) / 1e6
    : HASH_AMOUNTS[asset][(h >> 3) & 3]
  return {
    asset,
    amount,
    description: DESCRIPTIONS[(h >> 6) & 3],
    payee: `02${randomHex(64)}`,
    expiresAt: now + (20 + ((h >> 9) & 31)) * MINUTE,
  }
}

export const createSampleInvoice = (): string => {
  const asset = randomItem(ASSET_ORDER)
  const amount = SAMPLE_AMOUNTS[asset]
  const invoice = generateInvoice(String(amount))
  knownInvoices.set(invoice, {
    asset,
    amount,
    description: randomItem(DESCRIPTIONS),
    payee: `02${randomHex(64)}`,
    expiresAt: Date.now() + 30 * MINUTE,
  })
  return invoice
}
