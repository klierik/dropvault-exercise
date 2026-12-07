import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { availableUnitPredicate, dropStateSql } from '../../src/inventory/state.sql.js';

const dialect = new PgDialect();
const render = (q: ReturnType<typeof sql>) => dialect.sqlToQuery(q);
const now = new Date('2026-12-07T08:00:00.000Z');

describe('availableUnitPredicate', () => {
  it('is free, or reserved with a lapsed hold, on the given alias', () => {
    const q = render(availableUnitPredicate(now, 'u'));
    expect(q.sql).toContain(`u.status = 'free'`);
    expect(q.sql).toContain(`u.status = 'reserved' and u.reserved_until <= $1`);
    expect(q.params).toHaveLength(1);
  });

  it('uses bare column names without an alias', () => {
    expect(render(availableUnitPredicate(now)).sql).toMatch(/^\(status = 'free'/);
  });

  it('refuses an alias that is not a plain identifier', () => {
    expect(() => availableUnitPredicate(now, 'u; drop table units')).toThrow();
  });
});

describe('dropStateSql', () => {
  it('ranks ended over sold_out over live over upcoming', () => {
    const { sql: text } = render(dropStateSql(now, sql`exists (select 1)`, 'o'));
    const at = (s: string) => text.indexOf(`'${s}'`);
    expect(at('ended')).toBeGreaterThan(-1);
    expect(at('ended')).toBeLessThan(at('sold_out'));
    expect(at('sold_out')).toBeLessThan(at('live'));
    expect(at('live')).toBeLessThan(at('upcoming'));
    expect(text).toContain('o.ends_at');
  });

  it('is sold_out when the has-available condition is false', () => {
    const { sql: text } = render(dropStateSql(now, sql`exists (select 1)`, 'o'));
    expect(text).toContain(`when not (exists (select 1)) then 'sold_out'`);
  });
});
