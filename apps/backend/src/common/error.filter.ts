import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Inject, Logger } from '@nestjs/common';
import type { ApiError, ErrorCode } from '@dropvault/contracts';
import type { Response } from 'express';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from './domain-error.js';

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'VALIDATION',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
};

/** Every error leaves the API as { error: { code, message } }, whatever threw it. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, code, message } = this.describe(exception);
    const body: ApiError = { error: { code, message } };
    // Errors raised before routing (e.g. the JSON body parser) skip middleware, so stamp the clock here too.
    res.setHeader('X-Server-Now', this.clock.now().toISOString());
    res.status(status).json(body);
  }

  private describe(exception: unknown): { status: number; code: ErrorCode; message: string } {
    if (exception instanceof DomainError) {
      return { status: exception.status, code: exception.code, message: exception.message };
    }
    // 4xx from Nest (unknown route, …) or from body-parser (malformed JSON, too large). 5xx falls through to INTERNAL.
    const status = exception instanceof HttpException ? exception.getStatus() : bodyParserStatus(exception);
    if (status !== undefined && status >= 400 && status < 500) {
      const message = exception instanceof Error ? exception.message : 'Request failed';
      return { status, code: CODE_BY_STATUS[status] ?? 'VALIDATION', message };
    }
    this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    return { status: 500, code: 'INTERNAL', message: 'Internal server error' };
  }
}

/**
 * body-parser raises http-errors marked expose: true. Other errors that merely carry a .status
 * (e.g. an upstream HTTP client) are not the caller's fault and stay INTERNAL.
 */
function bodyParserStatus(exception: unknown): number | undefined {
  const e = exception as { status?: unknown; expose?: unknown } | null;
  return e?.expose === true && typeof e.status === 'number' ? e.status : undefined;
}
