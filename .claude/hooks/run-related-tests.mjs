#!/usr/bin/env node
// Stop hook: when Claude finishes a turn, runs the tests related to every file it edited in this
// session since the last green run (queued by queue-edited-file.mjs). Failing tests block the stop
// (exit 2) and are fed back to Claude to fix; after MAX_BLOCKS consecutive failures it lets the turn
// end with a warning instead of looping. Green → queue cleared.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_BLOCKS = 3;

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', async () => {
  let event;
  try {
    event = JSON.parse(input);
  } catch {
    process.exit(0);
  }
  const root = process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd();
  const queue = join(root, '.claude', 'test-queue', `${event.session_id}.txt`);
  const blocks = `${queue}.blocks`;
  if (!existsSync(queue)) process.exit(0);

  const { relevantFiles, runRelated } = await import(pathToFileURL(join(root, 'scripts', 'test-related.mjs')).href);
  const files = relevantFiles(readFileSync(queue, 'utf8').split('\n').filter(Boolean), root);
  const { status, output } = runRelated(files, { capture: true, root });

  if (status === 0) {
    rmSync(queue, { force: true });
    rmSync(blocks, { force: true });
    process.exit(0);
  }

  const count = (existsSync(blocks) ? Number(readFileSync(blocks, 'utf8')) || 0 : 0) + 1;
  const tail = output.split('\n').slice(-60).join('\n');
  if (count > MAX_BLOCKS) {
    // Keep the queue so the next turn re-checks these files; stop blocking this one.
    rmSync(blocks, { force: true });
    process.stderr.write(`Related tests still failing after ${MAX_BLOCKS} attempts; tell the user.\n${tail}\n`);
    process.exit(0);
  }
  writeFileSync(blocks, String(count));
  process.stderr.write(
    `Tests related to files you edited are failing (attempt ${count}/${MAX_BLOCKS}). Fix them before finishing.\n` +
      `Files: ${files.join(', ')}\n\n${tail}\n`,
  );
  process.exit(2);
});
