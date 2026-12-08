#!/usr/bin/env node
// Runs only the Vitest tests affected by the given files (`vitest related`: tests that import them,
// directly or transitively). Used by the git pre-commit hook and the Claude Code Stop hook.
//
//   node scripts/test-related.mjs <file>...      exit code = Vitest's; 0 when nothing relevant changed
//   node scripts/test-related.mjs --staged       files staged for commit
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));

const SOURCE = /\.(ts|tsx|mts|js|mjs|jsx)$/;
const WORKSPACES = /^(apps|packages)\/[^/]+\//;
// Generated, vendored or temporary trees inside a package (any dot-dir: .vite, .turbo, .cache, ...).
const SKIP = /(^|\/)(node_modules|dist|build|out|coverage|tmp|\.[^/]+)\//;

/** Repo-relative source files inside a workspace package that still exist. */
export function relevantFiles(files, root = repoRoot) {
  const out = new Set();
  for (const f of files) {
    const rel = relative(root, resolve(root, f)).split('\\').join('/');
    if (SOURCE.test(rel) && WORKSPACES.test(rel) && !SKIP.test(rel) && existsSync(resolve(root, rel))) out.add(rel);
  }
  return [...out];
}

/** Runs `vitest related --run` on the files; returns { status, output }. */
export function runRelated(files, { capture = false, root = repoRoot } = {}) {
  if (files.length === 0) return { status: 0, output: 'no workspace source files changed; no tests to run\n' };
  const res = spawnSync('pnpm', ['exec', 'vitest', 'related', '--run', '--passWithNoTests', ...files], {
    cwd: root,
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
    env: capture ? { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } : process.env,
  });
  return { status: res.status ?? 1, output: capture ? `${res.stdout ?? ''}${res.stderr ?? ''}` : '' };
}

function stagedFiles() {
  const res = spawnSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { cwd: repoRoot, encoding: 'utf8' });
  return res.stdout.split('\n').filter(Boolean);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const files = relevantFiles(args[0] === '--staged' ? stagedFiles() : args);
  if (files.length) console.log(`related tests for: ${files.join(', ')}`);
  const { status, output } = runRelated(files);
  if (output) process.stdout.write(output);
  process.exit(status);
}
