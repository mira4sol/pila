import { http } from '#/lib/http-client'
import type {
  CreateExternalTransferInput,
  CreateInternalTransferInput,
  CreateOnchainTransferInput,
  CreateTransferInput,
  InvoicePreview,
  OnchainPreview,
  OnchainPreviewInput,
  PageParams,
  Transfer,
} from '#/types/api'

const withKey = (idempotencyKey: string) => ({
  headers: { 'Idempotency-Key': idempotencyKey },
})

/** POST /v1/transfers: one endpoint for any send; the server reads `to`. */
export const createTransfer = async (
  input: CreateTransferInput,
  idempotencyKey: string,
): Promise<Transfer> =>
  (await http.post<Transfer>('/transfers', input, withKey(idempotencyKey))).data

/** POST /v1/transfers/internal: to another Pila user, settles at once. */
export const createInternalTransfer = async (
  input: CreateInternalTransferInput,
  idempotencyKey: string,
): Promise<Transfer> =>
  (
    await http.post<Transfer>(
      '/transfers/internal',
      input,
      withKey(idempotencyKey),
    )
  ).data

/** POST /v1/transfers/external: pays a Fiber invoice or node pubkey. */
export const createExternalTransfer = async (
  input: CreateExternalTransferInput,
  idempotencyKey: string,
): Promise<Transfer> =>
  (
    await http.post<Transfer>(
      '/transfers/external',
      input,
      withKey(idempotencyKey),
    )
  ).data

/** POST /v1/transfers/onchain: withdrawal to a CKB testnet address; pending until it confirms. */
export const createOnchainTransfer = async (
  input: CreateOnchainTransferInput,
  idempotencyKey: string,
): Promise<Transfer> =>
  (
    await http.post<Transfer>(
      '/transfers/onchain',
      input,
      withKey(idempotencyKey),
    )
  ).data

/** POST /v1/transfers/onchain/preview: checks the address; with an amount, quotes the fee. */
export const previewOnchain = async (
  input: OnchainPreviewInput,
  signal?: AbortSignal,
): Promise<OnchainPreview> =>
  (
    await http.post<OnchainPreview>('/transfers/onchain/preview', input, {
      signal,
    })
  ).data

/** POST /v1/transfers/invoice/preview: decodes an invoice and checks it can be paid. */
export const previewInvoice = async (
  invoice: string,
  signal?: AbortSignal,
): Promise<InvoicePreview> =>
  (
    await http.post<InvoicePreview>(
      '/transfers/invoice/preview',
      { invoice },
      { signal },
    )
  ).data

/** GET /v1/transfers/:id */
export const getTransfer = async (id: string): Promise<Transfer> =>
  (await http.get<Transfer>(`/transfers/${encodeURIComponent(id)}`)).data

/** GET /v1/transfers: sent and received, newest first. */
export const listTransfers = async (
  params: PageParams = {},
): Promise<readonly Transfer[]> =>
  (await http.get<{ transfers: Transfer[] }>('/transfers', { params })).data
    .transfers
