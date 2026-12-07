import { describe, expect, it } from 'vitest';
import { LoginRequest } from './auth.js';

describe('LoginRequest', () => {
  it('accepts an email and a non-empty password', () => {
    expect(LoginRequest.safeParse({ email: 'a@b.test', password: 'x' }).success).toBe(true);
  });
  it('rejects a malformed email', () => {
    expect(LoginRequest.safeParse({ email: 'nope', password: 'x' }).success).toBe(false);
  });
  it('rejects a missing password', () => {
    expect(LoginRequest.safeParse({ email: 'a@b.test' }).success).toBe(false);
  });
});
