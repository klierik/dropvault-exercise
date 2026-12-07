import { describe, expect, it } from 'vitest';
import { CreateOfferRequest, UpdateOfferRequest } from './admin.js';

const valid = {
  gameId: '0b6c3a4e-8a51-4c1f-9a35-2f8e2f0c1d11',
  title: 'Dragon Skin',
  category: 'skin',
  priceCents: 999,
  stockType: 'numbered',
  stockTotal: 300,
  opensAt: '2026-12-08T10:00:00Z',
  endsAt: '2026-12-09T10:00:00Z',
  perPlayerLimit: 2,
};
const create = (patch: object = {}) => CreateOfferRequest.safeParse({ ...valid, ...patch });

describe('CreateOfferRequest', () => {
  it('parses a valid body and defaults the description', () => {
    const r = create();
    expect(r.success).toBe(true);
    expect(r.data?.description).toBe('');
    expect(r.data?.reservationTtlSeconds).toBeUndefined();
    expect(r.data?.opensAt).toBeInstanceOf(Date);
  });

  it('reads instants with an offset and without seconds', () => {
    expect(create({ opensAt: '2026-12-08T10:00+02:00' }).data?.opensAt.toISOString()).toBe('2026-12-08T08:00:00.000Z');
  });

  it('refuses an instant without an offset', () => {
    expect(create({ opensAt: '2026-12-08T10:00:00' }).success).toBe(false);
  });

  it('refuses a window that does not end after it opens', () => {
    const r = create({ endsAt: valid.opensAt });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['endsAt']);
  });

  it.each([
    ['stockTotal', 0],
    ['stockTotal', 10_001],
    ['stockTotal', 1.5],
    ['priceCents', 0],
    ['priceCents', 2_147_483_648],
    ['reservationTtlSeconds', 59],
    ['reservationTtlSeconds', 3601],
    ['perPlayerLimit', 0],
    ['title', '   '],
    ['title', 'a\u0000b'],
    ['description', 'a\u0000b'],
    ['opensAt', '0000-01-01T00:00:00Z'],
    ['endsAt', '9999-12-31T23:59:59.999Z'],
  ])('refuses %s = %s', (field, value) => {
    expect(create({ [field]: value }).success).toBe(false);
  });

  it('accepts the bounds', () => {
    expect(create({ stockTotal: 10_000, priceCents: 2_147_483_647, reservationTtlSeconds: 60 }).success).toBe(true);
    expect(create({ stockTotal: 1, priceCents: 1, reservationTtlSeconds: 3600 }).success).toBe(true);
  });

  it('refuses unknown keys', () => {
    expect(create({ foo: 1 }).success).toBe(false);
  });
});

describe('UpdateOfferRequest', () => {
  const update = (v: unknown) => UpdateOfferRequest.safeParse(v);

  it('needs at least one field', () => {
    expect(update({}).success).toBe(false);
  });

  it('refuses fields it does not own', () => {
    expect(update({ stockTotal: 10 }).success).toBe(false);
  });

  it('accepts a limit or a TTL', () => {
    expect(update({ perPlayerLimit: 2 }).data).toEqual({ perPlayerLimit: 2 });
    expect(update({ reservationTtlSeconds: 60 }).success).toBe(true);
    expect(update({ reservationTtlSeconds: 59 }).success).toBe(false);
    expect(update({ perPlayerLimit: 0 }).success).toBe(false);
  });
});
