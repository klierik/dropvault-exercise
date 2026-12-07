#!/usr/bin/env node
// UserPromptSubmit hook: appends every user prompt, verbatim, to a local
// gitignored capture file. AI_LOG.md is curated from it (see the
// maintaining-ai-log skill). Never blocks the prompt: any failure exits 0.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  try {
    const event = JSON.parse(input);
    const root = process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd();
    const file = join(root, '.claude', 'ai-log', 'raw-prompts.jsonl');
    mkdirSync(dirname(file), { recursive: true });
    const entry = {
      ts: new Date().toISOString(),
      session: event.session_id ?? null,
      prompt: event.prompt ?? '',
    };
    appendFileSync(file, JSON.stringify(entry) + '\n');
  } catch {
    // Capture is best-effort; never interfere with the user's prompt.
  }
  process.exit(0);
});
