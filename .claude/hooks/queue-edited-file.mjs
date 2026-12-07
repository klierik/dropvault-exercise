#!/usr/bin/env node
// PostToolUse hook (Edit|Write|MultiEdit): records the edited file for this session. It never runs
// tests itself, so a file Claude is still in the middle of editing is never tested; the Stop hook
// (run-related-tests.mjs) tests the whole batch once Claude finishes its turn. Never blocks.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  try {
    const event = JSON.parse(input);
    const file = event.tool_input?.file_path;
    if (file && event.session_id) {
      const root = process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd();
      const dir = join(root, '.claude', 'test-queue');
      mkdirSync(dir, { recursive: true });
      appendFileSync(join(dir, `${event.session_id}.txt`), `${file}\n`);
    }
  } catch {
    // Best-effort bookkeeping; never interfere with the edit.
  }
  process.exit(0);
});
