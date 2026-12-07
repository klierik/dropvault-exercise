import { readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { describe, expect, it } from 'vitest';

// The package root entry ships to the browser; only src/server may use Node APIs. The tsconfig includes node types
// for src/server, so the compiler alone would not catch a Node import or global in a browser-safe module.
const root = new URL('.', import.meta.url);
const modules = (readdirSync(root, { recursive: true }) as string[])
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.startsWith('server/'));

/** Module specifiers in static imports/exports, dynamic import() and require(). */
const specifiers = (source: string) =>
  [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]!);

const builtins = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

describe('browser-safe entry', () => {
  it('scans every module outside src/server, nested ones included', () => {
    expect(modules).toContain('index.ts');
    expect(modules).toContain('webhook.ts');
  });

  it.each(modules)('%s imports no Node builtin and nothing from src/server', (file) => {
    const source = readFileSync(new URL(file, root), 'utf8');
    for (const spec of specifiers(source)) {
      expect(builtins.has(spec) || spec.startsWith('node:'), `${spec} is a Node module`).toBe(false);
      expect(/(^|\/)server(\/|$)/.test(spec), `${spec} reaches into src/server`).toBe(false);
    }
  });

  it.each(modules)('%s uses no Node globals', (file) => {
    const source = readFileSync(new URL(file, root), 'utf8');
    expect(source).not.toMatch(/\bBuffer\b|\bprocess\.|\b__dirname\b|\b__filename\b|\brequire\s*\(/);
  });
});
