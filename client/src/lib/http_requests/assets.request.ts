import { http } from '#/lib/http-client'
import type { SupportedAsset } from '#/types/api'

/** GET /v1/assets: the tokens Pila supports. */
export const getAssets = async (): Promise<readonly SupportedAsset[]> =>
  (await http.get<{ assets: SupportedAsset[] }>('/assets')).data.assets
