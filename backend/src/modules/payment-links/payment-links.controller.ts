import type { Request, Response } from 'express';
import { z } from 'zod';
import { getAsset } from '../../config/assets.js';
import { config } from '../../config/index.js';
import { toDisplay } from '../../utils/money.js';
import { parse } from '../../utils/validation.js';
import { getDepositByShortId, invoiceQrData, type Deposit } from '../deposits/deposits.service.js';

const paramsSchema = z.object({ shortId: z.string().min(1).max(32) });

type LinkStatus = Deposit['status'];

/** The worker marks expiry on its next sweep; the page should not offer an invoice that already lapsed. */
const effectiveStatus = (deposit: Deposit): LinkStatus =>
  deposit.status === 'open' && deposit.expiresAt.getTime() <= Date.now() ? 'expired' : deposit.status;

/**
 * Public view of a deposit for the /payment/<shortId> page. It names only what a payer needs:
 * never the recipient's email, user id or payment hash.
 */
export const getPaymentLink = async (req: Request, res: Response): Promise<void> => {
  const { shortId } = parse(paramsSchema, req.params);
  const deposit = await getDepositByShortId(shortId);
  const status = effectiveStatus(deposit);
  const payable = status === 'open';

  res.set('Cache-Control', 'no-store');
  res.json({
    shortId,
    status,
    asset: deposit.asset,
    assetName: getAsset(deposit.asset).name,
    amount: toDisplay(deposit.amount, deposit.asset),
    network: config.fiber.network,
    // Only an open invoice is worth paying; paid or expired links show their status instead.
    invoice: payable ? deposit.invoiceAddress : null,
    qrData: payable ? await invoiceQrData(deposit.invoiceAddress) : null,
    expiresAt: deposit.expiresAt.toISOString(),
    paidAt: deposit.paidAt?.toISOString() ?? null,
  });
};
