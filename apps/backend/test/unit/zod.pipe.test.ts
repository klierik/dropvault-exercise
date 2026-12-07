import { LoginRequest } from '@dropvault/contracts';
import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/common/domain-error.js';
import { ZodPipe } from '../../src/common/zod.pipe.js';

describe('ZodPipe', () => {
  const pipe = new ZodPipe(LoginRequest);

  it('returns valid input unchanged', () => {
    const body = { email: 'a@b.test', password: 'x' };
    expect(pipe.transform(body)).toEqual(body);
  });

  it('turns invalid input into 400 VALIDATION naming the field', () => {
    let caught: unknown;
    try {
      pipe.transform({ email: 'a@b.test' });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect(caught).toMatchObject({ code: 'VALIDATION', status: 400 });
    expect((caught as DomainError).message).toContain('password');
  });
});
