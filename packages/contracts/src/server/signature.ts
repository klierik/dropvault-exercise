import { createHmac, timingSafeEqual } from 'node:crypto';

// Header: `X-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + rawBody)>`.
// No maximum age: late delivery must work, and replays are made harmless by event-id idempotency (DECISIONS.md).
const HEADER = /^t=(\d{1,15}),v1=([0-9a-f]{64})$/;

function hmacHex(secret: string, t: string, rawBody: Buffer | string): string {
  return createHmac('sha256', secret).update(`${t}.`).update(rawBody).digest('hex');
}

/** Header value for `rawBody` signed at unix time `t` (seconds). Sign the exact string you send. */
export function signWebhook(secret: string, rawBody: string, t: number): string {
  return `t=${t},v1=${hmacHex(secret, String(t), rawBody)}`;
}

/** True only for a well-formed header whose HMAC matches the raw body bytes; false (never throws) otherwise. */
export function verifyWebhookSignature(secret: string, rawBody: Buffer | string, header: string | undefined): boolean {
  const match = header === undefined ? null : HEADER.exec(header);
  if (!match) return false;
  const [, t, v1] = match as unknown as [string, string, string];
  const expected = Buffer.from(hmacHex(secret, t, rawBody), 'hex');
  const given = Buffer.from(v1, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
