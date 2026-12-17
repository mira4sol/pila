export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'KYC_REQUIRED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INSUFFICIENT_FUNDS'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'IDEMPOTENCY_IN_PROGRESS'
  | 'INVALID_DESTINATION'
  | 'LIQUIDITY_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown): AppError =>
  new AppError(400, 'VALIDATION_ERROR', message, details);
export const unauthorized = (message = 'Authentication required'): AppError =>
  new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Forbidden'): AppError => new AppError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Not found'): AppError => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string): AppError => new AppError(409, 'CONFLICT', message);
export const insufficientFunds = (): AppError =>
  new AppError(422, 'INSUFFICIENT_FUNDS', 'Insufficient funds');
export const invalidDestination = (message: string): AppError =>
  new AppError(422, 'INVALID_DESTINATION', message);
/** The node cannot carry this payment right now (no channel with enough room); not the user's fault. */
export const liquidityUnavailable = (message: string): AppError =>
  new AppError(422, 'LIQUIDITY_UNAVAILABLE', message);
export const upstreamError = (message: string): AppError => new AppError(502, 'UPSTREAM_ERROR', message);

export interface ErrorBody {
  error: { code: ErrorCode; message: string; details?: unknown };
}

/** Postgres unique_violation (23505), optionally for one named constraint/index. Drizzle wraps the pg error in `cause`. */
export const isUniqueViolation = (err: unknown, constraint?: string): boolean => {
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause : err;
  if (!(cause instanceof Error) || !('code' in cause) || cause.code !== '23505') return false;
  return constraint === undefined || ('constraint' in cause && cause.constraint === constraint);
};
