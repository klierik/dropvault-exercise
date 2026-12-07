export const ERROR_CODES = [
  'VALIDATION',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'NOT_OPEN',
  'ENDED',
  'PAUSED',
  'SOLD_OUT',
  'INSUFFICIENT_STOCK',
  'SERIAL_TAKEN',
  'LIMIT_REACHED',
  'GIFT_NOT_ALLOWED',
  'RESERVATION_EXPIRED',
  'RESERVATION_NOT_FOUND',
  'GIFT_ALREADY_CLAIMED',
  'GIFT_EXPIRED',
  /** 409: checkout of a reservation whose order is already paid. */
  'ALREADY_PAID',
  /** 429: too many requests of this user in flight at once. */
  'TOO_MANY_REQUESTS',
  /** Unexpected server error (500); details are logged, never returned. */
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Body of every non-2xx API response. */
export interface ApiError {
  error: {
    code: ErrorCode;
    message: string;
  };
}
