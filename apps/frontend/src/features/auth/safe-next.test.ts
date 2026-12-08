import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-next';

describe('safeNext', () => {
  it('keeps an in-app path with its query', () => {
    expect(safeNext('/purchases?x=1')).toBe('/purchases?x=1');
  });

  it.each([null, '', '//evil.example', 'https://evil.example', '/\\evil.example', 'purchases', 'javascript:alert(1)', '/\t/evil.example', '/\n/evil.example'])(
    'sends %s to the home page (no open redirect)',
    (raw) => {
      expect(safeNext(raw)).toBe('/');
    },
  );
});
