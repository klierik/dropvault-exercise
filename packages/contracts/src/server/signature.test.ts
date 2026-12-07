import { describe, expect, it } from 'vitest';
import { signWebhook, verifyWebhookSignature } from './signature.js';

const secret = 'test-secret';
const body = '{"eventId":"p1:payment.succeeded","amountCents":499}';

describe('webhook signature', () => {
  it('produces t=<unix>,v1=<64 hex>', () => {
    expect(signWebhook('s', '{"a":1}', 1700000000)).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);
  });

  it('accepts its own signature for a string and a Buffer body', () => {
    const header = signWebhook(secret, body, 1700000000);
    expect(verifyWebhookSignature(secret, body, header)).toBe(true);
    expect(verifyWebhookSignature(secret, Buffer.from(body), header)).toBe(true);
  });

  it('rejects one changed body byte', () => {
    const header = signWebhook(secret, body, 1700000000);
    expect(verifyWebhookSignature(secret, body.replace('499', '498'), header)).toBe(false);
  });

  it('rejects a changed timestamp', () => {
    const header = signWebhook(secret, body, 1700000000).replace('t=1700000000', 't=1700000001');
    expect(verifyWebhookSignature(secret, body, header)).toBe(false);
  });

  it('rejects the wrong secret and a missing header', () => {
    const header = signWebhook(secret, body, 1700000000);
    expect(verifyWebhookSignature('other', body, header)).toBe(false);
    expect(verifyWebhookSignature(secret, body, undefined)).toBe(false);
  });

  it.each([
    '',
    't=abc,v1=zz',
    't=1700000000',
    't=1700000000,v1=abc',
    `t=1700000000,v1=${'a'.repeat(63)}`,
    `t=1700000000,v1=${'a'.repeat(66)}`,
    `v1=${'a'.repeat(64)}`,
    `t=1700000000,v1=${'g'.repeat(64)}`,
  ])('returns false without throwing for malformed header %j', (header) => {
    expect(verifyWebhookSignature(secret, body, header)).toBe(false);
  });
});
