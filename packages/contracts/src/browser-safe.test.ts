import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The package root entry ships to the browser; only src/server may use Node APIs. The tsconfig includes node types
// for src/server, so the compiler alone would not catch a Node import or global in a browser-safe module.
const dir = new URL('.', import.meta.url);
const modules = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

describe('browser-safe entry', () => {
  it.each(modules)('%s uses no Node imports or globals', (file) => {
    const source = readFileSync(new URL(file, dir), 'utf8');
    expect(source).not.toMatch(/from ['"]node:|\bBuffer\b|\bprocess\./);
  });
});
