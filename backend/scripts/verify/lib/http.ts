import { z } from 'zod';
import { env } from './env.js';
import { sleep } from './wait.js';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface ApiResponse {
  status: number;
  body: unknown;
  headers: Headers;
}

export interface RequestOptions {
  token?: string;
  body?: unknown;
  /** Sent byte-for-byte with content-type application/json (for signed webhooks). */
  rawBody?: string;
  idempotencyKey?: string;
  headers?: Record<string, string>;
}

const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_RATE_LIMIT_WAIT_SECONDS = 65;

const parseBody = (text: string): unknown => {
  if (text === '') return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const buildHeaders = (options: RequestOptions): Record<string, string> => {
  const headers: Record<string, string> = { accept: 'application/json', ...options.headers };
  if (options.token !== undefined) headers.authorization = `Bearer ${options.token}`;
  if (options.idempotencyKey !== undefined) headers['idempotency-key'] = options.idempotencyKey;
  if (options.rawBody !== undefined || options.body !== undefined)
    headers['content-type'] = 'application/json';
  return headers;
};

const retryAfterSeconds = (headers: Headers): number | undefined => {
  const value = Number(headers.get('retry-after'));
  return Number.isFinite(value) && value > 0 ? value : undefined;
};

export const api = async (
  method: HttpMethod,
  path: string,
  options: RequestOptions = {},
  attempt = 0,
): Promise<ApiResponse> => {
  const url = `${env().API_BASE_URL}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: buildHeaders(options),
      body: options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    const reason =
      err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : 'error';
    throw new Error(`Cannot reach ${method} ${url}: ${reason}`, { cause: err });
  }
  const result: ApiResponse = {
    status: response.status,
    body: parseBody(await response.text()),
    headers: response.headers,
  };

  const wait = retryAfterSeconds(response.headers);
  if (
    result.status === 429 &&
    attempt < MAX_RATE_LIMIT_RETRIES &&
    wait !== undefined &&
    wait <= MAX_RATE_LIMIT_WAIT_SECONDS
  ) {
    console.log(`   .. rate limited on ${method} ${path}; waiting ${wait}s and retrying`);
    await sleep(wait * 1000 + 250);
    return api(method, path, options, attempt + 1);
  }
  return result;
};

const errorBodySchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

export const errorCode = (res: ApiResponse): string | undefined => {
  const parsed = errorBodySchema.safeParse(res.body);
  return parsed.success ? parsed.data.error.code : undefined;
};
