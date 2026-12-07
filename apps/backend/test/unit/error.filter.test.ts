import { InternalServerErrorException, NotFoundException, type ArgumentsHost } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ControllableClock } from '../../src/clock/clock.js';
import { DomainError } from '../../src/common/domain-error.js';
import { ErrorFilter } from '../../src/common/error.filter.js';

function run(exception: unknown): { status: number; body: unknown } {
  const out = { status: 0, body: undefined as unknown };
  const res = {
    setHeader: () => res,
    status: (s: number) => ((out.status = s), res),
    json: (b: unknown) => ((out.body = b), res),
  };
  const host = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost;
  new ErrorFilter(new ControllableClock()).catch(exception, host);
  return out;
}

const internal = { status: 500, body: { error: { code: 'INTERNAL', message: 'Internal server error' } } };

describe('ErrorFilter', () => {
  it('DomainError keeps its code, status and message', () => {
    expect(run(new DomainError('SOLD_OUT', 409, 'gone'))).toEqual({
      status: 409,
      body: { error: { code: 'SOLD_OUT', message: 'gone' } },
    });
  });

  it('Nest 404 → NOT_FOUND', () => {
    expect(run(new NotFoundException('Cannot GET /x')).body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Cannot GET /x' },
    });
  });

  it('a 5xx HttpException is INTERNAL and does not leak its message', () => {
    expect(run(new InternalServerErrorException('pg: password authentication failed'))).toEqual(internal);
  });

  it('an arbitrary error with a 4xx .status (e.g. an upstream HTTP client) is INTERNAL', () => {
    expect(run(Object.assign(new Error('upstream said no'), { status: 404 }))).toEqual(internal);
  });

  it('a body-parser error (expose: true) maps by status', () => {
    const parseError = Object.assign(new Error('Unexpected token'), { status: 400, expose: true, type: 'entity.parse.failed' });
    expect(run(parseError)).toEqual({ status: 400, body: { error: { code: 'VALIDATION', message: 'Unexpected token' } } });
  });
});
