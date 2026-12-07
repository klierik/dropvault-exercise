import { describe, expect, it } from 'vitest';
import { OfferListQuery } from './catalog.js';

const parse = (v: unknown) => OfferListQuery.safeParse(v);
const ok = (v: unknown) => parse(v).success;
const a = '0b6c3a4e-8a51-4c1f-9a35-2f8e2f0c1d11';
const b = '1c7d4b5f-9b62-4d20-8b46-3f9f3f1d2e22';

describe('OfferListQuery', () => {
  it('fills defaults', () => {
    expect(parse({}).data).toEqual({ page: 1, pageSize: 24, sort: 'opens_at' });
  });

  it('reads prices in major units with at most 2 decimals', () => {
    expect(parse({ priceMin: '9.99' }).data?.priceMin).toBe(9.99);
    expect(parse({ priceMax: '20' }).data?.priceMax).toBe(20);
    expect(ok({ priceMin: '9.999' })).toBe(false);
    expect(ok({ priceMin: '-1' })).toBe(false);
    expect(ok({ priceMin: 'abc' })).toBe(false);
  });

  it('caps prices at what an int cents column holds', () => {
    expect(parse({ priceMax: '21474836.47' }).data?.priceMax).toBe(21474836.47);
    expect(ok({ priceMin: '99999999999' })).toBe(false);
    expect(ok({ priceMax: '1'.padEnd(31, '0') })).toBe(false);
  });

  it('splits a comma list of game ids', () => {
    expect(parse({ gameIds: `${a},${b}` }).data?.gameIds).toEqual([a, b]);
    expect(ok({ gameIds: 'x' })).toBe(false);
  });

  it('parses opensFrom with an offset as UTC', () => {
    expect(parse({ opensFrom: '2026-12-07T10:00:00+02:00' }).data?.opensFrom?.toISOString()).toBe(
      '2026-12-07T08:00:00.000Z',
    );
    expect(ok({ opensTo: '2026-12-07T08:00:00Z' })).toBe(true);
    expect(ok({ opensFrom: '2026-12-07' })).toBe(false);
    expect(ok({ opensFrom: '2026-12-07T10:00' })).toBe(false);
  });

  it('accepts an instant without seconds', () => {
    expect(parse({ opensFrom: '2026-12-07T10:00+02:00' }).data?.opensFrom?.toISOString()).toBe(
      '2026-12-07T08:00:00.000Z',
    );
  });

  it('reads page numbers from strings', () => {
    expect(parse({ page: '2', pageSize: '100' }).data).toMatchObject({ page: 2, pageSize: 100 });
  });

  it('rejects out-of-range paging, unknown states and unknown params', () => {
    expect(ok({ pageSize: '101' })).toBe(false);
    expect(ok({ page: '0' })).toBe(false);
    expect(ok({ state: 'paused' })).toBe(false);
    expect(ok({ sort: 'title' })).toBe(false);
    expect(ok({ foo: '1' })).toBe(false);
  });

  it('treats a blank q as no filter', () => {
    expect(parse({ q: '  ' }).data?.q).toBeUndefined();
    expect(parse({ q: ' dragon ' }).data?.q).toBe('dragon');
  });
});
