import { describe, expect, it } from 'vitest';
import { seedTarget } from '../../src/seed/guard.js';

describe('seedTarget', () => {
  it.each([
    'postgres://u:p@localhost:5432/dropvault',
    'postgres://u:p@127.0.0.1/dropvault',
    'postgres://u:p@[::1]:5432/dropvault',
    'postgres://u:p@postgres:5432/dropvault', // the compose service
  ])('allows a local target: %s', (url) => {
    expect(seedTarget(url, false)).toMatch(/\/dropvault$/);
  });

  it('names host and database but never the password', () => {
    expect(seedTarget('postgres://u:secret@localhost:5432/dropvault', false)).toBe('localhost:5432/dropvault');
  });

  it('refuses a remote target, naming the override', () => {
    expect(() => seedTarget('postgres://u:p@db.example.com:5432/prod', false)).toThrow(/SEED_ALLOW_REMOTE/);
  });

  it('allows a remote target with the override', () => {
    expect(seedTarget('postgres://u:p@db.example.com:5432/prod', true)).toBe('db.example.com:5432/prod');
  });
});
