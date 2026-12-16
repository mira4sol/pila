import { http } from '#/lib/http-client'
import type {
  ApiRecipient,
  CreateRecipientInput,
  RecipientCountry,
} from '#/types/api'

const path = (id: string) => `/recipients/${encodeURIComponent(id)}`

/** POST /v1/recipients */
export const createRecipient = async (
  input: CreateRecipientInput,
): Promise<ApiRecipient> =>
  (await http.post<ApiRecipient>('/recipients', input)).data

/** GET /v1/recipients */
export const listRecipients = async (
  country?: RecipientCountry,
): Promise<readonly ApiRecipient[]> =>
  (
    await http.get<{ recipients: ApiRecipient[] }>('/recipients', {
      params: { country },
    })
  ).data.recipients

/** GET /v1/recipients/:id */
export const getRecipient = async (id: string): Promise<ApiRecipient> =>
  (await http.get<ApiRecipient>(path(id))).data

/** PATCH /v1/recipients/:id: only the nickname can change. */
export const renameRecipient = async (
  id: string,
  nickname: string,
): Promise<ApiRecipient> =>
  (await http.patch<ApiRecipient>(path(id), { nickname })).data

/** DELETE /v1/recipients/:id */
export const deleteRecipient = async (id: string): Promise<void> => {
  await http.delete(path(id))
}
