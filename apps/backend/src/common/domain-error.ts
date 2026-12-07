import type { ErrorCode } from '@dropvault/contracts';

/** The only error type services throw; ErrorFilter renders it as { error: { code, message } }. */
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'DomainError';
  }
}
