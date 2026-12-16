import { randomUUID } from 'node:crypto';
import { api, errorCode, type ApiResponse, type HttpMethod, type RequestOptions } from './http.js';
import { sleep } from './wait.js';

export const newIdempotencyKey = (): string => `verify-${randomUUID()}`;

/**
 * The server stores the outcome right after sending the response, so an immediate retry can still
 * see the key as in progress (409). A real client retries that; so do we, briefly.
 */
export const replay = async (
  method: HttpMethod,
  path: string,
  options: RequestOptions,
): Promise<ApiResponse> => {
  for (let attempt = 0; ; attempt += 1) {
    const res = await api(method, path, options);
    if (res.status !== 409 || errorCode(res) !== 'IDEMPOTENCY_IN_PROGRESS' || attempt >= 10) return res;
    await sleep(300);
  }
};
