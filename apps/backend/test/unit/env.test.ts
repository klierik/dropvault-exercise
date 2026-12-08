import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

const base = { DATABASE_URL: 'postgres://x' };
const realSecrets = { JWT_SECRET: 'j'.repeat(32), WEBHOOK_SECRET: 'w'.repeat(32), PAYMENT_MOCK_API_KEY: 'k'.repeat(32) };
const prod = { ...base, ...realSecrets, NODE_ENV: 'production' };

describe('parseEnv', () => {
  it('applies defaults', () => {
    const env = parseEnv(base);
    expect(env.RESERVATION_TTL_SECONDS).toBe(420);
    expect(env.GIFT_CLAIM_TTL_HOURS).toBe(72);
    expect(env.SWEEP_INTERVAL_MS).toBe(15_000);
    expect(env.PORT).toBe(3000);
    expect(env.CLOCK_MODE).toBe('system');
    expect(env.SEED_ALLOW_REMOTE).toBe(false);
  });

  it('parses SEED_ALLOW_REMOTE as a strict boolean', () => {
    expect(parseEnv({ ...base, SEED_ALLOW_REMOTE: 'true' }).SEED_ALLOW_REMOTE).toBe(true);
    expect(parseEnv({ ...base, SEED_ALLOW_REMOTE: 'false' }).SEED_ALLOW_REMOTE).toBe(false);
    expect(() => parseEnv({ ...base, SEED_ALLOW_REMOTE: 'yes' })).toThrow(/SEED_ALLOW_REMOTE/);
  });

  it('rejects an unknown CLOCK_MODE, naming the variable', () => {
    expect(() => parseEnv({ ...base, CLOCK_MODE: 'foo' })).toThrow(/CLOCK_MODE/);
  });

  it('refuses the controllable clock (and its /__test API) in production', () => {
    expect(() => parseEnv({ ...prod, CLOCK_MODE: 'controllable' })).toThrow(/CLOCK_MODE/);
    expect(parseEnv(prod).CLOCK_MODE).toBe('system');
    expect(parseEnv({ ...base, NODE_ENV: 'development', CLOCK_MODE: 'controllable' }).CLOCK_MODE).toBe('controllable');
    expect(parseEnv({ ...base, CLOCK_MODE: 'controllable' }).CLOCK_MODE).toBe('controllable');
  });

  it('refuses the public dev-only secrets in production, naming each variable', () => {
    for (const key of ['JWT_SECRET', 'WEBHOOK_SECRET', 'PAYMENT_MOCK_API_KEY'] as const) {
      expect(() => parseEnv({ ...prod, [key]: undefined })).toThrow(new RegExp(key));
      expect(() => parseEnv({ ...prod, [key]: 'dev-only-change-me' })).toThrow(new RegExp(key));
    }
    expect(parseEnv(prod).JWT_SECRET).toBe(realSecrets.JWT_SECRET);
    expect(parseEnv(base).JWT_SECRET).toBe('dev-only-change-me');
  });

  it('rejects a non-numeric TTL, naming the variable', () => {
    expect(() => parseEnv({ ...base, RESERVATION_TTL_SECONDS: 'abc' })).toThrow(/RESERVATION_TTL_SECONDS/);
  });

  it('keeps the default TTL inside the range the admin API accepts (60..3600 s)', () => {
    expect(parseEnv({ ...base, RESERVATION_TTL_SECONDS: '60' }).RESERVATION_TTL_SECONDS).toBe(60);
    expect(parseEnv({ ...base, RESERVATION_TTL_SECONDS: '3600' }).RESERVATION_TTL_SECONDS).toBe(3600);
    expect(() => parseEnv({ ...base, RESERVATION_TTL_SECONDS: '59' })).toThrow(/RESERVATION_TTL_SECONDS/);
    expect(() => parseEnv({ ...base, RESERVATION_TTL_SECONDS: '3601' })).toThrow(/RESERVATION_TTL_SECONDS/);
  });
});
